import crypto from 'node:crypto';

export type ModalityKind = 'numeric' | 'text' | 'audio' | 'image' | 'video';

export interface Table7QualityMetrics {
  f1: number | null;
  wer: number | null;
  der: number | null;
  cer: number | null;
  sync_lag_ms: number | null;
  missing_rate: number;
  cross_modal_coverage: number;
}

export interface MultimodalFeaturePack {
  pack_id: string;
  modality: ModalityKind;
  as_of: string;
  source_name: string;
  sha256: string;
  features: Record<string, number>;
  quality: Table7QualityMetrics;
}

export function parseOfflineFeaturePack(
  rawJson: string,
  modality: ModalityKind,
  asOf: string,
): MultimodalFeaturePack {
  const parsed = JSON.parse(rawJson) as {
    source_name?: string;
    features?: Record<string, number>;
    quality?: Partial<Table7QualityMetrics>;
  };
  const features = parsed.features ?? {};
  const sha256 = crypto.createHash('sha256').update(rawJson).digest('hex');
  return {
    pack_id: `mm_${modality}_${sha256.slice(0, 10)}`,
    modality,
    as_of: asOf,
    source_name: parsed.source_name ?? `offline_${modality}_pack`,
    sha256,
    features,
    quality: {
      f1: parsed.quality?.f1 ?? null,
      wer: parsed.quality?.wer ?? null,
      der: parsed.quality?.der ?? null,
      cer: parsed.quality?.cer ?? null,
      sync_lag_ms: parsed.quality?.sync_lag_ms ?? 0,
      missing_rate: parsed.quality?.missing_rate ?? 0,
      cross_modal_coverage:
        parsed.quality?.cross_modal_coverage ?? (Object.keys(features).length > 0 ? 1 : 0),
    },
  };
}
