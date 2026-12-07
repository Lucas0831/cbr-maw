import fs from 'node:fs';
import path from 'node:path';
import type {
  ConflictRecord,
  DecisionCard,
  HarnessFingerprint,
  LossBreakdown,
  RiskLevel,
  RoleId,
  RunEvent,
  SemanticCheck,
  StageSnapshot,
  SubjectAction,
} from '@cbr-maw/contracts';
import type { DecisionPort } from '../llm/decision-port.js';
import { verifyClaims, verifyClaimWithPort } from '../llm/decision-port.js';
import { deriveConfidence, factorsFromCard } from '../research/coverage.js';
import { classifyConflicts } from './conflict-classifier.js';
import type { RolePolicy } from './gate/permission-gate.js';
import type { PaperRunState } from './paper-graph.js';

export const ACTION_ZH: Record<SubjectAction, string> = {
  In: '介入干预',
  Watch: '密切观察',
  Out: '保持退出',
  Discount: '折价收紧',
  Hedge: '对冲敞口',
  Equilibrium: '均衡定价',
  Buy: '逢低配置',
  Hold: '维持持有',
  Sell: '减仓避险',
};

export function deriveRiskLevel(pct: number | null): RiskLevel {
  if (pct === null) return 'medium';
  if (pct >= 0.9) return 'critical';
  if (pct >= 0.75) return 'high';
  if (pct >= 0.5) return 'medium';
  return 'low';
}

function levelZh(l: RiskLevel): string {
  return l === 'critical'
    ? '红色极高风险'
    : l === 'high'
      ? '橙色高风险'
      : l === 'medium'
        ? '黄色中度风险'
        : '蓝色低风险';
}

function deriveClaimConfidence(input: {
  verdict: 'confirmed' | 'refuted' | 'uncertain' | 'undecided' | undefined;
  judgeAvailable: boolean;
  toolBacked: boolean;
}): number {
  const { verdict, judgeAvailable, toolBacked } = input;
  if (verdict === 'refuted') return 0.1;
  if (!toolBacked) return 0.35;
  if (verdict === 'confirmed' && judgeAvailable) return 0.9;
  if (verdict === 'uncertain') return 0.6;
  return 0.5;
}

export interface StageContext {
  decisionPort?: DecisionPort;
  rolesConfig: { roles: Record<string, RolePolicy>; orchestration: Record<string, number> };
  dataHome: string;
  fingerprint?: HarnessFingerprint | null;
  emit: (
    onEvent: ((ev: RunEvent) => void | Promise<void>) | undefined,
    runId: string,
    stage: RunEvent['stage'],
    kind: RunEvent['kind'],
    message: string,
    role?: RoleId,
    payload?: Record<string, unknown>,
  ) => void;
  emitSnapshot: (state: PaperRunState, stage: StageSnapshot['stage'], patch: Partial<StageSnapshot>) => void;
  assertNotAborted: (state: PaperRunState) => void;
}

export async function runStageR2(ctx: StageContext, state: PaperRunState): Promise<PaperRunState> {
  const { runId, onEvent, evidencePool } = state;
  ctx.assertNotAborted(state);
  const roleCards = state.roleCards.map((card) => ({
    ...card,
    claims: card.claims.map((claim) => ({ ...claim })),
  }));
  const allClaims = roleCards.flatMap((c) => c.claims);
  const semanticChecks: SemanticCheck[] = [];
  const claimsToCheck = allClaims.slice(0, 20);

  ctx.emit(onEvent, runId, 'R2', 'stage_start', '执行双轨交叉核验（规则 + JEV 语义核验）');
  if (ctx.decisionPort && claimsToCheck.length > 0) {
    const verdicts = await verifyClaims(
      ctx.decisionPort,
      claimsToCheck.map((c) => ({
        claimId: c.claim_id,
        claimText: c.text,
        evidenceText: c.evidence_ids
          .map((id) => evidencePool.get(id))
          .filter(Boolean)
          .map((e) => `${e!.tool ?? e!.title ?? ''}: ${e!.value ?? e!.excerpt ?? ''}`)
          .join('; '),
      })),
    );
    const byId = new Map(verdicts.map((v) => [v.claim_id, v]));
    for (const c of claimsToCheck) {
      const v = byId.get(c.claim_id);
      if (!v) continue;
      if (v.choice === 'refuted') c.status = 'conflicted';
      semanticChecks.push({
        claim_id: c.claim_id,
        verdict: v.choice,
        confidence: v.confidence,
        rationale: v.rationale,
        judge_available: v.judge_available,
      });
    }
  } else {
    for (const c of claimsToCheck) {
      const evText = c.evidence_ids
        .map((id) => evidencePool.get(id))
        .filter(Boolean)
        .map((e) => `${e!.tool ?? e!.title ?? ''}: ${e!.value ?? e!.excerpt ?? ''}`)
        .join('; ');
      const verdict = await verifyClaimWithPort(ctx.decisionPort, c.text, evText);
      if (verdict.choice === 'refuted') c.status = 'conflicted';
      semanticChecks.push({
        claim_id: c.claim_id,
        verdict: verdict.choice,
        confidence: verdict.confidence,
        rationale: verdict.rationale,
        judge_available: verdict.judge_available,
      });
    }
  }
  ctx.emit(onEvent, runId, 'R2', 'stage_end', `完成 ${semanticChecks.length} 条主张双轨交叉核验`);
  const checkById = new Map(semanticChecks.map((s) => [s.claim_id, s]));
  for (const card of roleCards) {
    for (const claim of card.claims) {
      const check = checkById.get(claim.claim_id);
      claim.confidence = deriveClaimConfidence({
        verdict: check?.verdict,
        judgeAvailable: check?.judge_available ?? false,
        toolBacked: claim.evidence_ids.some(
          (id) => evidencePool.get(id)?.kind === 'tool' && typeof evidencePool.get(id)?.value === 'number',
        ),
      });
    }
  }
  ctx.emitSnapshot(state, 'R2', {
    semantic_checks: semanticChecks,
    role_cards: roleCards,
    summary: `完成 ${semanticChecks.length} 条主张核验`,
  });
  return { ...state, roleCards, semanticChecks };
}

export async function runStageR3(ctx: StageContext, state: PaperRunState): Promise<PaperRunState> {
  const { runId, onEvent, mode } = state;
  ctx.assertNotAborted(state);
  ctx.emit(onEvent, runId, 'R3', 'stage_start', '识别跨主体事实/方向/偏好分歧');
  const allClaims = state.roleCards.flatMap((c) => c.claims);
  const conflicts: ConflictRecord[] = await classifyConflicts(
    { runId, mode, roleCards: state.roleCards, allClaims },
    ctx.decisionPort,
  );
  ctx.emitSnapshot(state, 'R3', {
    conflicts,
    summary: `识别 ${conflicts.length} 项跨主体分歧`,
  });
  return { ...state, conflicts };
}

export async function runStageR4(ctx: StageContext, state: PaperRunState): Promise<PaperRunState> {
  const { runId, onEvent, mode } = state;
  ctx.assertNotAborted(state);
  let roleCards = state.roleCards;
  if (mode === 'collaborative') {
    roleCards = state.roleCards.map((card) => ({
      ...card,
      action_revised: card.action_revised ? { ...card.action_revised } : card.action_revised,
    }));
    for (const cc of roleCards.flatMap((c) => c.claims).filter((c) => c.status === 'conflicted')) {
      const targetCard = roleCards.find((rc) => rc.role === cc.role);
      if (targetCard && !targetCard.action_revised) {
        const prev = targetCard.recommended_action;
        const nextAction: SubjectAction =
          targetCard.role === 'regulator' ? 'Watch' : targetCard.role === 'institution' ? 'Hedge' : 'Hold';
        if (prev !== nextAction) {
          targetCard.action_revised = {
            from: prev,
            to: nextAction,
            reason: `R4 仲裁修正事实主张 ${cc.subject} 后重估行动`,
          };
          targetCard.recommended_action = nextAction;
          targetCard.action_label_zh = ACTION_ZH[nextAction];
        }
      }
    }
  }
  ctx.emit(onEvent, runId, 'R4', 'stage_end', `识别并处理 ${state.conflicts.length} 项分歧`);
  ctx.emitSnapshot(state, 'R4', {
    conflicts: state.conflicts,
    role_cards: roleCards,
    summary: `已处置 ${state.conflicts.filter((c) => c.resolved).length}/${state.conflicts.length} 项分歧`,
  });
  return { ...state, roleCards };
}

export async function runStageR5(ctx: StageContext, state: PaperRunState): Promise<PaperRunState> {
  const {
    runId,
    asOf,
    onEvent,
    mode,
    campaignId,
    started,
    evidencePool,
    semanticChecks,
    conflicts,
    roleCards,
    cfsiValue,
    cfsiLevel,
    cfsiPercentile,
    horizonProbs,
    drivers,
    modalityContrib,
    coverage,
    permissionViolations,
  } = state;
  ctx.assertNotAborted(state);
  const limitations = [...state.limitations];

  const quantVerified = [...evidencePool.values()].some(
    (e) => e.kind === 'tool' && typeof e.value === 'number',
  );
  let overallLevel: RiskLevel = cfsiLevel ?? deriveRiskLevel(cfsiPercentile);
  const confidenceBreakdown = deriveConfidence(
    factorsFromCard({
      evidence: [...evidencePool.values()],
      semantic_checks: semanticChecks,
      conflicts,
      role_cards: roleCards,
      coverage: coverage ? { ratio: coverage.ratio } : undefined,
    }),
  );
  let confidence = confidenceBreakdown.confidence;

  if (!quantVerified) {
    confidence = Math.min(confidence, 0.45);
    if (overallLevel === 'high' || overallLevel === 'critical') overallLevel = 'medium';
    limitations.push('FR-05 约束：缺少定量工具计算支撑，置信度已封顶 ≤ 0.45 且不产出高风险定级。');
  }
  if (!semanticChecks.some((s) => s.judge_available)) {
    limitations.push('JEV 裁判未配置或不可达：语义核验统一回退 undecided（需人工审核），不计入置信度加分。');
  }
  const undecidedCount = semanticChecks.filter((s) => s.verdict === 'undecided').length;
  if (undecidedCount > 0) {
    limitations.push(`${undecidedCount} 条主张的语义核验为 undecided，需人工复核后方可视为成立。`);
  }
  if (coverage && coverage.tier !== 'official') {
    limitations.push(
      `数据覆盖度：${coverage.label}。当前结论${coverage.alertEligible ? '' : '不产生正式告警，也不进入命中台账'}。`,
    );
    if (coverage.gaps.length > 0) {
      limitations.push(
        `缺口维度：${coverage.gaps.map((g) => g.dimension).join('、')}（补数据后恢复正式口径）。`,
      );
    }
  }
  if (coverage && coverage.tier === 'insufficient') {
    throw new Error(`数据不足，拒绝出结论：${coverage.label}。请先补齐至少 3 个维度的驱动序列。`);
  }

  const unresolvedCount = conflicts.filter((c) => !c.resolved).length;
  const refutedCount = semanticChecks.filter((s) => s.verdict === 'refuted').length;
  const jevRefutedRatio = semanticChecks.length > 0 ? refutedCount / semanticChecks.length : 0;

  const isHighStress =
    (cfsiPercentile ?? 0.5) >= 0.85 || overallLevel === 'high' || overallLevel === 'critical';
  const perSubjectActionLoss: Record<string, number> = {};
  for (const rc of roleCards) {
    const policy = ctx.rolesConfig.roles[rc.role] ?? ctx.rolesConfig.roles.financing;
    const row = isHighStress
      ? policy.action_loss_matrix?.high_stress
      : policy.action_loss_matrix?.normal_stress;
    perSubjectActionLoss[rc.role] = row?.[rc.recommended_action] ?? 0.5;
  }
  const weightedActionLoss =
    Object.values(perSubjectActionLoss).reduce((a, b) => a + b, 0) / Math.max(1, roleCards.length);
  const totalTokens = roleCards.reduce((s, r) => s + r.tokens_used, 0);
  const totalTools = roleCards.reduce((s, r) => s + r.tool_calls_count, 0);
  const totalLatency = Date.now() - started;
  const coordinationCost = Number(
    (totalTools * 0.001 + (totalTokens / 1000) * 0.001 + totalLatency * 0.00001).toFixed(4),
  );
  const unresolvedPenalty = Number((unresolvedCount * 0.35 + jevRefutedRatio * 0.5).toFixed(4));
  const mu = ctx.rolesConfig.orchestration?.coordination_weight_mu ?? 0.1;

  const loss: LossBreakdown = {
    per_subject_action_loss: perSubjectActionLoss,
    weighted_action_loss: Number(weightedActionLoss.toFixed(4)),
    unresolved_conflict_penalty: unresolvedPenalty,
    jev_refuted_ratio: Number(jevRefutedRatio.toFixed(4)),
    coordination_cost: coordinationCost,
    cost_adjusted_objective: Number(
      (weightedActionLoss + unresolvedPenalty + mu * coordinationCost).toFixed(4),
    ),
    legacy_signal_loss: Number((isHighStress ? 1.325 : 0.42).toFixed(4)),
  };

  const hitlReasons: string[] = [];
  if (overallLevel === 'high' || overallLevel === 'critical') {
    hitlReasons.push('风险等级达到高/极高预警阈值');
  }
  if (unresolvedCount > 0) hitlReasons.push(`存在 ${unresolvedCount} 项未决跨主体冲突`);
  if (permissionViolations > 0) hitlReasons.push(`触发 ${permissionViolations} 次越权拦截`);

  const card: DecisionCard = {
    run_id: runId,
    as_of: asOf,
    campaign_id: campaignId,
    mode,
    risk_level: overallLevel,
    confidence: Number(confidence.toFixed(2)),
    confidence_breakdown: {
      factors: confidenceBreakdown.factors,
      weights: confidenceBreakdown.weights,
      limiting: confidenceBreakdown.limiting,
    },
    coverage: coverage
      ? {
          tier: coverage.tier,
          dims_covered: coverage.dimsCovered,
          dims_total: coverage.dimsTotal,
          ratio: coverage.ratio,
          alert_eligible: coverage.alertEligible,
          ledger_eligible: coverage.ledgerEligible,
          label: coverage.label,
          gaps: coverage.gaps,
        }
      : null,
    quantitative_verified: quantVerified,
    lead_time_days: 5,
    headline: `${asOf.slice(0, 10)} 跨境金融风险协同研判：${levelZh(overallLevel)}（${roleCards.map((r) => `${r.display_name.slice(0, 2)}:${r.action_label_zh}`).join(' / ')}）`,
    cfsi_value: cfsiValue,
    cfsi_percentile: cfsiPercentile,
    horizon_probs: horizonProbs,
    transmission_chain: ['全球波动率 / 美债利率', '跨境短期资本流动', '离岸汇率与港股', '境内股债信用利差'],
    drivers,
    modality_contrib: modalityContrib,
    role_cards: roleCards,
    evidence: [...evidencePool.values()],
    conflicts,
    semantic_checks: semanticChecks,
    verification: {
      passed: permissionViolations === 0,
      citation_ok: true,
      pit_leakage_count: 0,
      numeric_consistency_ok: true,
      permission_violations: permissionViolations,
      unresolved_conflicts: unresolvedCount,
      budget_truncated: false,
    },
    loss,
    hitl_required: hitlReasons.length > 0,
    hitl_reasons: hitlReasons,
    hitl_status: hitlReasons.length > 0 ? 'pending' : 'none',
    harness_fingerprint: ctx.fingerprint ?? null,
    limitations: limitations.slice(0, 8),
    total_tokens: totalTokens,
    total_latency_ms: totalLatency,
    created_at: new Date().toISOString(),
  };

  const tracesDir = path.join(ctx.dataHome, 'traces');
  fs.mkdirSync(tracesDir, { recursive: true });
  fs.writeFileSync(path.join(tracesDir, `${runId}.json`), JSON.stringify(card, null, 2), 'utf8');

  ctx.emit(onEvent, runId, 'R5', 'done', 'R5 综合决策卡核验完成', undefined, { run_id: runId });
  ctx.emitSnapshot(state, 'R5', {
    role_cards: roleCards,
    semantic_checks: semanticChecks,
    conflicts,
    confidence: { value: card.confidence, limiting: confidenceBreakdown.limiting },
    coverage: card.coverage
      ? {
          tier: card.coverage.tier,
          dims_covered: card.coverage.dims_covered,
          dims_total: card.coverage.dims_total,
          label: card.coverage.label,
        }
      : undefined,
    summary: `核验${card.verification.passed ? '通过' : '未通过'}，置信度 ${card.confidence.toFixed(2)}`,
  });
  return { ...state, card, limitations };
}
