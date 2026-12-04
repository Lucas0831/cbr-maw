export interface ReflectionWeightUpdate {
  case_id: string;
  old_weight: number;
  new_weight: number;
  outcome_delta: number;
  reason: string;
  updated_at: string;
}

/**
 * FR-14：HLR 深层复盘，依据事后真实风险演化误差动态调整历史案例记忆权重并留痕。
 */
export function computeHlrWeightUpdate(params: {
  caseId: string;
  oldWeight: number;
  predictedProb: number;
  realizedHighStress: boolean;
}): ReflectionWeightUpdate {
  const target = params.realizedHighStress ? 1 : 0;
  const err = Math.abs(target - params.predictedProb);
  const delta = err < 0.25 ? 0.08 : -0.1;
  const next = Math.max(0.1, Math.min(2.0, Number((params.oldWeight + delta).toFixed(4))));
  return {
    case_id: params.caseId,
    old_weight: params.oldWeight,
    new_weight: next,
    outcome_delta: Number(err.toFixed(4)),
    reason:
      err < 0.25 ? '事后实际演化与预警方向一致，上调案例检索权重' : '事后实际演化存在偏差，下调案例检索权重',
    updated_at: new Date().toISOString(),
  };
}
