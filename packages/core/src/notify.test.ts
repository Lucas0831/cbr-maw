import { describe, expect, it, vi } from 'vitest';
import {
  buildWebhookPayload,
  DEFAULT_NOTIFY_CONFIG,
  dispatchAlert,
  meetsLevel,
  type AlertMessage,
} from './monitor/notify.js';

const msg: AlertMessage = {
  title: '风险变化：HIGH',
  body: '等级 medium → high；机构 Watch → Hedge',
  runId: 'run_1',
  level: 'high',
};

describe('alert level threshold', () => {
  it('respects the configured minimum', () => {
    expect(meetsLevel('high', 'high')).toBe(true);
    expect(meetsLevel('critical', 'high')).toBe(true);
    expect(meetsLevel('medium', 'high')).toBe(false);
    expect(meetsLevel('low', 'medium')).toBe(false);
  });
});

describe('webhook payload formats', () => {
  it('uses each platform own field names', () => {
    const feishu = buildWebhookPayload('feishu', msg).body as Record<string, unknown>;
    const wecom = buildWebhookPayload('wecom', msg).body as Record<string, unknown>;
    const ding = buildWebhookPayload('dingtalk', msg).body as Record<string, unknown>;
    const generic = buildWebhookPayload('generic', msg).body as Record<string, unknown>;

    expect(feishu).toHaveProperty('msg_type');
    expect(wecom).toHaveProperty('msgtype');
    expect(ding).toHaveProperty('msgtype');
    // 通用格式必须是结构化字段，不能被压成纯文本——下游可能要用 run_id。
    expect(generic.run_id).toBe('run_1');
    expect(generic.level).toBe('high');
  });
});

describe('dispatchAlert', () => {
  it('skips everything below the threshold without calling senders', async () => {
    const native = vi.fn();
    const fetchImpl = vi.fn();
    const res = await dispatchAlert({
      message: { ...msg, level: 'low' },
      config: { ...DEFAULT_NOTIFY_CONFIG, webhookUrl: 'https://example.com/hook' },
      nativeSender: native,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(res.skippedReason).toContain('低于通知阈值');
    expect(native).not.toHaveBeenCalled();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('sends native and webhook when both configured', async () => {
    const native = vi.fn();
    const fetchImpl = vi.fn(async () => new Response('ok', { status: 200 }));
    const res = await dispatchAlert({
      message: msg,
      config: { ...DEFAULT_NOTIFY_CONFIG, webhookUrl: 'https://example.com/hook', webhookFormat: 'wecom' },
      nativeSender: native,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(res.sent).toEqual({ native: true, webhook: true });
    expect(res.errors).toEqual([]);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('reports webhook failure without throwing', async () => {
    const fetchImpl = vi.fn(async () => new Response('nope', { status: 500 }));
    const res = await dispatchAlert({
      message: msg,
      config: { ...DEFAULT_NOTIFY_CONFIG, webhookUrl: 'https://example.com/hook' },
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(res.sent.webhook).toBe(false);
    expect(res.errors[0]).toContain('HTTP 500');
  });

  it('tolerates a native sender that throws', async () => {
    const res = await dispatchAlert({
      message: msg,
      config: { ...DEFAULT_NOTIFY_CONFIG },
      nativeSender: () => {
        throw new Error('no notification permission');
      },
    });
    expect(res.sent.native).toBe(false);
    expect(res.errors[0]).toContain('原生通知失败');
  });

  it('does nothing when webhook url is blank', async () => {
    const fetchImpl = vi.fn();
    const res = await dispatchAlert({
      message: msg,
      config: { ...DEFAULT_NOTIFY_CONFIG, webhookUrl: '   ' },
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(res.sent.webhook).toBe(false);
  });
});
