import { describe, expect, it } from 'vitest';
import { PermissionGate } from './agents/gate/permission-gate.js';
import { JevJudgeClient } from './llm/jev.js';
import { FileSecretStore } from './secrets/secret-store.js';
import { runAblationExperiment, exportExperimentReport } from './experiments/runner.js';

describe('core domain', () => {
  it('enforces default_deny in PermissionGate', () => {
    const gate = new PermissionGate({
      institution: {
        tool_permissions: ['risk_measure', 'funding_cost'],
        info_permissions: [],
        horizon_days: 20,
        display_name: '机构智能体',
        thresholds: {},
        decision_loss_weights: {},
      },
    });
    expect(gate.canInvokeTool('institution', 'funding_cost').allowed).toBe(true);
    expect(gate.canInvokeTool('institution', 'systemic_risk').allowed).toBe(false);
  });

  it('falls back honestly to RuleGate when JEV key is missing', async () => {
    const jev = new JevJudgeClient(new FileSecretStore('/tmp/cbr-test-empty'));
    const res = await jev.verifyClaim('市场压力抬升', 'ev_1: CFSI=1.2');
    expect(res.judge_available).toBe(false);
    expect(res.confidence).toBeNull();
  });

  it('runs ablation experiment and exports LaTeX/Markdown', () => {
    const rep = runAblationExperiment({
      preset: 'P3',
      arms: ['single', 'independent', 'collaborative'],
      weak_evidence: false,
      enable_mi_memory: true,
      lock_models: true,
      dates: ['2024-08-05'],
    });
    expect(rep.results).toHaveLength(3);
    expect(exportExperimentReport(rep, 'latex')).toContain('\\begin{tabular}');
    expect(exportExperimentReport(rep, 'md')).toContain('L_action');
  });
});
