export type SentimentTier = '非常负面' | '轻微负面' | '中性' | '轻微积极' | '非常积极' | '缺失';
export type QualityTier = '极低' | '较低' | '中等' | '较高' | '极高' | '缺失';

export interface SemanticDimension {
  key: string;
  label_zh: string;
  raw_value: number | null;
  semantic_label: SentimentTier | QualityTier;
  missing: boolean;
}

const SENTIMENT_LABELS: SentimentTier[] = ['非常负面', '轻微负面', '中性', '轻微积极', '非常积极'];
const QUALITY_LABELS: QualityTier[] = ['极低', '较低', '中等', '较高', '极高'];

function bucketize(
  val: number | null | undefined,
  isQuality: boolean,
): { label: SentimentTier | QualityTier; missing: boolean } {
  if (val === null || val === undefined || Number.isNaN(val)) {
    return { label: '缺失', missing: true };
  }
  const clamped = Math.max(0, Math.min(0.9999, val));
  const idx = Math.floor(clamped * 5);
  return { label: isQuality ? QUALITY_LABELS[idx] : SENTIMENT_LABELS[idx], missing: false };
}

/**
 * FR-02：8 维多模态指标语义化（数值给计量模型，标签给大模型，缺失绝不填 0）。
 */
export function semanticize8Dimensions(inputs: Partial<Record<string, number | null>>): SemanticDimension[] {
  const defs: Array<{ key: string; label_zh: string; isQuality: boolean }> = [
    { key: 'text_formality', label_zh: '文本正式度', isQuality: true },
    { key: 'audio_sentiment', label_zh: '音频情绪概率', isQuality: false },
    { key: 'image_sentiment', label_zh: '图像情绪', isQuality: false },
    { key: 'video_persuasiveness', label_zh: '视频说服力', isQuality: true },
    { key: 'text_image_sentiment', label_zh: '文本+图像综合情绪', isQuality: false },
    { key: 'text_video_credibility', label_zh: '文本+视频可信度', isQuality: true },
    { key: 'image_video_activity', label_zh: '图像+视频经济活跃度', isQuality: false },
    { key: 'multimodal_state_score', label_zh: '全模态状态评分', isQuality: false },
  ];

  return defs.map((d) => {
    const raw = inputs[d.key] ?? null;
    const { label, missing } = bucketize(raw, d.isQuality);
    return {
      key: d.key,
      label_zh: d.label_zh,
      raw_value: raw,
      semantic_label: label,
      missing,
    };
  });
}
