import type { A2uiMessage, CampaignMeta, DecisionCard, InitStatus, RunEvent } from '@cbr-maw/contracts';

export async function fetchInitStatus(): Promise<InitStatus> {
  const r = await fetch('/api/init/status');
  return r.json();
}

export async function verifyLlmKey(payload: {
  apiKey?: string;
  provider?: string;
  baseUrl?: string;
  model?: string;
}): Promise<{ ok: boolean; latencyMs: number; model: string; error?: string }> {
  const r = await fetch('/api/init/verify-key', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return r.json();
}

export async function fetchCampaigns(): Promise<CampaignMeta[]> {
  const r = await fetch('/api/campaigns');
  return r.json();
}

export async function activateCampaign(id: string): Promise<{ ok: boolean; error?: string }> {
  const r = await fetch(`/api/campaigns/${id}/activate`, { method: 'POST' });
  return r.json();
}

export async function runInvestigationStream(params: {
  asOf: string;
  campaignId?: string;
  mode: string;
  onEvent: (ev: RunEvent) => void;
  onCard: (card: DecisionCard) => void;
  onError: (msg: string) => void;
}) {
  const resp = await fetch('/api/investigations/run', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      asOf: params.asOf,
      campaignId: params.campaignId,
      flags: { mode: params.mode },
    }),
  });
  if (!resp.body) {
    params.onError('无法建立流式连接');
    return;
  }
  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  let currentEvent = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop() ?? '';
    for (const line of lines) {
      if (line.startsWith('event:')) {
        currentEvent = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        const raw = line.slice(5).trim();
        if (!raw) continue;
        const parsed = JSON.parse(raw);
        if (currentEvent === 'run_event') params.onEvent(parsed);
        else if (currentEvent === 'decision_card') params.onCard(parsed);
        else if (currentEvent === 'error') params.onError(parsed.message ?? '运行失败');
      }
    }
  }
}

export async function streamScholarChat(params: {
  question: string;
  contextCard?: DecisionCard | null;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  onDelta: (d: string) => void;
  onA2ui: (m: A2uiMessage) => void;
  onError: (msg: string) => void;
}) {
  const resp = await fetch('/api/chat/stream', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      question: params.question,
      contextCard: params.contextCard,
      history: params.history,
    }),
  });
  if (!resp.body) return;
  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  let ev = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop() ?? '';
    for (const line of lines) {
      if (line.startsWith('event:')) ev = line.slice(6).trim();
      else if (line.startsWith('data:')) {
        const raw = line.slice(5).trim();
        if (!raw) continue;
        const data = JSON.parse(raw);
        if (ev === 'text_delta') params.onDelta(data.delta ?? '');
        else if (ev === 'a2ui') params.onA2ui(data);
        else if (ev === 'error') params.onError(data.message ?? '对话失败');
      }
    }
  }
}

export async function uploadDroppedFile(file: File) {
  const fd = new FormData();
  fd.append('file', file);
  const r = await fetch('/api/files/upload', { method: 'POST', body: fd });
  return r.json();
}
