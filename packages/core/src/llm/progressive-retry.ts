import pRetry from 'p-retry';

/**
 * 渐进式重试：使用 `p-retry` 实现指数退避 + 抖动 + AbortSignal，
 * 本模块只保留领域错误分类与 Retry-After 解析。
 */

export interface RetryPolicy {
  maxAttempts: number;
  baseDelayMs: number;
  maxDelayMs: number;
  jitterRatio: number;
}

export const DEFAULT_RETRY_POLICY: RetryPolicy = {
  maxAttempts: 3,
  baseDelayMs: 600,
  maxDelayMs: 6_000,
  jitterRatio: 0.25,
};

export interface RetryDecision {
  retryable: boolean;
  reason: string;
  retryAfterMs?: number;
  status?: number;
}

export interface RetryProgress {
  attempt: number;
  maxAttempts: number;
  delayMs: number;
  reason: string;
}

export interface RunWithRetryOptions {
  policy?: Partial<RetryPolicy>;
  signal?: AbortSignal;
  onRetry?: (progress: RetryProgress) => void | Promise<void>;
  allowRetry?: (error: unknown, attempt: number) => boolean;
  random?: () => number;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

function readStatus(error: unknown): number | undefined {
  const record = asRecord(error);
  if (!record) return undefined;
  for (const key of ['statusCode', 'status', 'code']) {
    const value = record[key];
    if (typeof value === 'number' && value >= 100 && value < 600) return value;
  }
  const response = asRecord(record.response);
  if (response && typeof response.status === 'number') return response.status;
  return undefined;
}

function parseRetryAfter(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
    return value < 1_000 ? Math.round(value * 1_000) : Math.round(value);
  }
  if (typeof value !== 'string' || !value.trim()) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.round(seconds * 1_000);
  const date = Date.parse(value);
  if (Number.isFinite(date)) return Math.max(0, date - Date.now());
  return undefined;
}

function readRetryAfter(error: unknown): number | undefined {
  const record = asRecord(error);
  if (!record) return undefined;
  const direct = record.retryAfterMs;
  if (typeof direct === 'number' && direct >= 0) return Math.round(direct);
  const headers = asRecord(record.responseHeaders);
  if (!headers) return undefined;
  for (const [name, value] of Object.entries(headers)) {
    if (name.toLowerCase() === 'retry-after') return parseRetryAfter(value);
  }
  return undefined;
}

export function classifyRetryableError(error: unknown): RetryDecision {
  const record = asRecord(error);

  if (record?.name === 'AbortError' || record?.name === 'TimeoutError') {
    return { retryable: false, reason: '请求已中止' };
  }
  if (record?.retryable === false) {
    return { retryable: false, reason: '该错误被标记为不可重试', status: readStatus(error) };
  }
  if (record?.retryable === true) {
    return {
      retryable: true,
      reason: '网关标记为可重试',
      retryAfterMs: readRetryAfter(error),
      status: readStatus(error),
    };
  }
  if (record?.isRetryable === true) {
    return {
      retryable: true,
      reason: '网关建议重试',
      retryAfterMs: readRetryAfter(error),
      status: readStatus(error),
    };
  }
  if (record?.isRetryable === false) {
    return { retryable: false, reason: '网关判定不可重试', status: readStatus(error) };
  }

  const status = readStatus(error);
  if (status !== undefined) {
    if (status === 408 || status === 425 || status === 429 || status >= 500) {
      return {
        retryable: true,
        reason: status === 429 ? '触发限流' : `网关瞬态错误（HTTP ${status}）`,
        retryAfterMs: readRetryAfter(error),
        status,
      };
    }
    if (status >= 400) {
      return { retryable: false, reason: `请求被拒绝（HTTP ${status}）`, status };
    }
  }

  const message = (error instanceof Error ? error.message : String(error ?? '')).toLowerCase();
  if (/rate.?limit|too many requests|429/.test(message)) {
    return { retryable: true, reason: '触发限流', retryAfterMs: readRetryAfter(error), status };
  }
  if (
    /timeout|timed out|etimedout|econnreset|econnrefused|eai_again|enotfound|fetch failed|network|socket hang up/.test(
      message,
    )
  ) {
    return { retryable: true, reason: '网络瞬断', retryAfterMs: readRetryAfter(error), status };
  }
  if (/\b50[0-9]\b|bad gateway|service unavailable|gateway timeout/.test(message)) {
    return { retryable: true, reason: '网关暂时不可用', retryAfterMs: readRetryAfter(error), status };
  }
  return { retryable: false, reason: '非瞬态错误', status };
}

export function computeRetryDelay(
  policy: RetryPolicy,
  attempt: number,
  retryAfterMs?: number,
  random: () => number = Math.random,
): number {
  const exponent = Math.max(0, attempt - 1);
  const exponential = Math.min(policy.maxDelayMs, policy.baseDelayMs * 2 ** exponent);
  const jitter = 1 + (random() * 2 - 1) * policy.jitterRatio;
  const jittered = Math.max(0, Math.round(exponential * jitter));
  const floor = retryAfterMs !== undefined && retryAfterMs >= 0 ? Math.round(retryAfterMs) : 0;
  return Math.min(Math.max(policy.maxDelayMs, floor), Math.max(jittered, floor));
}

export async function withProgressiveRetry<T>(
  fn: (attempt: number) => Promise<T>,
  options: RunWithRetryOptions = {},
): Promise<T> {
  const policy: RetryPolicy = { ...DEFAULT_RETRY_POLICY, ...options.policy };
  const maxAttempts = Math.max(1, Math.floor(policy.maxAttempts));

  return await pRetry((attempt) => fn(attempt), {
    retries: maxAttempts - 1,
    minTimeout: policy.baseDelayMs,
    maxTimeout: policy.maxDelayMs,
    randomize: true,
    signal: options.signal,
    shouldRetry: ({ error, attemptNumber }) => {
      const decision = classifyRetryableError(error);
      const allowed = options.allowRetry?.(error, attemptNumber) ?? true;
      return decision.retryable && allowed;
    },
    onFailedAttempt: async (context) => {
      const decision = classifyRetryableError(context.error);
      const delayMs = computeRetryDelay(policy, context.attemptNumber, decision.retryAfterMs, options.random);
      await options.onRetry?.({
        attempt: context.attemptNumber,
        maxAttempts,
        delayMs,
        reason: decision.reason,
      });
    },
  });
}
