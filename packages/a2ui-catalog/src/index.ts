import { z } from 'zod';

export const ALLOWED_CATALOG_COMPONENTS = [
  'Column',
  'Row',
  'Grid',
  'Card',
  'Divider',
  'MetricCard',
  'RiskBadge',
  'EvidenceCard',
  'ConflictCard',
  'TransmissionChain',
  'ConfirmActionCard',
  'MarkdownProse',
  'ProbabilityLadder',
  'ActorCard',
  'ConflictMatrix',
  'MetricWithCI',
] as const;

export type CatalogComponentType = (typeof ALLOWED_CATALOG_COMPONENTS)[number];

export const CatalogSchemas: Record<CatalogComponentType, z.ZodTypeAny> = {
  Column: z.object({ gap: z.string().optional() }),
  Row: z.object({ gap: z.string().optional() }),
  Grid: z.object({ cols: z.number().min(1).max(4).optional() }),
  Card: z.object({ title: z.string().optional(), subtitle: z.string().optional() }),
  Divider: z.object({}),
  MetricCard: z.object({
    label: z.string(),
    value: z.union([z.string(), z.number()]),
    subtext: z.string().optional(),
  }),
  RiskBadge: z.object({
    level: z.enum(['low', 'medium', 'high', 'critical']),
    label: z.string().optional(),
  }),
  EvidenceCard: z.object({
    evidence_id: z.string(),
    title: z.string(),
    excerpt: z.string().optional(),
    as_of: z.string().optional(),
  }),
  ConflictCard: z.object({
    kind: z.string(),
    topic: z.string(),
    resolution_note: z.string(),
  }),
  TransmissionChain: z.object({
    nodes: z.array(z.string()),
  }),
  ConfirmActionCard: z.object({
    title: z.string(),
    description: z.string(),
    risk_level: z.enum(['L1', 'L2']),
    action_id: z.string(),
    idempotency_key: z.string(),
  }),
  MarkdownProse: z.object({
    content: z.string(),
  }),
  // 概率梯：每个期限的概率都必须走 ref()，null 表示该期限未接入（显示为「未接入」）。
  ProbabilityLadder: z.object({
    title: z.string().optional(),
    as_of: z.string().optional(),
    horizons: z.array(
      z.object({
        label: z.string(),
        value: z.union([z.string(), z.null()]),
        note: z.string().optional(),
      }),
    ),
  }),
  // 三主体风险卡：等级/动作/理由均为文本或枚举，损失口径为文本；数值不放这里。
  ActorCard: z.object({
    role: z.enum(['regulator', 'investor', 'financing', 'institution']),
    role_label: z.string(),
    level: z.enum(['low', 'medium', 'high', 'critical']).optional(),
    action: z.string(),
    reason: z.string(),
    loss_basis: z.string().optional(),
    as_of: z.string().optional(),
    stale: z.boolean().optional(),
  }),
  // 冲突矩阵：事实 / 方向 / 偏好 三类分歧分组展示，偏好差异永久保留。
  ConflictMatrix: z.object({
    title: z.string().optional(),
    conflicts: z.array(
      z.object({
        kind: z.enum(['fact', 'directional', 'preference', 'modality_conflict']),
        topic: z.string(),
        roles_involved: z.array(z.string()),
        positions: z.record(z.string(), z.string()),
        resolved: z.boolean(),
        resolution_note: z.string(),
      }),
    ),
  }),
  // 带区间的指标：值 / 置信区间 / 配对 p / 样本量；数值字段走 ref()。
  MetricWithCI: z.object({
    label: z.string(),
    value: z.union([z.string(), z.null()]),
    ci_low: z.union([z.string(), z.null()]).optional(),
    ci_high: z.union([z.string(), z.null()]).optional(),
    p_value: z.union([z.string(), z.null()]).optional(),
    n: z.number().nullable().optional(),
    significant: z.boolean().optional(),
    unit: z.string().optional(),
  }),
};

export function validateCatalogComponent(
  component: string,
  props: Record<string, unknown>,
): { ok: true; type: CatalogComponentType } | { ok: false; reason: string } {
  if (!ALLOWED_CATALOG_COMPONENTS.includes(component as CatalogComponentType)) {
    return {
      ok: false,
      reason: `组件 "${component}" 未在 A2UI 白名单目录中登记，已按 fail-closed 策略拒收。`,
    };
  }
  const schema = CatalogSchemas[component as CatalogComponentType];
  const parsed = schema.safeParse(props);
  if (!parsed.success) {
    return {
      ok: false,
      reason: `组件 "${component}" 属性校验失败：${parsed.error.issues[0]?.message ?? '格式错误'}`,
    };
  }
  return { ok: true, type: component as CatalogComponentType };
}

// ---------------------------------------------------------------------------
// 数值引用约束（LLM 不产数值）
//
// 结构化数值字段（如 MetricCard.value）只接受证据句柄引用 `ref("ev_xxx")`，
// 由前端从证据池解析真实数值；若模型直接填字面数字，协议层拒收或降级为
// 「未核验文本」，绝不让 LLM 自产的数字冒充确定性工具结果。
// ---------------------------------------------------------------------------

/** 结构化数值组件 → 必须走 `ref()` 的字段名。 */
export const REF_NUMERIC_FIELDS: Partial<Record<CatalogComponentType, string[]>> = {
  MetricCard: ['value'],
  MetricWithCI: ['value', 'ci_low', 'ci_high', 'p_value'],
};

const REF_PATTERN = /^ref\(\s*["']?([^"')]+)["']?\s*\)$/;

/** 解析 `ref("ev_xxx")` → 证据 id；非 ref 形态返回 null。 */
export function parseRef(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const m = REF_PATTERN.exec(value.trim());
  return m ? m[1].trim() : null;
}

export type RefCheck =
  | { status: 'ok'; evidenceId: string }
  /** 流式未闭合（如 `ref("ev_01`）：应渲染骨架态，不判违规。 */
  | { status: 'streaming_pending' }
  /** 明确出现字面数字或非 ref 文本：拦截/降级。 */
  | { status: 'literal_violation'; reason: string };

/**
 * 校验某个结构化数值字段。
 * @param streaming 流式解析中：未闭合的 `ref(` 视为 pending 而非违规。
 */
export function checkNumericRef(value: unknown, streaming = false): RefCheck {
  const evidenceId = parseRef(value);
  if (evidenceId) return { status: 'ok', evidenceId };

  if (typeof value === 'string' && streaming) {
    const trimmed = value.trim();
    // 半截 ref：以 `ref(` 开头但尚未闭合。
    if (trimmed.startsWith('ref(') && !trimmed.endsWith(')')) {
      return { status: 'streaming_pending' };
    }
  }

  if (typeof value === 'number') {
    return {
      status: 'literal_violation',
      reason: '结构化数值字段只接受 ref("ev_xxx") 证据引用，不允许 LLM 直接产出字面数字。',
    };
  }
  if (typeof value === 'string') {
    return {
      status: 'literal_violation',
      reason: '结构化数值字段只接受 ref("ev_xxx") 证据引用，当前为未核验文本。',
    };
  }
  return {
    status: 'literal_violation',
    reason: '结构化数值字段缺失或类型非法。',
  };
}
