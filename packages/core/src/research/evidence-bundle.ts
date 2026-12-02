export interface TrackALightTextBundle {
  event_id: string;
  summary_zh: string;
  slice_link: string;
  title: string;
  source: string;
  published_at: string;
  token_compression_ratio: number;
}

export interface TrackBStructuredEvent {
  event_id: string;
  event_type: 'cross_border_stress' | 'policy_shock' | 'liquidity_squeeze' | 'green_finance' | 'climate';
  entities: string[];
  date: string;
  historical_frequency: number;
  shock_direction: 'negative' | 'positive' | 'mixed';
  severity: number;
  numeric_factors: Record<string, number>;
  modality_conflict: boolean;
}

export interface DualTrackEvidenceBundle {
  track_a: TrackALightTextBundle;
  track_b: TrackBStructuredEvent;
}

/**
 * FR-03：双轨证据包（40–80 字摘要 100% 反查原文切片 + 显式保留矛盾证据）。
 */
export function buildDualTrackBundle(params: {
  eventId: string;
  title: string;
  source: string;
  publishedAt: string;
  rawText: string;
  sliceLink: string;
  entities?: string[];
  modalityConflict?: boolean;
}): DualTrackEvidenceBundle {
  const cleaned = params.rawText.replace(/\s+/g, ' ').trim();
  const targetLen = Math.min(78, Math.max(40, cleaned.length));
  const summary = cleaned.length <= 80 ? cleaned : `${cleaned.slice(0, targetLen - 1)}…`;
  const ratio = cleaned.length > 0 ? Number((1 - summary.length / cleaned.length).toFixed(3)) : 0;

  return {
    track_a: {
      event_id: params.eventId,
      summary_zh: summary,
      slice_link: params.sliceLink,
      title: params.title,
      source: params.source,
      published_at: params.publishedAt,
      token_compression_ratio: Math.max(0, ratio),
    },
    track_b: {
      event_id: params.eventId,
      event_type: 'cross_border_stress',
      entities: params.entities ?? ['跨境金融市场'],
      date: params.publishedAt.slice(0, 10),
      historical_frequency: 1,
      shock_direction: params.modalityConflict ? 'mixed' : 'negative',
      severity: 0.65,
      numeric_factors: {},
      modality_conflict: Boolean(params.modalityConflict),
    },
  };
}
