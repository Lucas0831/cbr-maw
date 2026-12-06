import type { DecisionCard, EvidenceItem } from '@cbr-maw/contracts';
import { useCaseStore } from './case';

/**
 * 全局证据索引：`evidence_id → EvidenceItem`。
 *
 * 对话是跨 run 的，历史消息里的 A2UI 数值来自过去研判的卡片。
 * 仅靠「当前卡片」无法解析这些旧证据，因此把见过的卡片证据收进一个进程级索引，
 * 解析时先查索引、再查当前卡片。索引不做持久化：刷新后重新载入卡片时会重建。
 */
const index = new Map<string, EvidenceItem>();

export function indexEvidence(items: Iterable<EvidenceItem>) {
  for (const item of items) {
    if (item?.evidence_id) index.set(item.evidence_id, item);
  }
}

export function indexCard(card: DecisionCard | null) {
  if (card?.evidence?.length) indexEvidence(card.evidence);
}

export function getIndexedEvidence(id: string): EvidenceItem | undefined {
  return index.get(id);
}

export function resetEvidenceIndex() {
  index.clear();
}

// 当前卡片每次变化都补齐索引；模块只加载一次，订阅常驻。
useCaseStore.subscribe((state) => indexCard(state.currentCard));
