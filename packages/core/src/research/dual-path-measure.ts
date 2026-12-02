export interface DualPathMeasureResult {
  path_a_var_95: number | null;
  path_a_es_95: number | null;
  path_a_available: boolean;
  path_b_llm_var: number | null;
  path_b_exploratory_only: true;
  confidence_cap: number;
  plugin_slot_status: 'reserved_unattached' | 'attached';
}

export function buildDualPathMeasure(params: {
  pathAVar: number | null;
  pathAEs: number | null;
  pathBLlmVar?: number | null;
}): DualPathMeasureResult {
  const available = params.pathAVar !== null && params.pathAEs !== null;
  return {
    path_a_var_95: params.pathAVar,
    path_a_es_95: params.pathAEs,
    path_a_available: available,
    path_b_llm_var: params.pathBLlmVar ?? null,
    path_b_exploratory_only: true,
    confidence_cap: available ? 1.0 : 0.45,
    plugin_slot_status: 'reserved_unattached',
  };
}
