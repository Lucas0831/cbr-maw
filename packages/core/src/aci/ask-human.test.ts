import { describe, expect, it } from 'vitest';
import type { AciContext } from './gate.js';
import { type HumanBridge, verbAskHuman } from './verbs.js';

const ctx: AciContext = {
  sessionId: 's_test',
  roleId: 'single',
  asOf: '2024-08-05',
  pitStrict: true,
  tainted: false,
  workspaceDir: '/tmp/cbr-ws',
};

const input = {
  reason: '需要人工确认是否发起研判',
  action_preview: '开始协同研判',
  risk_level: 'L1' as const,
  action_id: 'page.investigation.start',
};

type AskHumanPayload = {
  ok: boolean;
  decision: string;
  result?: string | null;
  summary: string;
};

function depsWith(bridge: HumanBridge) {
  return {
    kernel: {} as never,
    gate: {} as never,
    workspaceDir: '/tmp/cbr-ws',
    humanBridge: bridge,
  };
}

describe('verbAskHuman · HumanBridge 挂起继续', () => {
  it('returns the approved decision and result from the bridge', async () => {
    const bridge: HumanBridge = {
      request: async () => ({ decision: 'approved', result: '研判完成：等级 LOW', confirmed: false }),
    };
    const out = await verbAskHuman(depsWith(bridge), ctx, input);
    const payload = out.payload as AskHumanPayload;
    expect(payload).toMatchObject({
      ok: true,
      decision: 'approved',
      result: '研判完成：等级 LOW',
    });
  });

  it('marks rejected decisions as not ok and echoes the reason', async () => {
    const bridge: HumanBridge = {
      request: async () => ({ decision: 'rejected' }),
    };
    const out = await verbAskHuman(depsWith(bridge), ctx, input);
    const payload = out.payload as AskHumanPayload;
    expect(payload).toMatchObject({ ok: true, decision: 'rejected' });
    expect(payload.summary).toContain('驳回');
  });

  it('treats timeout as not ok', async () => {
    const bridge: HumanBridge = {
      request: async () => ({ decision: 'timeout' }),
    };
    const out = await verbAskHuman(depsWith(bridge), ctx, input);
    const payload = out.payload as AskHumanPayload;
    expect(payload).toMatchObject({ ok: false, decision: 'timeout' });
  });
});
