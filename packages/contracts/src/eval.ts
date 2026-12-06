import { z } from 'zod';

// ---------------------------------------------------------------------------
// 预警表现层评估（kernel `eval.prediction` / `eval.paired_ci`）
// ---------------------------------------------------------------------------

/** 单个期限的预警表现指标；不可计算时为 null，note 说明原因。 */
export const EvalHorizonMetricSchema = z.object({
  horizon: z.number(),
  n: z.number(),
  positives: z.number(),
  prevalence: z.number().nullable(),
  pr_auc: z.number().nullable(),
  top10_recall: z.number().nullable(),
  brier: z.number().nullable(),
  ece: z.number().nullable(),
  lead_time_days: z.number().nullable(),
  fallback_days: z.number().optional(),
  note: z.string().nullable().optional(),
});
export type EvalHorizonMetric = z.infer<typeof EvalHorizonMetricSchema>;

export interface EvalPredictionResult {
  method: 'walk_forward' | 'explicit_input';
  model_version: string;
  label_rule: string;
  label_threshold: number | null;
  as_of: string | null;
  eval_dates: string[];
  n_used: number;
  n_skipped: number;
  horizons: Record<string, EvalHorizonMetric>;
  limitations: string[];
}

export interface PairedCiResult {
  statistic: 'mean_diff';
  estimate: number | null;
  ci_low: number | null;
  ci_high: number | null;
  n: number;
  n_bootstrap: number;
  seed: number;
  significant: boolean | null;
  note: string | null;
}

export const WilsonIntervalResultSchema = z.object({
  estimate: z.number(),
  ci_low: z.number(),
  ci_high: z.number(),
  n: z.number().int(),
  k: z.number().int(),
});
export type WilsonIntervalResult = z.infer<typeof WilsonIntervalResultSchema>;

export const MeanIntervalResultSchema = z.object({
  estimate: z.number(),
  ci_low: z.number(),
  ci_high: z.number(),
  n: z.number().int(),
});
export type MeanIntervalResult = z.infer<typeof MeanIntervalResultSchema>;
