import type { DecisionCard, EvidenceItem } from '@cbr-maw/contracts';
import { getIndexedEvidence, indexEvidence } from '../store/evidence';

/**
 * 把 A2UI 的 `ref("ev_xxx")` 解析为确定性数值。
 *
 * 先查全局证据索引（覆盖历史 run 的证据），再查当前卡片与调用方补充的证据。
 * 只认工具证据（`kind === 'tool'` 且有数值）——这是「LLM 不产数值」的最后一环：
 * 即便模型写了 ref，若证据不存在或不是确定性工具结果，也解析为 null，
 * 由渲染器降级为「未核验」，绝不凭空造数。
 */
export function makeEvidenceResolver(
  card: DecisionCard | null,
  extra: EvidenceItem[] = [],
): (evidenceId: string) => { value: number; unit?: string } | null {
  const pool = new Map<string, EvidenceItem>();
  for (const e of card?.evidence ?? []) pool.set(e.evidence_id, e);
  for (const e of extra) pool.set(e.evidence_id, e);
  if (pool.size) indexEvidence(pool.values());

  return (evidenceId: string) => resolve(evidenceId, pool);
}

function resolve(
  evidenceId: string,
  pool: Map<string, EvidenceItem>,
): { value: number; unit?: string } | null {
  // 支持 `ev_x.field` 形式：只取证据本体数值，字段级派生暂不展开。
  const baseId = evidenceId.split('.')[0];
  const item = pool.get(baseId) ?? getIndexedEvidence(baseId);
  if (!item) return null;
  if (item.kind !== 'tool') return null;
  if (typeof item.value !== 'number') return null;
  return { value: item.value, unit: item.unit };
}
