import { describe, expect, it } from 'vitest';
import {
  assessCoverage,
  deriveConfidence,
  factorsFromCard,
  type ConfidenceFactors,
} from './research/coverage.js';

describe('coverage tiering', () => {
  it('grants official tier at 5/6 or 6/6 dimensions', () => {
    const a = assessCoverage({
      availableDims: ['equity', 'bond', 'crossborder', 'credit', 'fx'],
      missingDims: ['global'],
    });
    expect(a.tier).toBe('official');
    expect(a.alertEligible).toBe(true);
    expect(a.ledgerEligible).toBe(true);
    expect(a.gaps).toHaveLength(1);
  });

  it('downgrades to reference at 3-4 dimensions and blocks alerts/ledger', () => {
    const a = assessCoverage({
      availableDims: ['equity', 'bond', 'crossborder'],
      missingDims: ['credit', 'fx', 'global'],
    });
    expect(a.tier).toBe('reference');
    // 参考级不得产生告警、不得进入命中台账，否则台账口径会被混口径污染。
    expect(a.alertEligible).toBe(false);
    expect(a.ledgerEligible).toBe(false);
    expect(a.gaps.map((g) => g.dimension)).toEqual(['credit', 'fx', 'global']);
  });

  it('refuses below 3 dimensions', () => {
    const a = assessCoverage({ availableDims: ['equity', 'bond'], missingDims: ['crossborder', 'credit', 'fx', 'global'] });
    expect(a.tier).toBe('insufficient');
    expect(a.alertEligible).toBe(false);
  });
});

describe('structured confidence', () => {
  const strong: ConfidenceFactors = {
    evidenceCoverage: 1,
    semanticPass: 1,
    conflictClear: 1,
    subjectAgreement: 1,
    dataCoverage: 1,
    judgeAvailable: 1,
  };

  it('reaches ~1.0 when every factor is saturated', () => {
    expect(deriveConfidence(strong).confidence).toBeCloseTo(1, 2);
  });

  it('varies with evidence instead of being a constant', () => {
    const weak = deriveConfidence({ ...strong, evidenceCoverage: 0.2, dataCoverage: 0.5 });
    const mid = deriveConfidence({ ...strong, evidenceCoverage: 0.6, dataCoverage: 0.83 });
    expect(weak.confidence).toBeLessThan(mid.confidence);
    expect(mid.confidence).toBeLessThan(deriveConfidence(strong).confidence);
  });

  it('applies the FR-05 cap when there is no quantitative evidence', () => {
    const noEvidence = deriveConfidence({ ...strong, evidenceCoverage: 0 });
    expect(noEvidence.confidence).toBeLessThanOrEqual(0.45);
  });

  it('names the factors dragging confidence down', () => {
    const out = deriveConfidence({ ...strong, judgeAvailable: 0, conflictClear: 0.2 });
    expect(out.limiting.join()).toContain('语义裁判');
    expect(out.limiting.join()).toContain('冲突');
  });

  it('derives factors from a decision card without extra data sources', () => {
    const factors = factorsFromCard({
      evidence: Array.from({ length: 6 }, () => ({ kind: 'tool' as const, value: 1 })),
      semantic_checks: [
        { verdict: 'confirmed', judge_available: true },
        { verdict: 'uncertain', judge_available: true },
      ],
      conflicts: [{ resolved: true }, { resolved: false }],
      role_cards: [
        { recommended_action: 'Watch' },
        { recommended_action: 'Watch' },
        { recommended_action: 'Hold' },
      ],
      coverage: { ratio: 0.83 },
    });
    expect(factors.evidenceCoverage).toBeCloseTo(0.5, 2);
    expect(factors.semanticPass).toBeCloseTo(0.75, 2);
    expect(factors.conflictClear).toBeCloseTo(0.5, 2);
    expect(factors.dataCoverage).toBeCloseTo(0.83, 2);
    expect(factors.judgeAvailable).toBe(1);
  });
});
