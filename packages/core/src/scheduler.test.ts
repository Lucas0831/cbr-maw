import { describe, expect, it } from 'vitest';
import {
  decideEscalation,
  decideIntraday,
  decideSweep,
  DEFAULT_MONITOR_CONFIG,
  EMPTY_MONITOR_STATE,
  localDayKey,
  recordFullRun,
  rollDay,
  type MonitorConfig,
  type MonitorState,
} from './monitor/scheduler.js';

const cfg: MonitorConfig = { ...DEFAULT_MONITOR_CONFIG, cooldownMinutes: 60, maxFullRunsPerDay: 3 };

function at(h: number, m = 0, day = 2): Date {
  const d = new Date(2026, 11, day, h, m, 0, 0); // 2026-12-02 本地时间
  return d;
}

describe('sweep scheduling', () => {
  it('waits before the configured time', () => {
    const r = decideSweep(EMPTY_MONITOR_STATE, cfg, at(7, 30));
    expect(r.shouldRun).toBe(false);
    expect(r.reason).toContain('尚未到点');
  });

  it('runs once past the time and marks it a catch-up', () => {
    const r = decideSweep(EMPTY_MONITOR_STATE, cfg, at(9, 15));
    expect(r.shouldRun).toBe(true);
    expect(r.catchup).toBe(true);
    expect(r.reason).toContain('补跑');
  });

  it('does not run twice on the same day', () => {
    const state: MonitorState = { ...EMPTY_MONITOR_STATE, lastSweepDate: localDayKey(at(9)) };
    const r = decideSweep(state, cfg, at(17));
    expect(r.shouldRun).toBe(false);
    expect(r.reason).toContain('今日巡检已完成');
  });

  it('respects the disabled switch', () => {
    const r = decideSweep(EMPTY_MONITOR_STATE, { ...cfg, sweepEnabled: false }, at(10));
    expect(r.shouldRun).toBe(false);
  });
});

describe('two-tier gate', () => {
  const base = { level: 'medium', horizons: { h5: 0.4, h10: 0.45, h20: 0.5 } };

  it('escalates when the level changes bucket', () => {
    const r = decideEscalation({ current: { ...base, level: 'high' }, baseline: base });
    expect(r.escalate).toBe(true);
    expect(r.reasons.join()).toContain('等级跨档');
  });

  it('escalates when a horizon moves >= 5pp', () => {
    const r = decideEscalation({
      current: { ...base, horizons: { h5: 0.47, h10: 0.45, h20: 0.5 } },
      baseline: base,
    });
    expect(r.escalate).toBe(true);
    expect(r.reasons.join()).toContain('h5');
  });

  it('does not escalate on sub-bucket noise', () => {
    const r = decideEscalation({
      current: { ...base, horizons: { h5: 0.42, h10: 0.46, h20: 0.51 } },
      baseline: base,
    });
    expect(r.escalate).toBe(false);
  });

  it('escalates with no baseline', () => {
    expect(decideEscalation({ current: base, baseline: null }).escalate).toBe(true);
  });
});

describe('intraday guards', () => {
  const gate = {
    current: { level: 'high', horizons: { h5: 0.6, h10: 0.6, h20: 0.6 } },
    baseline: { level: 'medium', horizons: { h5: 0.4, h10: 0.45, h20: 0.5 } },
  };
  const run = (state: MonitorState, now = at(14)) =>
    decideIntraday({
      state,
      config: cfg,
      now,
      gate,
      estimatedTokensPerRun: 14_000,
    });

  it('runs when the gate trips and guards pass', () => {
    expect(run(EMPTY_MONITOR_STATE).action).toBe('full_run');
  });

  it('downgrades to gate_only during cooldown', () => {
    const state = recordFullRun(EMPTY_MONITOR_STATE, at(13, 30), 'run_x', 14_000);
    const d = run(state, at(14));
    expect(d.action).toBe('gate_only');
    expect(d.reason).toContain('冷却');
  });

  it('downgrades after hitting the daily cap', () => {
    let state = EMPTY_MONITOR_STATE;
    state = recordFullRun(state, at(9), 'a', 14_000);
    state = recordFullRun(state, at(11), 'b', 14_000);
    state = recordFullRun(state, at(13), 'c', 14_000);
    const d = run(state, at(16));
    expect(d.action).toBe('gate_only');
    expect(d.reason).toContain('上限');
  });

  it('downgrades when the token budget would be exceeded', () => {
    const state: MonitorState = {
      ...EMPTY_MONITOR_STATE,
      dayKey: localDayKey(at(14)),
      tokensToday: 295_000,
      lastFullRunAt: at(9).toISOString(),
    };
    const d = run(state, at(14));
    expect(d.action).toBe('gate_only');
    expect(d.reason).toContain('预算');
  });

  it('skips entirely when intraday is off', () => {
    const d = decideIntraday({
      state: EMPTY_MONITOR_STATE,
      config: { ...cfg, intradayEnabled: false },
      now: at(14),
      gate,
      estimatedTokensPerRun: 14_000,
    });
    expect(d.action).toBe('skip');
  });

  it('does not escalate when the gate does not trip', () => {
    const d = decideIntraday({
      state: EMPTY_MONITOR_STATE,
      config: cfg,
      now: at(14),
      gate: { current: gate.baseline, baseline: gate.baseline },
      estimatedTokensPerRun: 14_000,
    });
    expect(d.action).toBe('gate_only');
    expect(d.reason).toContain('未跨档');
  });
});

describe('day rollover', () => {
  it('resets counters on a new day', () => {
    let state = recordFullRun(EMPTY_MONITOR_STATE, at(9, 0, 1), 'a', 5000);
    expect(state.fullRunsToday).toBe(1);
    state = rollDay(state, at(9, 0, 2));
    expect(state.fullRunsToday).toBe(0);
    expect(state.tokensToday).toBe(0);
  });
});
