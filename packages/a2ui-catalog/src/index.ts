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
