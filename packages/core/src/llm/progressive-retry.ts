/**
 * 渐进式重试（harness-redesign §16「生产模型网关 tool-calling 不稳定」）。
 *
 * 只处理「整轮失败且还没有向用户输出任何正文」的场景：
 * - 错误先分类，认证/参数/中止类错误直接失败，不浪费退避时间；
 * - 退避按指数增长并叠加抖动，避免同一时刻的重试雪崩；
 * - 尊重网关返回的 `Retry-After`（秒数或 HTTP 日期）；
 * - 等待过程可被 `AbortSignal` 立即打断，不留下悬挂定时器；
 * - 重试进度经 `onRetry` 上报给 SSE，前端能显示「第 2/3 次重试」。
 *
 * 一旦本轮已经吐过正文，调用方应通过 `allowRetry` 拒绝重试，
 * 避免重复内容拼接（流式场景无法回滚已写入的字符）。
 */

export interface RetryPolicy {
  /** 总尝试次数（含首次），≥1。 */
  maxAttempts: number;
  /** 首次退避基数。 */
  baseDelayMs: number;
  /** 单次退避上限。 */
  maxDelayMs: number;
  /** 抖动比例（0–1），实际退避在 ±jitterRatio 内浮动。 */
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
  /** 服务端建议的等待时长（毫秒）。 */
  retryAfterMs?: number;
  status?: number;
}

export interface RetryProgress {
  /** 刚失败的尝试序号（1 起）。 */
  attempt: number;
  maxAttempts: number;
  delayMs: number;
  reason: string;
}

export interface RunWithRetryOptions {
  policy?: Partial<RetryPolicy>;
  signal?: AbortSignal;
  onRetry?: (progress: RetryProgress) => void | Promise<void>;
  /** 默认允许重试；调用方可在此否决（例如已输出过正文）。 */
  allowRetry?: (error: unknown, attempt: number) => boolean;
  /** 注入随机源，便于测试抖动边界。 */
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

/** 解析 `Retry-After`：秒数或 HTTP 日期；无法解析返回 undefined。 */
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

/** 错误分类：只有明确的瞬态失败才值得重试。 */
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

/**
 * 第 `attempt` 次失败后的退避时长。
 * 指数增长 → 上限截断 → 抖动 → 与 Retry-After 取较大值。
 */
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

function abortError(signal: AbortSignal): Error {
  const reason = signal.reason;
  if (reason instanceof Error) return reason;
  const error = new Error(typeof reason === 'string' ? reason : '已中止');
  error.name = 'AbortError';
  return error;
}

/** 可中止的 sleep：中止时立即 reject，且清理定时器与监听。 */
export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(abortError(signal));
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortError(signal as AbortSignal));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export async function withProgressiveRetry<T>(
  fn: (attempt: number) => Promise<T>,
  options: RunWithRetryOptions = {},
): Promise<T> {
  const policy: RetryPolicy = { ...DEFAULT_RETRY_POLICY, ...options.policy };
  const maxAttempts = Math.max(1, Math.floor(policy.maxAttempts));
  const random = options.random ?? Math.random;
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (options.signal?.aborted) throw abortError(options.signal);
    try {
      return await fn(attempt);
    } catch (error) {
      lastError = error;
      if (options.signal?.aborted) throw error;
      const decision = classifyRetryableError(error);
      const exhausted = attempt >= maxAttempts;
      const allowed = options.allowRetry?.(error, attempt) ?? true;
      if (!decision.retryable || exhausted || !allowed) throw error;

      const delayMs = computeRetryDelay(policy, attempt, decision.retryAfterMs, random);
      await options.onRetry?.({
        attempt,
        maxAttempts,
        delayMs,
        reason: decision.reason,
      });
      await sleep(delayMs, options.signal);
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}
