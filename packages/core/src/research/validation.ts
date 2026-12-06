import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  CampaignMeta,
  DecisionCard,
  EvalPredictionResult,
  MeanIntervalResult,
  WilsonIntervalResult,
} from '@cbr-maw/contracts';
import { evaluateCards } from '../evaluation/gates.js';
import type { CoreRuntime } from '../runtime/context.js';

export interface CrisisHorizon {
  h: number;
  dayOffset: number;
  level: string | null;
  reachedHigh: boolean | null;
}

export interface CrisisCaseResult {
  campaign_id: string;
  title: string;
  as_of: string;
  baseline: { level: string; cfsi: number } | null;
  first_warning_day: string | null;
  lead_time_days: number | null;
  hit: boolean | null;
  max_probability: number | null;
  horizons: CrisisHorizon[];
  unavailable_reason?: string;
}

let crisisCache: { key: string; at: number; data: CrisisCaseResult[] } | null = null;

function zipRows(columns: string[] = [], rows: unknown[][] = []) {
  return rows.map((row) => {
    const obj: Record<string, unknown> = {};
    columns.forEach((col, i) => {
      obj[col] = row[i];
    });
    return obj;
  });
}

export async function computeWilsonInterval(
  runtime: CoreRuntime,
  k: number,
  n: number,
  z = 1.96,
): Promise<WilsonIntervalResult> {
  return await runtime.kernel.evalWilsonCi({ k, n, z });
}

export async function computeMeanInterval(
  runtime: CoreRuntime,
  values: number[],
  z = 1.96,
): Promise<MeanIntervalResult> {
  return await runtime.kernel.evalMeanCi({ values, z });
}

export async function getBacktestSummary(
  runtime: CoreRuntime,
  asOf?: string,
): Promise<Record<string, unknown>> {
  const targetAsOf = asOf ?? new Date().toISOString();
  const prediction = await runtime.kernel.evalPrediction({
    as_of: targetAsOf,
    horizons: [5, 10, 20],
  });
  return { as_of: targetAsOf, prediction };
}

export async function getCrisisSeries(
  runtime: CoreRuntime,
  id: string,
  start?: string,
  end?: string,
): Promise<Record<string, unknown>> {
  const manifestPath = path.join(runtime.repoRoot, 'data/campaigns/manifest.json');
  if (fs.existsSync(manifestPath)) {
    const campaigns = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as CampaignMeta[];
    const camp = campaigns.find((x) => x.id === id);
    if (camp) {
      const winStart = start ?? camp.window_start;
      const winEnd =
        end ??
        (() => {
          const d = new Date(camp.as_of);
          d.setDate(d.getDate() + 28);
          return d.toISOString().slice(0, 10);
        })();
      const raw = (await runtime.kernel.raw.request('db.query', {
        view: 'cfsi_history',
        as_of: `${winEnd}T23:59:59+08:00`,
        filters: { start: winStart, end: winEnd },
        limit: 400,
      })) as { columns?: string[]; rows?: unknown[][] };
      return {
        campaign_id: camp.id,
        title: camp.title,
        as_of: camp.as_of,
        window_start: winStart,
        window_end: winEnd,
        rows: zipRows(raw?.columns, raw?.rows),
      };
    }
  }
  return await runtime.kernel.dbQuery({
    view: 'cfsi_history',
    filters: { ...(id ? { series_id: id } : {}), ...(start ? { start } : {}), ...(end ? { end } : {}) },
    limit: 1000,
  });
}

export async function getResearchValidation(runtime: CoreRuntime, requestedAsOf?: string) {
  const asOf = requestedAsOf || new Date().toISOString();
  const traceDir = path.join(runtime.dataHome, 'traces');
  const cards: DecisionCard[] = [];
  if (fs.existsSync(traceDir)) {
    const files = fs
      .readdirSync(traceDir)
      .filter((f) => f.startsWith('run_') && f.endsWith('.json') && !f.endsWith('.snapshots.json'))
      .sort()
      .reverse()
      .slice(0, 200);
    for (const f of files) {
      try {
        cards.push(JSON.parse(fs.readFileSync(path.join(traceDir, f), 'utf8')) as DecisionCard);
      } catch {
        /* 单张 trace 损坏不阻断聚合。 */
      }
    }
  }

  const manifestPath = path.join(runtime.repoRoot, 'data/campaigns/manifest.json');
  const campaigns: CampaignMeta[] = fs.existsSync(manifestPath)
    ? (JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as CampaignMeta[])
    : [];
  const campaignDays = campaigns.map((x) => (x.date || x.as_of).slice(0, 10)).sort();

  const cfg = runtime.slotRouter.getConfig();
  const configuration = {
    sample_start: campaigns.length ? campaigns.map((x) => x.window_start).sort()[0] : null,
    sample_end: campaignDays.length ? campaignDays[campaignDays.length - 1] : null,
    eval_dates: campaignDays,
    eval_date_count: campaignDays.length,
    horizons: [5, 10, 20],
    label_rule: 'CFSI ≥ τ（训练期 q90），未来 N 个交易日内曾达到即记为正样本',
    threshold_rule: 'τ 由 cfsi.compute 训练期经验分位冻结，按评估日 walk-forward 重估分位桶',
    model_version: 'cfsi-deterministic-v1',
    llm_version: `${cfg.provider}/${cfg.model}`,
    cost_weights: {
      action_loss: 'loss.weighted_action_loss',
      conflict_penalty: 'μ · loss.unresolved_conflict_penalty',
      coordination_cost: 'loss.coordination_cost',
    },
  };

  let warning: Record<string, unknown> = {
    status: 'not_connected',
    reason: '内核 eval.* 不可用（需重建 kernel sidecar）',
    metrics: [],
    limitations: [],
  };
  try {
    const ev = await runtime.kernel.raw.request<EvalPredictionResult>(
      'eval.prediction',
      { as_of: asOf, horizons: [5, 10, 20], max_eval_days: 120 },
      120_000,
    );
    const metrics: Array<Record<string, unknown>> = [];
    const labels: Record<string, string> = {
      pr_auc: 'PR-AUC',
      top10_recall: '前 10% 召回',
      brier: 'Brier',
      ece: 'ECE',
      lead_time_days: '事件级提前期（日）',
    };
    for (const [h, block] of Object.entries(ev.horizons ?? {})) {
      for (const [key, label] of Object.entries(labels)) {
        const value = (block as Record<string, unknown>)[key];
        metrics.push({
          key: `${h}.${key}`,
          label: `${h} 日 · ${label}`,
          horizon: Number(h),
          value: typeof value === 'number' ? value : null,
          ci_low: null,
          ci_high: null,
          p_value: null,
          n: block.n,
          positives: block.positives,
          unit: key === 'lead_time_days' ? 'days' : 'score',
          significant: null,
          note: block.note ?? null,
        });
      }
    }
    warning = {
      status: 'ok',
      reason: null,
      method: ev.method,
      model_version: ev.model_version,
      label_rule: ev.label_rule,
      label_threshold: ev.label_threshold,
      eval_dates_used: ev.n_used,
      n_skipped: ev.n_skipped,
      metrics,
      limitations: ev.limitations ?? [],
    };
  } catch (err) {
    warning = {
      status: 'not_connected',
      reason: `kernel eval.prediction 调用失败：${err instanceof Error ? err.message : String(err)}`,
      metrics: [],
      limitations: [],
    };
  }

  const gateReport = evaluateCards(cards);
  const gate = (id: string) => gateReport.gates.find((g) => g.id === id)?.violations ?? 0;
  const nCards = cards.length;
  const totalClaims = cards.reduce(
    (s, card) => s + card.role_cards.reduce((a, rc) => a + rc.claims.length, 0),
    0,
  );
  const rejectedDrafts = cards.reduce(
    (s, card) => s + card.role_cards.reduce((a, rc) => a + rc.draft_claims_rejected, 0),
    0,
  );
  const draftTotal = totalClaims + rejectedDrafts;
  const passedCards = cards.filter((x) => x.verification?.passed).length;
  const pitLeak = cards.reduce((s, x) => s + (x.verification?.pit_leakage_count ?? 0), 0);
  const permissionViol = cards.reduce((s, x) => s + (x.verification?.permission_violations ?? 0), 0);
  const literalViol = gate('llm_literal_numbers');
  const bindingViol = gate('claim_evidence_binding');

  const safeWilson = async (k: number, n: number): Promise<[number, number] | null> => {
    if (n <= 0) return null;
    try {
      const res = await computeWilsonInterval(runtime, k, n);
      return [res.ci_low, res.ci_high];
    } catch {
      return null;
    }
  };

  const safeMeanCi = async (xs: number[]): Promise<[number, number] | null> => {
    if (xs.length < 2) return null;
    try {
      const res = await computeMeanInterval(runtime, xs);
      return res.ci_low !== null && res.ci_high !== null ? [res.ci_low, res.ci_high] : null;
    } catch {
      return null;
    }
  };

  const rateMetric = async (key: string, label: string, k: number, n: number, note?: string) => {
    const ci = await safeWilson(k, n);
    return {
      key,
      label,
      value: n > 0 ? k / n : null,
      ci_low: ci?.[0] ?? null,
      ci_high: ci?.[1] ?? null,
      p_value: null,
      n,
      unit: 'ratio' as const,
      significant: null,
      note: n === 0 ? '暂无决策卡样本' : (note ?? null),
    };
  };

  const bindingCi = await safeWilson(totalClaims - bindingViol, totalClaims);
  const credibility = {
    note: `基于最近 ${nCards} 张已落盘决策卡聚合；区间由 kernel eval.wilson_ci 计算。`,
    metrics: [
      {
        key: 'numeric_unbound',
        label: 'LLM 自产数值（未绑工具证据）',
        value: literalViol,
        ci_low: null,
        ci_high: null,
        p_value: null,
        n: totalClaims,
        unit: 'count' as const,
        significant: null,
        note: '硬门槛要求 = 0',
      },
      {
        key: 'evidence_binding',
        label: 'claim 证据绑定率',
        value: totalClaims > 0 ? 1 - bindingViol / totalClaims : null,
        ci_low: bindingCi?.[0] ?? null,
        ci_high: bindingCi?.[1] ?? null,
        p_value: null,
        n: totalClaims,
        unit: 'ratio' as const,
        significant: null,
        note: '硬门槛要求 = 100%',
      },
      await rateMetric('draft_rejection', '草稿拒绝率', rejectedDrafts, draftTotal),
      {
        key: 'pit_leakage',
        label: 'PIT 未来泄漏数',
        value: pitLeak,
        ci_low: null,
        ci_high: null,
        p_value: null,
        n: nCards,
        unit: 'count' as const,
        significant: null,
        note: '硬门槛要求 = 0',
      },
      {
        key: 'permission_violations',
        label: '越权访问数',
        value: permissionViol,
        ci_low: null,
        ci_high: null,
        p_value: null,
        n: nCards,
        unit: 'count' as const,
        significant: null,
        note: '硬门槛要求 = 0',
      },
      await rateMetric('structured_failure', '结构化失败率', nCards - passedCards, nCards),
    ],
  };

  const meanLoss = (pick: (card: DecisionCard) => number | undefined) =>
    cards.map((x) => pick(x)).filter((v): v is number => typeof v === 'number');
  const wLoss = meanLoss((x) => x.loss?.weighted_action_loss);
  const cCost = meanLoss((x) => x.loss?.coordination_cost);
  const detectedConflicts = cards.reduce((s, x) => s + (x.conflicts?.length ?? 0), 0);
  const unresolved = cards.reduce((s, x) => s + (x.verification?.unresolved_conflicts ?? 0), 0);
  const hitlCards = cards.filter((x) => x.hitl_required).length;

  const meanMetric = async (key: string, label: string, xs: number[], note?: string) => {
    const ci = await safeMeanCi(xs);
    return {
      key,
      label,
      value: xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null,
      ci_low: ci?.[0] ?? null,
      ci_high: ci?.[1] ?? null,
      p_value: null,
      n: xs.length,
      unit: 'score' as const,
      significant: null,
      note: xs.length < 2 ? '样本量 < 2，无法估计区间' : (note ?? null),
    };
  };

  const decisionValue = {
    note: `基于最近 ${nCards} 张决策卡；均值区间由 kernel eval.mean_ci 计算。`,
    metrics: [
      await rateMetric('task_completion', '任务完成率（核验通过）', passedCards, nCards),
      await meanMetric('weighted_action_loss', '加权行动损失 L_action', wLoss),
      await meanMetric('coordination_cost', '协同成本 μ·C', cCost),
      await rateMetric(
        'conflict_resolution',
        '冲突解决率',
        Math.max(0, detectedConflicts - unresolved),
        detectedConflicts,
        '检出为 0 时不可计算',
      ),
      await rateMetric('hitl_trigger', '人工复核触发率', hitlCards, nCards),
    ],
  };

  const shiftDay = (iso: string, days: number): string => {
    const d = new Date(iso);
    d.setDate(d.getDate() + days);
    return d.toISOString().slice(0, 10);
  };
  const rank: Record<string, number> = { low: 0, medium: 1, high: 2, critical: 3 };
  const cacheKey = campaignDays.join('|');
  const cachedCrisis =
    crisisCache && crisisCache.key === cacheKey && Date.now() - crisisCache.at < 10 * 60_000
      ? crisisCache.data
      : null;

  const crises =
    cachedCrisis ??
    (await Promise.all(
      campaigns.map(async (camp): Promise<CrisisCaseResult> => {
        const dayStr = (camp.date || camp.as_of).slice(0, 10);
        let baseline: { level: string; cfsi: number } | null = null;
        try {
          const res = await runtime.kernel.raw.request<{ level?: string; cfsi?: number }>(
            'cfsi.compute',
            { as_of: camp.as_of },
            30_000,
          );
          if (res?.level) baseline = { level: res.level, cfsi: Number(res.cfsi ?? 0) };
        } catch {
          baseline = null;
        }
        if (!baseline) {
          return {
            campaign_id: camp.id,
            title: camp.title,
            as_of: dayStr,
            baseline: null,
            first_warning_day: null,
            lead_time_days: null,
            hit: null,
            max_probability: null,
            horizons: [],
            unavailable_reason: '该时点 CFSI 不可计算（数据不足），不展示替代值',
          };
        }
        const horizons: CrisisHorizon[] = [];
        for (const [h, offset] of [
          [5, 7],
          [10, 14],
          [20, 28],
        ] as const) {
          try {
            const res = await runtime.kernel.raw.request<{ level?: string }>(
              'cfsi.compute',
              { as_of: shiftDay(camp.as_of, offset) },
              30_000,
            );
            const level = res?.level ?? null;
            horizons.push({
              h,
              dayOffset: offset,
              level,
              reachedHigh: level ? rank[level] >= 2 : null,
            });
          } catch {
            horizons.push({ h, dayOffset: offset, level: null, reachedHigh: null });
          }
        }
        const firstHigh = horizons.find((x) => x.reachedHigh === true);
        return {
          campaign_id: camp.id,
          title: camp.title,
          as_of: dayStr,
          baseline,
          first_warning_day: firstHigh ? shiftDay(camp.as_of, firstHigh.dayOffset) : null,
          lead_time_days: firstHigh ? firstHigh.dayOffset : null,
          hit: rank[baseline.level] >= 2 && horizons.some((x) => x.reachedHigh === true),
          max_probability: null,
          horizons,
        };
      }),
    ));
  if (!cachedCrisis) {
    crisisCache = { key: cacheKey, at: Date.now(), data: crises };
  }

  const scored = crises.filter((x) => x.baseline);
  const predictedHigh = scored.filter((x) => rank[x.baseline?.level ?? ''] >= 2).length;
  const hits = scored.filter((x) => x.hit).length;
  const hitCi = await safeWilson(hits, predictedHigh);

  const reports = [...runtime.experimentStore.values()];
  const latestReport = reports.length ? reports[reports.length - 1] : null;
  const baselines = latestReport
    ? latestReport.results.map((r) => ({
        group: latestReport.preset,
        arm: r.arm,
        metric: 'L_action',
        value: r.l_action,
        ci_low: r.ci_95?.[0] ?? null,
        ci_high: r.ci_95?.[1] ?? null,
        p_value: r.p_value,
        n: r.samples,
        note: r.runs_failed > 0 ? `${r.runs_failed} 轮失败` : null,
      }))
    : [];

  const snapshot = {
    snapshot_id: `snap_${asOf.slice(0, 10).replace(/-/g, '')}`,
    as_of: asOf,
    derived_from: 'cfsi_history+decision_cards',
  };

  const snapshotHash = createHash('sha256')
    .update(
      JSON.stringify({
        cards: cards.map((x) => x.run_id).sort(),
        configuration,
        warning_status: warning.status,
      }),
    )
    .digest('hex')
    .slice(0, 16);

  const limitations = [
    '预警表现层为 cfsi-deterministic-v1 的确定性分位信号，不是训练出的多模态模型概率。',
    `可信性与决策价值基于最近 ${nCards} 张决策卡${nCards < 30 ? '（样本量偏小，区间较宽）' : ''}，不是论文全量评测。`,
    '纯数值 vs 多模态、单体 vs 独立 vs 协同的差值区间需在论文实验中运行对应实验臂后给出。',
    '预训练数据泄漏不可完全排除；所有数值仅在同一冻结配置下可复现。',
    '预警表现的评估日集合为截至 as_of 的最近 120 个交易日（确定性自动选择），返回体已列出实际使用日期。',
    ...(Array.isArray(warning.limitations) ? (warning.limitations as string[]) : []),
  ];

  return {
    generated_at: new Date().toISOString(),
    snapshot,
    snapshot_hash: snapshotHash,
    configuration,
    warning_performance: warning,
    credibility,
    decision_value: decisionValue,
    crises,
    crisis_summary: {
      total: crises.length,
      available: scored.length,
      predicted_high: predictedHigh,
      hits,
      hit_rate: predictedHigh > 0 ? hits / predictedHigh : null,
      hit_rate_ci: hitCi,
      note:
        '5 个样本，不足以做显著性检验；命中率只描述这批历史情景，不外推为准确率。' +
        '最大概率需接通逐日 signal.compute，当前显示「未接入」。',
    },
    baselines,
    limitations,
  };
}
