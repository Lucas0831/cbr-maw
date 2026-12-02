import { describe, expect, it } from 'vitest';
import type { DecisionCard } from '@cbr-maw/contracts';
import { computeDelta, notificationSummary } from './monitor/delta.js';

function card(over: Partial<DecisionCard> = {}): DecisionCard {
  return {
    run_id: 'run_a',
    as_of: '2024-08-05T18:00:00+08:00',
    mode: 'collaborative',
    risk_level: 'medium',
    confidence: 0.62,
    quantitative_verified: true,
    lead_time_days: 5,
    headline: '测试',
    cfsi_value: 83.7,
    cfsi_percentile: 0.837,
    horizon_probs: { h5: 0.41, h10: 0.47, h20: 0.55 },
    transmission_chain: [],
    role_cards: [
      {
        role: 'regulator',
        display_name: '监管',
        horizon_days: 10,
        risk_level: 'medium',
        recommended_action: 'Watch',
        action_label_zh: '观察',
        action_rationale: '',
        headline: '',
        claims: [],
        draft_claims_total: 0,
        draft_claims_rejected: 0,
        tool_calls_count: 0,
        tokens_used: 0,
        latency_ms: 0,
        degraded: false,
      },
    ],
    evidence: [{ evidence_id: 'ev_t1', kind: 'tool', tool: 'risk_measure', as_of: '2024-08-05', value: 0.01 }],
    conflicts: [],
    semantic_checks: [],
    verification: {
      passed: true,
      citation_ok: true,
      pit_leakage_count: 0,
      numeric_consistency_ok: true,
      permission_violations: 0,
      unresolved_conflicts: 0,
      budget_truncated: false,
    },
    loss: {
      per_subject_action_loss: {},
      weighted_action_loss: 0.3,
      unresolved_conflict_penalty: 0,
      jev_refuted_ratio: 0,
      coordination_cost: 0.1,
      cost_adjusted_objective: 0.4,
      legacy_signal_loss: 0.4,
    },
    hitl_required: false,
    hitl_reasons: [],
    hitl_status: 'none',
    limitations: [],
    total_tokens: 0,
    total_latency_ms: 0,
    created_at: '2026-12-02T00:00:00Z',
    drivers: [],
    modality_contrib: {},
    confidence_breakdown: null,
    coverage: { tier: 'official', dims_covered: 5, dims_total: 6, ratio: 0.83, alert_eligible: true, ledger_eligible: true, label: '', gaps: [] },
    ...over,
  } as DecisionCard;
}

describe('three-layer delta', () => {
  it('flags no baseline on first run', () => {
    const d = computeDelta(null, card());
    expect(d.has_baseline).toBe(false);
    expect(d.material).toBe(true);
  });

  it('detects risk level and action changes with attribution', () => {
    const prev = card({ risk_level: 'medium' });
    const curr = card({
      run_id: 'run_b',
      risk_level: 'high',
      role_cards: [{ ...card().role_cards[0], recommended_action: 'Hedge' }],
      evidence: [
        ...card().evidence,
        { evidence_id: 'ev_t2', kind: 'tool', tool: 'funding_cost', as_of: '2024-08-05', value: 0.02 },
      ],
    });
    const d = computeDelta(prev, curr);
    expect(d.conclusions.risk_level).toEqual({ from: 'medium', to: 'high' });
    expect(d.conclusions.actions).toEqual([{ role: 'regulator', from: 'Watch', to: 'Hedge' }]);
    expect(d.material).toBe(true);
    // 归因必须引用真实证据编号，不能空口说因果。
    const riskAttr = d.attributions.find((a) => a.target === '风险等级');
    expect(riskAttr?.evidence_ids.length).toBeGreaterThan(0);
    expect(d.data.new_series).toContain('tool:funding_cost');
  });

  it('stays quiet when data moved but conclusions did not', () => {
    const prev = card();
    const curr = card({
      run_id: 'run_b',
      evidence: [
        ...card().evidence,
        { evidence_id: 'ev_kb1', kind: 'kb', source: '研究整理', locator: '第 1 段', as_of: '2024-08-05' },
      ],
    });
    const d = computeDelta(prev, curr);
    expect(d.material).toBe(false);
    expect(d.quiet_reason).toContain('未出现实质变化');
    expect(d.conclusions.new_kb_citations).toBe(1);
  });

  it('treats sub-threshold probability drift as noise', () => {
    const prev = card();
    const curr = card({ run_id: 'run_b', horizon_probs: { h5: 0.42, h10: 0.48, h20: 0.56 } });
    const d = computeDelta(prev, curr);
    expect(d.material).toBe(false);
  });

  it('treats a >=5pp probability move as material', () => {
    const prev = card();
    const curr = card({ run_id: 'run_b', horizon_probs: { h5: 0.52, h10: 0.47, h20: 0.55 } });
    const d = computeDelta(prev, curr);
    expect(d.material).toBe(true);
  });

  it('counts genuinely new unresolved conflicts', () => {
    const prev = card();
    const curr = card({
      run_id: 'run_b',
      conflicts: [
        {
          conflict_id: 'c1',
          kind: 'fact',
          topic: '利差口径',
          roles_involved: ['regulator'],
          positions: {},
          resolved: false,
          resolved_by: 'unresolved',
          resolution_note: '',
        },
      ],
    });
    const d = computeDelta(prev, curr);
    expect(d.conclusions.conflicts_added).toBe(1);
    expect(d.material).toBe(true);
  });

  it('builds a delta-only notification body', () => {
    const prev = card();
    const curr = card({ run_id: 'run_b', risk_level: 'critical' });
    const { title, body } = notificationSummary(computeDelta(prev, curr), curr);
    expect(title).toContain('风险变化');
    expect(body).toContain('medium → critical');
  });
});
