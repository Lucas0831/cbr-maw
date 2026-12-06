import { z } from 'zod';

// ---------------------------------------------------------------------------
// 监控：三层差异 / 命中台账（跨 core 与 web 共享的纯类型，无运行时依赖）
// ---------------------------------------------------------------------------

export const DataLayerDeltaSchema = z.object({
  new_series: z.array(z.string()),
  coverage_from: z.number().nullable(),
  coverage_to: z.number().nullable(),
  dims_from: z.number().nullable(),
  dims_to: z.number().nullable(),
});
export type DataLayerDelta = z.infer<typeof DataLayerDeltaSchema>;

export const HorizonDeltaSchema = z.object({
  h5: z.number().nullable(),
  h10: z.number().nullable(),
  h20: z.number().nullable(),
});
export type HorizonDelta = z.infer<typeof HorizonDeltaSchema>;

export const ConclusionDeltaSchema = z.object({
  risk_level: z.object({ from: z.string(), to: z.string() }).nullable(),
  confidence: z.object({ from: z.number(), to: z.number() }).nullable(),
  horizons: HorizonDeltaSchema,
  actions: z.array(z.object({ role: z.string(), from: z.string(), to: z.string() })),
  conflicts_added: z.number(),
  conflicts_resolved: z.number(),
  new_kb_citations: z.number(),
});
export type ConclusionDelta = z.infer<typeof ConclusionDeltaSchema>;

export const AttributionSchema = z.object({
  target: z.string(),
  evidence_ids: z.array(z.string()),
  statement: z.string(),
});
export type Attribution = z.infer<typeof AttributionSchema>;

export const CardDeltaSchema = z.object({
  has_baseline: z.boolean(),
  baseline_run_id: z.string().optional(),
  baseline_at: z.string().optional(),
  data: DataLayerDeltaSchema,
  conclusions: ConclusionDeltaSchema,
  attributions: z.array(AttributionSchema),
  material: z.boolean(),
  quiet_reason: z.string().optional(),
});
export type CardDelta = z.infer<typeof CardDeltaSchema>;

export const LedgerHorizonStatsSchema = z.object({
  h5: z.number().nullable(),
  h10: z.number().nullable(),
  h20: z.number().nullable(),
});
export type LedgerHorizonStats = z.infer<typeof LedgerHorizonStatsSchema>;

export const LedgerStatsSchema = z.object({
  total: z.number(),
  settled: z.number(),
  hit_rate: LedgerHorizonStatsSchema,
  false_alarm: LedgerHorizonStatsSchema,
  miss: LedgerHorizonStatsSchema,
});
export type LedgerStats = z.infer<typeof LedgerStatsSchema>;

export const MonitorConfigSchema = z.object({
  sweepAt: z.string(),
  intradayEnabled: z.boolean(),
  cooldownMinutes: z.number(),
  maxFullRunsPerDay: z.number(),
  dailyTokenBudget: z.number(),
  sweepEnabled: z.boolean(),
});
export type MonitorConfig = z.infer<typeof MonitorConfigSchema>;

export const MonitorStateSchema = z.object({
  lastSweepDate: z.string().nullable(),
  lastFullRunAt: z.string().nullable(),
  lastFullRunId: z.string().nullable(),
  dayKey: z.string().nullable(),
  fullRunsToday: z.number(),
  tokensToday: z.number(),
  lastGateAt: z.string().nullable(),
});
export type MonitorState = z.infer<typeof MonitorStateSchema>;

export const WebhookFormatSchema = z.enum(['feishu', 'wecom', 'dingtalk', 'generic']);
export type WebhookFormat = z.infer<typeof WebhookFormatSchema>;

export const NotifyConfigSchema = z.object({
  nativeEnabled: z.boolean(),
  webhookUrl: z.string(),
  webhookFormat: WebhookFormatSchema,
  minLevel: z.enum(['low', 'medium', 'high', 'critical']),
  requireAckForCritical: z.boolean(),
});
export type NotifyConfig = z.infer<typeof NotifyConfigSchema>;

// ---------------------------------------------------------------------------
// Agent 工作台：会话、消息、工具轨迹与观测指标
// 桌面端与浏览器共用同一份类型；持久化在本地数据目录，不上传任何第三方。
// ---------------------------------------------------------------------------

export type AgentMessageRole = 'user' | 'assistant';

export const AgentCitationSchema = z.object({
  id: z.string(),
  kind: z.enum(['memory', 'kb', 'card']),
  title: z.string(),
  excerpt: z.string().optional(),
  source: z.string().optional(),
  /** 引用来自哪次研判；跨 run 打开证据时用。 */
  run_id: z.string().optional(),
  score: z.number().nullable().optional(),
  /** 记忆/知识条目的可用时点，用于说明「为什么此刻能看到它」。 */
  available_at: z.string().optional(),
});
export type AgentCitation = z.infer<typeof AgentCitationSchema>;

/** 等待人工确认的页面动作；L1/L2 由 agent 发起、人点击后继续。 */
export const PendingActionSchema = z.object({
  request_id: z.string(),
  session_id: z.string(),
  run_id: z.string(),
  action_id: z.string(),
  label: z.string(),
  risk: z.enum(['L1', 'L2']),
  reason: z.string(),
  action_preview: z.string(),
  created_at: z.string(),
  status: z.enum(['pending', 'approved', 'rejected', 'expired']).default('pending'),
  result: z.string().optional(),
});
export type PendingAction = z.infer<typeof PendingActionSchema>;

export const AgentActionDecisionSchema = z.object({
  sessionId: z.string(),
  requestId: z.string(),
  decision: z.enum(['approve', 'reject']),
  /** L2 必须显式二次确认。 */
  confirmed: z.boolean().optional(),
  result: z.string().optional(),
});
export type AgentActionDecision = z.infer<typeof AgentActionDecisionSchema>;
