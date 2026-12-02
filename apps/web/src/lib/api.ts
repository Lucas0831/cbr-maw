import type {
  A2uiMessage,
  CampaignMeta,
  CardDelta,
  DecisionCard,
  InitStatus,
  LedgerStats,
  MonitorConfig,
  MonitorState,
  RunEvent,
} from '@cbr-maw/contracts';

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
  signal?: AbortSignal;
  onEvent: (ev: RunEvent) => void;
  onCard: (card: DecisionCard) => void;
  onError: (msg: string) => void;
}) {
  const resp = await fetch('/api/investigations/run', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: params.signal,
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
  signal?: AbortSignal;
  onDelta: (d: string) => void;
  onA2ui: (m: A2uiMessage) => void;
  onError: (msg: string) => void;
}) {
  const resp = await fetch('/api/chat/stream', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: params.signal,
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

/** 提交 HITL 裁决。路线已存在但此前无 UI 入口。 */
export async function submitHitl(
  runId: string,
  status: 'approved' | 'rejected' | 'overridden',
): Promise<DecisionCard | { error: string }> {
  const r = await fetch(`/api/investigations/${encodeURIComponent(runId)}/hitl`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status }),
  });
  return r.json();
}

/** A2UI 动作门卫：幂等键由组件携带，服务端去重。 */
export async function submitA2uiAction(actionId: string, idempotencyKey: string) {
  const r = await fetch('/api/a2ui/action', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action_id: actionId, idempotency_key: idempotencyKey }),
  });
  return r.json();
}

export interface InvestigationSummary {
  run_id: string;
  as_of: string;
  campaign_id?: string;
  mode: string;
  risk_level: string;
  headline: string;
  created_at: string;
}

export async function fetchInvestigations(): Promise<InvestigationSummary[]> {
  const r = await fetch('/api/investigations');
  return r.json();
}

export async function fetchInvestigation(runId: string): Promise<DecisionCard> {
  const r = await fetch(`/api/investigations/${encodeURIComponent(runId)}`);
  return r.json();
}

/** 简报导出：PRD 要求 md / json / jsonl。 */
export function briefUrl(runId: string, format: 'md' | 'json' | 'jsonl' = 'md'): string {
  return `/api/brief/${encodeURIComponent(runId)}?format=${format}`;
}

export interface DataCard {
  series_id: string;
  name?: string;
  source?: string;
  frequency?: string;
  coverage_start?: string;
  coverage_end?: string;
  release_lag_days?: number;
  pit_grade?: string;
  unit?: string;
  notes?: string;
}

export async function fetchDataCards(asOf: string): Promise<{ as_of: string; cards: DataCard[]; error?: string }> {
  const r = await fetch(`/api/data-cards?as_of=${encodeURIComponent(asOf)}`);
  return r.json();
}

export interface TutorialStatus {
  active: boolean;
  demo_loaded: boolean;
  workspace: string;
}

export async function fetchTutorialStatus(): Promise<TutorialStatus> {
  const r = await fetch('/api/tutorial/status');
  return r.json();
}

export async function startTutorialSession(): Promise<{ ok: boolean; error?: string; series_count?: number }> {
  const r = await fetch('/api/tutorial/start', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  return r.json();
}

export async function finishTutorialSession(): Promise<{ ok: boolean; demo_removed?: boolean; error?: string }> {
  const r = await fetch('/api/tutorial/finish', { method: 'POST' });
  return r.json();
}

export interface MonitorSnapshotResponse {
  state: MonitorState;
  config: MonitorConfig;
  latest: DecisionCard | null;
  delta: CardDelta | null;
  ledger: { entries: Array<Record<string, unknown>>; stats: LedgerStats };
  events: Array<{ title: string; body: string; runId: string; level: string; ts: string }>;
  dataHome?: string;
}

export async function fetchMonitor(): Promise<MonitorSnapshotResponse> {
  const r = await fetch('/api/monitor');
  return r.json();
}

export async function updateMonitorConfig(patch: Partial<MonitorConfig>) {
  const r = await fetch('/api/monitor/config', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  return r.json();
}

export async function triggerSweep(): Promise<{ ok: boolean; ran: boolean; reason: string }> {
  const r = await fetch('/api/monitor/sweep', { method: 'POST' });
  return r.json();
}

export async function triggerIntraday(): Promise<{ ok: boolean; ran: boolean; reason: string; escalated: boolean }> {
  const r = await fetch('/api/monitor/intraday', { method: 'POST' });
  return r.json();
}

export interface Annotation {
  id: string;
  run_id: string;
  target: 'card' | 'role' | 'evidence';
  target_id: string;
  text: string;
  author: string;
  created_at: string;
}

export interface ReviewRecord {
  id: string;
  run_id: string;
  decision: 'approved' | 'rejected' | 'overridden';
  comment: string;
  reviewer: string;
  created_at: string;
}

export async function fetchAnnotations(runId: string): Promise<{ annotations: Annotation[]; reviews: ReviewRecord[] }> {
  const r = await fetch(`/api/investigations/${encodeURIComponent(runId)}/annotations`);
  return r.json();
}

export async function addAnnotation(
  runId: string,
  payload: { target: Annotation['target']; target_id: string; text: string; author?: string },
): Promise<{ ok: boolean; annotation?: Annotation; error?: string }> {
  const r = await fetch(`/api/investigations/${encodeURIComponent(runId)}/annotations`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return r.json();
}

export async function addReview(
  runId: string,
  payload: { decision: ReviewRecord['decision']; comment?: string; reviewer?: string },
): Promise<{ ok: boolean; review?: ReviewRecord; error?: string }> {
  const r = await fetch(`/api/investigations/${encodeURIComponent(runId)}/review`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return r.json();
}

/** 自包含案卷下载地址（单文件，含原始观测与哈希校验）。 */
export function caseFileUrl(runId: string): string {
  return `/api/investigations/${encodeURIComponent(runId)}/case-file`;
}

export interface UploadMapping {
  file: string;
  series_id: string;
  rows: number;
  release_time_rule: string;
  mapping_basis?: string;
}

export interface UploadPreview {
  ok: boolean;
  upload_id?: string;
  file_name?: string;
  accepted?: UploadMapping[];
  rejected?: Array<{ file?: string; reason: string }>;
  error?: string;
}

export async function previewUpload(file: File, asOf?: string): Promise<UploadPreview> {
  const fd = new FormData();
  fd.append('file', file);
  const q = asOf ? `?as_of=${encodeURIComponent(asOf)}` : '';
  const r = await fetch(`/api/upload/preview${q}`, { method: 'POST', body: fd });
  return r.json();
}

export async function commitUpload(payload: {
  upload_id: string;
  overrides?: Record<string, string>;
  as_of?: string;
}): Promise<{ ok: boolean; persisted?: Array<{ series_id: string; db_rows: number }>; failures?: Array<{ series_id: string; reason: string }>; rows?: number; error?: string }> {
  const r = await fetch('/api/upload/commit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return r.json();
}

export interface SeriesMeta {
  series_id: string;
  name?: string;
  unit?: string;
  frequency?: string;
}

export async function fetchSeriesCatalog(): Promise<SeriesMeta[]> {
  const r = await fetch('/api/series/catalog');
  const data = (await r.json()) as { series: SeriesMeta[] };
  return data.series ?? [];
}

export interface SituationOverview {
  cfsi?: { cfsi?: number; level?: string; percentile?: number } | null;
  history?: { rows?: Array<Record<string, unknown>> };
  error?: string;
}

export async function fetchSituationOverview(asOf: string): Promise<SituationOverview> {
  const r = await fetch(`/api/situation/overview?as_of=${encodeURIComponent(asOf)}`);
  return r.json();
}
