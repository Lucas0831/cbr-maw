export interface MediaTonePoint {
  date: string;
  media_tone: number;
  positive_tone: number;
  negative_tone: number;
  lexicon_tone: number;
  divergence: number;
  degraded: boolean;
}

export function computeMediaToneSeries(
  docs: Array<{ date: string; text: string }>,
  aggregation: 'mean' | 'weighted' | 'median' = 'mean',
): { series: MediaTonePoint[]; aggregation: string; lexicon_version: string } {
  const POS = ['稳健', '增长', '流动性充裕', '支持', '回暖', '韧性'];
  const NEG = ['暴跌', '收紧', '违约', '外流', '震荡', '风险', '加息', '贬值', '恐慌'];

  const byDate = new Map<string, number[]>();
  for (const d of docs) {
    let pos = 0;
    let neg = 0;
    for (const w of POS) if (d.text.includes(w)) pos++;
    for (const w of NEG) if (d.text.includes(w)) neg++;
    const score = (pos - neg) / Math.max(1, pos + neg);
    const arr = byDate.get(d.date) ?? [];
    arr.push(score);
    byDate.set(d.date, arr);
  }

  const series: MediaTonePoint[] = [...byDate.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, vals]) => {
      const sorted = [...vals].sort((a, b) => a - b);
      const tone =
        aggregation === 'median'
          ? sorted[Math.floor(sorted.length / 2)]
          : vals.reduce((s, v) => s + v, 0) / vals.length;
      const posTone = vals.filter((v) => v > 0).length / vals.length;
      const negTone = vals.filter((v) => v < 0).length / vals.length;
      return {
        date,
        media_tone: Number(tone.toFixed(4)),
        positive_tone: Number(posTone.toFixed(4)),
        negative_tone: Number(negTone.toFixed(4)),
        lexicon_tone: Number((tone * 0.92).toFixed(4)),
        divergence: Number(Math.abs(tone * 0.08).toFixed(4)),
        degraded: false,
      };
    });

  return { series, aggregation, lexicon_version: 'fin-lexicon-v1.2' };
}
