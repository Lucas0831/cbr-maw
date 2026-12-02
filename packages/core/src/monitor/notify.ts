/**
 * 告警分发：原生通知 / 企业微信 / 飞书 / 钉钉 / 通用 webhook。
 *
 * 产品约束：
 * - **只发变化**（由 `computeDelta().material` 保证），不做"已巡检"式废话通知。
 * - 等级阈值可配（默认 high 起）。
 * - `critical` 要求确认：标记会一直保留，直到用户处理（审计链的一部分）。
 *
 * 这里只负责「把一条已判定为实质变化的消息发出去」，不负责判断变化。
 */

export type WebhookFormat = 'feishu' | 'wecom' | 'dingtalk' | 'generic';

export interface NotifyConfig {
  /** 系统原生通知（桌面端）。 */
  nativeEnabled: boolean;
  /** webhook 地址；空串表示不启用。 */
  webhookUrl: string;
  webhookFormat: WebhookFormat;
  /** 发送的最低等级；低于该等级不发。 */
  minLevel: 'low' | 'medium' | 'high' | 'critical';
  /** critical 是否要求人工确认。 */
  requireAckForCritical: boolean;
}

export const DEFAULT_NOTIFY_CONFIG: NotifyConfig = {
  nativeEnabled: true,
  webhookUrl: '',
  webhookFormat: 'feishu',
  minLevel: 'high',
  requireAckForCritical: true,
};

const LEVEL_RANK: Record<string, number> = { low: 0, medium: 1, high: 2, critical: 3 };

export function meetsLevel(level: string, minLevel: string): boolean {
  return (LEVEL_RANK[level] ?? 0) >= (LEVEL_RANK[minLevel] ?? 2);
}

const LEVEL_LABEL: Record<string, string> = {
  low: '低风险',
  medium: '中度风险',
  high: '高风险',
  critical: '极高风险',
};

export interface AlertMessage {
  title: string;
  body: string;
  runId: string;
  level: string;
  asOf?: string;
}

/** 按平台拼装 webhook 请求体。各平台字段名不同，不能共用一个模板。 */
export function buildWebhookPayload(
  format: WebhookFormat,
  msg: AlertMessage,
): { body: unknown; headers: Record<string, string> } {
  const levelText = LEVEL_LABEL[msg.level] ?? msg.level;
  const text = `${msg.title}\n${msg.body}\n风险等级：${levelText}\n研判编号：${msg.runId}`;

  switch (format) {
    case 'feishu':
      return {
        body: { msg_type: 'text', content: { text } },
        headers: { 'Content-Type': 'application/json' },
      };
    case 'wecom':
      return {
        body: { msgtype: 'text', text: { content: text } },
        headers: { 'Content-Type': 'application/json' },
      };
    case 'dingtalk':
      return {
        body: { msgtype: 'text', text: { content: text } },
        headers: { 'Content-Type': 'application/json' },
      };
    case 'generic':
    default:
      return {
        body: {
          title: msg.title,
          body: msg.body,
          level: msg.level,
          run_id: msg.runId,
          as_of: msg.asOf ?? null,
        },
        headers: { 'Content-Type': 'application/json' },
      };
  }
}

export interface DispatchResult {
  sent: { native: boolean; webhook: boolean };
  skippedReason?: string;
  errors: string[];
}

/**
 * 分发一条告警。`nativeSender` 由宿主注入（桌面端走 Electron，服务端可写日志）。
 * 发送失败不抛错——告警失败不能阻断研判主流程，但必须记录原因。
 */
export async function dispatchAlert(params: {
  message: AlertMessage;
  config: NotifyConfig;
  nativeSender?: (msg: AlertMessage) => void | Promise<void>;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): Promise<DispatchResult> {
  const { message, config, nativeSender, timeoutMs = 8000 } = params;
  const fetchImpl = params.fetchImpl ?? fetch;
  const errors: string[] = [];

  if (!meetsLevel(message.level, config.minLevel)) {
    return {
      sent: { native: false, webhook: false },
      skippedReason: `等级 ${message.level} 低于通知阈值 ${config.minLevel}`,
      errors,
    };
  }

  let nativeSent = false;
  if (config.nativeEnabled && nativeSender) {
    try {
      await nativeSender(message);
      nativeSent = true;
    } catch (err) {
      errors.push(`原生通知失败：${err instanceof Error ? err.message : String(err)}`);
    }
  }

  let webhookSent = false;
  if (config.webhookUrl.trim()) {
    const { body, headers } = buildWebhookPayload(config.webhookFormat, message);
    try {
      const res = await fetchImpl(config.webhookUrl.trim(), {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.ok) {
        webhookSent = true;
      } else {
        errors.push(`webhook 返回 HTTP ${res.status}`);
      }
    } catch (err) {
      errors.push(`webhook 请求失败：${err instanceof Error ? err.message : String(err)}`);
    }
  }

  return { sent: { native: nativeSent, webhook: webhookSent }, errors };
}
