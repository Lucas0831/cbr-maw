import { z } from 'zod';

// ---------------------------------------------------------------------------
// ACI（Agent-Computer Interface）：统一返回信封与可自纠错报错
// ---------------------------------------------------------------------------

export const AciErrKindSchema = z.enum([
  'E_DATA_MISSING',
  'E_NOT_FOUND',
  'E_PERMISSION_DENIED',
  'E_PIT_VIOLATION',
  'E_NEED_LOGIN',
  'E_INVALID_PARAMS',
  'E_RATE_LIMITED',
  'E_TIMEOUT',
]);
export type AciErrKind = z.infer<typeof AciErrKindSchema>;

export const AciProvenanceSchema = z.object({
  source: z.string(),
  available_at: z.string().optional(),
  derived_from: z.string().optional(),
  /** 外部抓取内容强制标 true，触发污点传播与注入隔离。 */
  untrusted: z.boolean().optional(),
});
export type AciProvenance = z.infer<typeof AciProvenanceSchema>;

export const AciOkSchema = z.object({
  ok: z.literal(true),
  /** 唯一 URI 句柄，供引用或后续 read。 */
  handle: z.string(),
  /** 紧凑摘要；整条工具返回硬限 ≤ 1.5k tokens。 */
  summary: z.string(),
  preview: z.unknown().optional(),
  cursor: z.string().nullable().optional(),
  as_of: z.string(),
  provenance: AciProvenanceSchema,
});
export type AciOk = z.infer<typeof AciOkSchema>;

export const AciErrSchema = z.object({
  ok: z.literal(false),
  kind: AciErrKindSchema,
  reason: z.string(),
  hint: z.string(),
  suggestions: z.array(z.string()).optional(),
  retryable: z.boolean(),
});
export type AciErr = z.infer<typeof AciErrSchema>;

export const AciEnvelopeSchema = z.union([AciOkSchema, AciErrSchema]);
export type AciEnvelope = z.infer<typeof AciEnvelopeSchema>;

// ---------------------------------------------------------------------------
// 全 App Copilot：ViewContext（结构化页面登记）
// ---------------------------------------------------------------------------

export const ViewSelectionSchema = z.object({
  kind: z.enum(['row', 'range', 'evidence', 'dimension', 'text']),
  uri: z.string().optional(),
  range: z.tuple([z.string(), z.string()]).optional(),
  text: z.string().optional(),
});
export type ViewSelection = z.infer<typeof ViewSelectionSchema>;

export const ViewActionRiskSchema = z.enum(['L0', 'L1', 'L2']);
export type ViewActionRisk = z.infer<typeof ViewActionRiskSchema>;

/** 当前视图可执行的命令；agent 只能从目录里选，执行前仍会二次校验。 */
export const ViewActionSchema = z.object({
  id: z.string(),
  label: z.string(),
  risk: ViewActionRiskSchema,
  enabled: z.boolean().default(true),
});
export type ViewAction = z.infer<typeof ViewActionSchema>;

export const ViewContextSchema = z.object({
  space: z.string(),
  route: z.string(),
  title: z.string(),
  as_of: z.string(),
  /** 屏幕上正在展示的对象 URI。 */
  resources: z.array(z.string()).default([]),
  selection: ViewSelectionSchema.nullable().default(null),
  visible_range: z.object({ start: z.string(), end: z.string() }).optional(),
  /** 当前视图可触发的命令 ID。 */
  actions: z.array(z.string()).default([]),
  /** 命令目录：带标签与风险，供 agent 选择 L0 动作或发起 L1/L2 确认。 */
  action_catalog: z.array(ViewActionSchema).default([]),
});
export type ViewContext = z.infer<typeof ViewContextSchema>;
