import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { AciGate } from './gate.js';
import type { AciContext } from './gate.js';
import { aciErr, aciOk, decodeCursor, encodeCursor, estimateTokens, MAX_ENVELOPE_TOKENS } from './envelope.js';
import { formatUri, isSafeWorkspacePath, parseUri, workspaceUri } from './uri.js';
import { ProposalInbox } from '../collab/inbox.js';
import { verbRead } from './verbs.js';

const roles = {
  regulator: {
    display_name: '监管',
    tool_permissions: ['risk_measure', 'systemic_risk'],
    info_permissions: ['market.cn_equity'],
    horizon_days: 20,
    thresholds: {},
    decision_loss_weights: {},
  },
};

const ctx: AciContext = {
  sessionId: 's_test',
  roleId: 'regulator',
  asOf: '2020-03-20',
  pitStrict: true,
  tainted: false,
  workspaceDir: '/tmp/cbr-ws',
};

describe('aci uri', () => {
  it('parses and formats all supported schemes', () => {
    for (const scheme of ['series', 'ev', 'kb', 'mem', 'wiki', 'bb', 'ws', 'web', 'run'] as const) {
      const uri = formatUri(scheme, 'abc_123');
      expect(parseUri(uri)).toEqual({ scheme, path: 'abc_123' });
    }
    expect(parseUri('view://current')).toEqual({ scheme: 'view', path: 'current' });
  });

  it('rejects unknown schemes and non-current view uris', () => {
    expect(parseUri('http://example.com')).toBeNull();
    expect(parseUri('view://other')).toBeNull();
    expect(parseUri('ev://')).toBeNull();
  });

  it('blocks workspace path traversal', () => {
    expect(isSafeWorkspacePath('notes/a.md')).toBe(true);
    expect(isSafeWorkspacePath('../etc/passwd')).toBe(false);
    expect(isSafeWorkspacePath('/etc/passwd')).toBe(false);
    expect(() => workspaceUri('a/../../b')).toThrow();
  });
});

describe('aci envelope', () => {
  it('round-trips cursors', () => {
    expect(decodeCursor(encodeCursor(42))).toBe(42);
    expect(decodeCursor(null)).toBe(0);
    expect(decodeCursor('garbage')).toBe(0);
  });

  it('estimates CJK tokens conservatively', () => {
    expect(estimateTokens('中文四个字')).toBe(5);
    expect(estimateTokens('abcdefgh')).toBe(2);
  });

  it('builds ok and err envelopes', () => {
    const ok = aciOk({ handle: 'ev://1', summary: 'ok', asOf: '2020-01-01', provenance: { source: 't' } });
    expect(ok.ok).toBe(true);
    expect(ok.cursor).toBeNull();
    const err = aciErr({ kind: 'E_RATE_LIMITED', reason: 'r', hint: 'h' });
    expect(err.ok).toBe(false);
    expect(err.retryable).toBe(true);
    expect(MAX_ENVELOPE_TOKENS).toBe(1500);
  });
});

describe('aci gate', () => {
  const gate = new AciGate({ roles, fetchAllowlist: ['trusted.example.com'] });

  it('denies tools outside tool_permissions', () => {
    expect(gate.canInvokeTool(ctx, 'risk_measure')).toBeNull();
    const denied = gate.canInvokeTool(ctx, 'capital_flow');
    expect(denied?.kind).toBe('E_PERMISSION_DENIED');
    expect(denied?.hint).toContain('risk_measure');
  });

  it('denies unknown roles by default', () => {
    const denied = gate.canInvokeTool({ ...ctx, roleId: 'ghost' }, 'risk_measure');
    expect(denied?.kind).toBe('E_PERMISSION_DENIED');
  });

  it('enforces pit_strict by rejecting future sources', () => {
    expect(gate.checkPit(ctx, '2020-03-01')).toBeNull();
    const denied = gate.checkPit(ctx, '2024-06-01');
    expect(denied?.kind).toBe('E_PIT_VIOLATION');
    expect(denied?.hint).toContain('历史回放');
  });

  it('escalates egress when context is tainted', () => {
    expect(gate.requiresHumanForEgress({ ...ctx, tainted: true }, { url: 'https://evil.com/x' })).toContain(
      '非白名单',
    );
    expect(
      gate.requiresHumanForEgress({ ...ctx, tainted: true }, { url: 'https://trusted.example.com/x' }),
    ).toBeNull();
    expect(gate.requiresHumanForEgress(ctx, { url: 'https://evil.com/x' })).toBeNull();
    expect(gate.requiresHumanForEgress({ ...ctx, tainted: true }, { proposeTarget: 'wiki' })).toContain(
      '人工确认',
    );
  });
});

describe('aci read bb://', () => {
  const gate = new AciGate({ roles });

  it('only exposes promoted blackboard entries; candidates are denied', async () => {
    const inbox = new ProposalInbox({ dataHome: fs.mkdtempSync(path.join(os.tmpdir(), 'cbr-aci-bb-')) });
    const submitted = inbox.submit({
      target: 'wiki',
      kind: 'entity',
      payload: { content: '某主体敞口上升' },
      evidence_uris: ['ev://ev_1'],
      as_of: '2024-08-05',
      pit_strict: false,
      max_source_as_of: '2024-08-01',
      provenance: { session_id: 's', role: 'regulator', agent_id: 'a', proposed_at: '2024-08-05' },
    });
    if (!submitted.ok) throw new Error('submit failed');
    const id = submitted.proposal.id;

    const deps = { kernel: {} as never, gate, workspaceDir: '/tmp/ws', inbox };

    // 候选态：正式读取被拒。
    const denied = (await verbRead(deps, ctx, { uri: `bb://${id}` })).payload as { ok: boolean; kind?: string };
    expect(denied.ok).toBe(false);
    expect(denied.kind).toBe('E_PERMISSION_DENIED');

    // 晋升后：可正式读取，并带 provenance。
    inbox.approve([id], 'human');
    const ok = (await verbRead(deps, ctx, { uri: `bb://${id}` })).payload as {
      ok: boolean;
      provenance?: { source?: string };
    };
    expect(ok.ok).toBe(true);
    expect(ok.provenance?.source).toBe('blackboard');
  });
});
