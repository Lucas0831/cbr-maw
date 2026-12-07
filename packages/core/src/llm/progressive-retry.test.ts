import { describe, expect, it, vi } from 'vitest';
import {
  classifyRetryableError,
  computeRetryDelay,
  DEFAULT_RETRY_POLICY,
  withProgressiveRetry,
} from './progressive-retry.js';

describe('classifyRetryableError', () => {
  it('把限流与 5xx 归为可重试', () => {
    expect(classifyRetryableError({ status: 429 }).retryable).toBe(true);
    expect(classifyRetryableError({ statusCode: 503 }).retryable).toBe(true);
    expect(classifyRetryableError(new Error('fetch failed')).retryable).toBe(true);
    expect(classifyRetryableError(new Error('ECONNRESET')).retryable).toBe(true);
  });

  it('认证、参数与中止类错误不重试', () => {
    expect(classifyRetryableError({ status: 401 }).retryable).toBe(false);
    expect(classifyRetryableError({ status: 400 }).retryable).toBe(false);
    const abort = new Error('aborted');
    abort.name = 'AbortError';
    expect(classifyRetryableError(abort).retryable).toBe(false);
  });

  it('优先采信网关的 isRetryable 与 Retry-After', () => {
    const decision = classifyRetryableError({
      isRetryable: true,
      statusCode: 503,
      responseHeaders: { 'retry-after': '2' },
    });
    expect(decision.retryable).toBe(true);
    expect(decision.retryAfterMs).toBe(2_000);
  });
});

describe('computeRetryDelay', () => {
  it('指数增长并在上限截断', () => {
    const policy = { ...DEFAULT_RETRY_POLICY, baseDelayMs: 100, maxDelayMs: 500, jitterRatio: 0 };
    expect(computeRetryDelay(policy, 1)).toBe(100);
    expect(computeRetryDelay(policy, 2)).toBe(200);
    expect(computeRetryDelay(policy, 3)).toBe(400);
    expect(computeRetryDelay(policy, 4)).toBe(500);
  });

  it('抖动限制在 ±jitterRatio 内', () => {
    const policy = { ...DEFAULT_RETRY_POLICY, baseDelayMs: 1000, maxDelayMs: 10_000, jitterRatio: 0.25 };
    expect(computeRetryDelay(policy, 1, undefined, () => 0)).toBe(750);
    expect(computeRetryDelay(policy, 1, undefined, () => 1)).toBe(1250);
  });

  it('Retry-After 大于退避时以服务端为准', () => {
    const policy = { ...DEFAULT_RETRY_POLICY, baseDelayMs: 100, maxDelayMs: 500, jitterRatio: 0 };
    expect(computeRetryDelay(policy, 1, 2_000)).toBe(2_000);
  });
});

describe('withProgressiveRetry', () => {
  it('瞬态失败后重试成功，并上报每次退避', async () => {
    const onRetry = vi.fn();
    let calls = 0;
    const result = await withProgressiveRetry(
      async () => {
        calls += 1;
        if (calls < 3) throw new Error('fetch failed');
        return 'ok';
      },
      { policy: { maxAttempts: 3, baseDelayMs: 1, maxDelayMs: 2, jitterRatio: 0 }, onRetry },
    );
    expect(result).toBe('ok');
    expect(calls).toBe(3);
    expect(onRetry).toHaveBeenCalledTimes(2);
    expect(onRetry.mock.calls[1]?.[0]).toMatchObject({ attempt: 2, maxAttempts: 3 });
  });

  it('不可重试错误立即抛出', async () => {
    const fn = vi.fn().mockRejectedValue(Object.assign(new Error('HTTP 401'), { status: 401 }));
    await expect(withProgressiveRetry(fn, { policy: { maxAttempts: 3 } })).rejects.toMatchObject({
      status: 401,
    });
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('allowRetry 否决时不再重试（已输出正文的保护）', async () => {
    const fn = vi.fn().mockRejectedValue(new Error('fetch failed'));
    await expect(
      withProgressiveRetry(fn, { policy: { maxAttempts: 3 }, allowRetry: () => false }),
    ).rejects.toThrow('fetch failed');
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('等待期间中止会立即结束', async () => {
    const controller = new AbortController();
    const onRetry = vi.fn(() => controller.abort());
    await expect(
      withProgressiveRetry(async () => {
        throw new Error('fetch failed');
      }, {
        policy: { maxAttempts: 3, baseDelayMs: 5_000, maxDelayMs: 5_000, jitterRatio: 0 },
        signal: controller.signal,
        onRetry,
      }),
    ).rejects.toThrow();
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
