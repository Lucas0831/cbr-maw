import type { EvidenceItem, RiskLevel } from '@cbr-maw/contracts';
import { assessCoverage, type CoverageAssessment } from '../research/coverage.js';
import type { SidecarSupervisor } from '../sidecar/supervisor.js';
import type { HorizonProbs, PaperRunState } from './paper-graph.js';
import type { StageContext } from './r2-r5-stages.js';

export async function runStageMi(
  ctx: StageContext & { kernel: SidecarSupervisor },
  state: PaperRunState,
): Promise<PaperRunState> {
  const { runId, asOf, onEvent } = state;
  ctx.assertNotAborted(state);
  const limitations = [...state.limitations];
  const evidencePool = new Map(state.evidencePool);
  let cfsiValue: number | null = null;
  let cfsiPercentile: number | null = null;
  let cfsiLevel: RiskLevel | null = null;
  let coverage: CoverageAssessment | null = null;
  const horizonProbs: HorizonProbs = { h5: null, h10: null, h20: null };
  let drivers: Array<Record<string, unknown>> = [];
  let modalityContrib: Record<string, unknown> = {};

  ctx.emit(onEvent, runId, 'MI', 'stage_start', `锁定分析时点 ${asOf.slice(0, 10)}，计算共同风险基础信号`);

  try {
    const cfsiRes = await ctx.kernel.request<{
      cfsi?: number;
      level?: string;
      tau?: number;
      dims?: Record<string, unknown>;
      missing_dims?: string[];
      limitations?: string[];
    }>('cfsi.compute', { as_of: asOf });
    if (typeof cfsiRes?.cfsi === 'number') {
      cfsiValue = cfsiRes.cfsi;
      cfsiPercentile = Number((cfsiRes.cfsi / 100).toFixed(4));
    }
    if (
      cfsiRes?.level === 'low' ||
      cfsiRes?.level === 'medium' ||
      cfsiRes?.level === 'high' ||
      cfsiRes?.level === 'critical'
    ) {
      cfsiLevel = cfsiRes.level;
    }
    if (Array.isArray(cfsiRes?.limitations)) {
      for (const l of cfsiRes.limitations) {
        if (!limitations.includes(l)) limitations.push(l);
      }
    }
    const dimKeys = Object.keys((cfsiRes?.dims as Record<string, unknown> | undefined) ?? {});
    const missing = Array.isArray((cfsiRes as { missing_dims?: string[] })?.missing_dims)
      ? ((cfsiRes as { missing_dims?: string[] }).missing_dims as string[])
      : [];
    coverage = assessCoverage({ availableDims: dimKeys, missingDims: missing });
  } catch {
    limitations.push('CFSI 压力指数未能完整计算（部分维度可能缺失）。');
  }

  try {
    const sigRes = await ctx.kernel.request<{
      signal_id?: string;
      value?: number;
      level?: string;
      limitations?: string[];
    }>('signal.compute', { as_of: asOf });
    if (typeof sigRes?.value === 'number') {
      const sigEvId = `ev_sig_${runId.slice(-6)}`;
      evidencePool.set(sigEvId, {
        evidence_id: sigEvId,
        kind: 'signal',
        tool: 'signal.compute',
        value: sigRes.value,
        unit: 'score',
        as_of: asOf,
        title: '共同多模态风险基础信号',
      });
    }
    const horizons: Array<[5 | 10 | 20, 'h5' | 'h10' | 'h20']> = [
      [5, 'h5'],
      [10, 'h10'],
      [20, 'h20'],
    ];
    for (const [horizon, key] of horizons) {
      try {
        const fc = await ctx.kernel.request<{
          evidence?: EvidenceItem & {
            data?: {
              probability?: number;
              drivers?: Array<Record<string, unknown>>;
              modality_contrib?: Record<string, unknown>;
            };
          };
        }>('tools.invoke', {
          tool: 'forecast',
          params: { as_of: asOf, horizon, include_drivers: true },
          idempotency_key: `${runId}_forecast_${horizon}`,
        });
        const prob = fc?.evidence?.data?.probability;
        if (typeof prob === 'number') horizonProbs[key] = Number(prob.toFixed(4));
        if (horizon === 10) {
          const d = fc?.evidence?.data?.drivers;
          if (Array.isArray(d)) drivers = d;
          const m = fc?.evidence?.data?.modality_contrib;
          if (m && typeof m === 'object') modalityContrib = m;
        }
      } catch {
        /* 单档失败不影响其它档 */
      }
    }
  } catch {
    limitations.push('共同风险信号未能计算，5/10/20 日期限概率缺失。');
  }

  ctx.emit(onEvent, runId, 'MI', 'stage_end', '共同风险基础信号与时点过滤就绪', undefined, {
    cfsi: cfsiValue,
    horizon_probs: horizonProbs,
  });
  ctx.emitSnapshot(state, 'MI', {
    summary: `CFSI ${cfsiValue ?? '缺失'}，覆盖 ${coverage ? `${coverage.dimsCovered}/${coverage.dimsTotal}` : '未评估'}`,
    coverage: coverage
      ? {
          tier: coverage.tier,
          dims_covered: coverage.dimsCovered,
          dims_total: coverage.dimsTotal,
          label: coverage.label,
        }
      : undefined,
  });

  return {
    ...state,
    limitations,
    evidencePool,
    cfsiValue,
    cfsiPercentile,
    cfsiLevel,
    coverage,
    horizonProbs,
    drivers,
    modalityContrib,
  };
}

export async function runStageMemory(
  ctx: StageContext & { kernel: SidecarSupervisor },
  state: PaperRunState,
): Promise<PaperRunState> {
  const { runId, asOf, onEvent, flags } = state;
  ctx.assertNotAborted(state);
  const limitations = [...state.limitations];
  let memoryHits = 0;

  ctx.emit(onEvent, runId, 'MEMORY', 'stage_start', '检索时点前历史危机案例与反思记忆');
  if (flags.enable_mi_memory || flags.enable_llr_reflection) {
    try {
      const memRes = await ctx.kernel.request<{ hits?: Array<Record<string, unknown>> }>('memory.search', {
        query: `跨境金融压力 ${asOf.slice(0, 10)}`,
        as_of: asOf,
        top_k: 4,
      });
      memoryHits = Array.isArray(memRes?.hits) ? memRes.hits.length : 0;
    } catch {
      limitations.push('记忆检索降级：当前工作区尚未索引历史案例向量。');
    }
  }
  ctx.emit(onEvent, runId, 'MEMORY', 'stage_end', `召回 ${memoryHits} 条时点前历史案例记忆`);
  ctx.emitSnapshot(state, 'MEMORY', { summary: `召回 ${memoryHits} 条时点前历史案例记忆` });
  return { ...state, limitations, memoryHits };
}
