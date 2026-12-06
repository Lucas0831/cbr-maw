import type {
  A2uiMessage,
  AgentDreamResult,
  AgentMessage,
  AgentSession,
  AgentToolTrace,
  CampaignMeta,
  CardDelta,
  DecisionCard,
  InitStatus,
  LedgerStats,
  MonitorConfig,
  MonitorState,
  PendingAction,
  RoleStreamEvent,
  RunEvent,
  StageSnapshot,
  ViewContext,
} from '@cbr-maw/contracts';
import { createParser } from 'eventsource-parser';
import { resolveTransport } from './bridge.js';

/**
 * 统一请求层。
 *
 * 约定：
 * 1. 所有响应必须检查 ok，非 2xx 抛 ApiError，调用方只需 catch 一种类型。
 * 2. 默认 20s 超时；外部 AbortSignal 与超时共同生效，任一触发即中断。
 * 3. SSE 用 eventsource-parser 解析，不再手写 event:/data: 拆行。
 * 4. 传输层由 `lib/bridge.ts` 决定：桌面端走 utilityProcess 的 MessagePort 桥，
 *    只有开发态才回退同源 fetch；生产态无桥显式 `E_BRIDGE_NOT_READY`。
 */

export class ApiError extends Error {
  readonly status: number;
  readonly path: string;

  constructor(message: string, status: number, path: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.path = path;
  }
}

const DEFAULT_TIMEOUT = 20_000;

interface RequestOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  method?: string;
  body?: FormData | string;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { signal, timeoutMs = DEFAULT_TIMEOUT, body } = options;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new DOMException('请求超时', 'TimeoutError')), timeoutMs);
  const onExternalAbort = () => controller.abort(signal?.reason);
  if (signal) {
    if (signal.aborted) controller.abort(signal.reason);
    else signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  try {
    const res = await resolveTransport().request(
      { method: options.method ?? 'GET', path, body },
      controller.signal,
    );
    if (res.status < 200 || res.status >= 300) {
      throw new ApiError(`请求失败（HTTP ${res.status}）`, res.status, path);
    }
    const text = res.text;
    if (!text) return undefined as T;
    try {
      return JSON.parse(text) as T;
    } catch {
      throw new ApiError('响应不是合法 JSON', res.status, path);
    }
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onExternalAbort);
  }
}

type SseHandler = (event: { event?: string; data: string }) => void;

async function streamSse(
  path: string,
  payload: unknown,
  signal: AbortSignal | undefined,
  onEvent: SseHandler,
) {
  const parser = createParser({ onEvent });
  const status = await resolveTransport().stream(
    { method: 'POST', path, body: JSON.stringify(payload) },
    signal,
    (chunk) => parser.feed(chunk),
  );
  parser.reset({ consume: true });
  if (status < 200 || status >= 300) {
    throw new ApiError(`流式请求失败（HTTP ${status}）`, status, path);
  }
}

function parseData<T>(raw: string): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function fetchInitStatus(): Promise<InitStatus> {
  return request<InitStatus>('/api/init/status');
}

export async function verifyLlmKey(payload: {
  apiKey?: string;
  provider?: string;
  baseUrl?: string;
  model?: string;
}): Promise<{ ok: boolean; latencyMs: number; model: string; error?: string }> {
  return request('/api/init/verify-key', {
    method: 'POST',
    body: JSON.stringify(payload),
    timeoutMs: 40_000,
  });
}

export async function fetchCampaigns(): Promise<CampaignMeta[]> {
  return request<CampaignMeta[]>('/api/campaigns');
}

export async function activateCampaign(id: string): Promise<{ ok: boolean; error?: string }> {
  return request(`/api/campaigns/${encodeURIComponent(id)}/activate`, { method: 'POST' });
}

export async function runInvestigationStream(params: {
  asOf: string;
  campaignId?: string;
  mode: string;
  weakEvidence?: boolean;
  signal?: AbortSignal;
  /** 断点续跑线程：同一 threadId 再次提交时从最近检查点继续。 */
  threadId?: string;
  onEvent: (ev: RunEvent) => void;
  onSnapshot?: (snap: StageSnapshot) => void;
  onRoleStream?: (ev: RoleStreamEvent) => void;
  onCard: (card: DecisionCard) => void;
  onError: (msg: string, stopped?: boolean) => void;
}) {
  await streamSse(
    '/api/investigations/run',
    {
      asOf: params.asOf,
      campaignId: params.campaignId,
      threadId: params.threadId,
      mode: params.mode,
      weak_evidence: params.weakEvidence ?? false,
    },
    params.signal,
    ({ event, data }) => {
      const parsed = parseData<Record<string, unknown>>(data);
      if (!parsed) return;
      if (event === 'run_event') params.onEvent(parsed as unknown as RunEvent);
      else if (event === 'stage_snapshot') params.onSnapshot?.(parsed as unknown as StageSnapshot);
      else if (event === 'role_stream') params.onRoleStream?.(parsed as unknown as RoleStreamEvent);
      else if (event === 'decision_card') params.onCard(parsed as unknown as DecisionCard);
      else if (event === 'error')
        params.onError(String(parsed.message ?? '运行失败'), Boolean(parsed.stopped));
    },
  );
}

/** 页面按钮触发：把协同研判并入当前会话的同一 run，不产生可见用户消息。 */
export async function streamAgentInvestigation(params: {
  sessionId: string;
  asOf: string;
  mode: string;
  weakEvidence?: boolean;
  scope?: string;
  note?: string;
  signal?: AbortSignal;
  onSession?: (event: ChatSessionEvent) => void;
  onEvent?: (ev: RunEvent) => void;
  onSnapshot?: (snap: StageSnapshot) => void;
  onRoleStream?: (ev: RoleStreamEvent) => void;
  onStart?: () => void;
  onBlockDone?: (payload: {
    blockId: string;
    runId: string;
    card: DecisionCard | null;
    status: string;
  }) => void;
  /** 服务端已落盘 assistant 消息与终态会话。 */
  onFinished?: (payload: { message?: AgentMessage; session?: AgentSession }) => void;
  onStopped?: () => void;
  onError?: (msg: string) => void;
}) {
  await streamSse(
    `/api/agent/sessions/${encodeURIComponent(params.sessionId)}/investigate`,
    {
      asOf: params.asOf,
      mode: params.mode,
      weak_evidence: params.weakEvidence ?? false,
      scope: params.scope,
      note: params.note,
    },
    params.signal,
    ({ event, data }) => {
      const parsed = parseData<Record<string, unknown>>(data);
      if (!parsed) return;
      if (event === 'session') params.onSession?.(parsed as unknown as ChatSessionEvent);
      else if (event === 'investigation_start') params.onStart?.();
      else if (event === 'run_event') params.onEvent?.(parsed as unknown as RunEvent);
      else if (event === 'stage_snapshot')
        params.onSnapshot?.(parsed.snapshot as unknown as StageSnapshot);
      else if (event === 'role_stream')
        params.onRoleStream?.({
          run_id: String(parsed.run_id ?? ''),
          stage: 'R0',
          role: parsed.role as RoleStreamEvent['role'],
          field: parsed.field as RoleStreamEvent['field'],
          delta: String(parsed.delta ?? ''),
          ts: String(parsed.ts ?? ''),
        });
      else if (event === 'investigation_done')
        params.onBlockDone?.({
          blockId: String(parsed.block_id ?? ''),
          runId: String(parsed.run_id ?? ''),
          card: (parsed.card as DecisionCard | null) ?? null,
          status: String(parsed.status ?? 'done'),
        });
      else if (event === 'done')
        params.onFinished?.(parsed as unknown as { message?: AgentMessage; session?: AgentSession });
      else if (event === 'stopped') params.onStopped?.();
      else if (event === 'error') params.onError?.(String(parsed.message ?? '研判失败'));
    },
  );
}

/** 历史阶段快照：只含阶段产物，不含 token 流。 */
export async function fetchInvestigationSnapshots(runId: string): Promise<StageSnapshot[]> {
  const data = await request<{ run_id: string; snapshots: StageSnapshot[] }>(
    `/api/investigations/${encodeURIComponent(runId)}/snapshots`,
  );
  return data.snapshots ?? [];
}

// ---------------------------------------------------------------------------
// 研究单元 / 态势快照 / 统一召回 / ACI
// ---------------------------------------------------------------------------

export interface ResearchUnit {
  sessionId: string;
  asOf: string;
  pitStrict: boolean;
  recallScope: 'session' | 'domain' | 'global';
  workspaceDir: string;
  threadId: string;
  memoryNamespace: string;
  scope: { kind: 'domain' | 'asset' | 'region' | 'topic'; subjects: string[]; tags: string[] };
  situationSnapshotRef: string | null;
  focus: unknown;
}

export async function fetchResearchUnit(sessionId: string): Promise<ResearchUnit> {
  const data = await request<{ unit: ResearchUnit }>(`/api/agent/sessions/${sessionId}/research-unit`);
  return data.unit;
}

export async function updateResearchUnit(
  sessionId: string,
  patch: {
    as_of?: string;
    pit_strict?: boolean;
    recall_scope?: 'session' | 'domain' | 'global';
    scope?: Partial<ResearchUnit['scope']>;
    situation_snapshot_ref?: string | null;
  },
): Promise<{ session: AgentSession; unit: ResearchUnit }> {
  return request<{ session: AgentSession; unit: ResearchUnit }>(
    `/api/agent/sessions/${sessionId}/research-unit`,
    { method: 'PATCH', body: JSON.stringify(patch) },
  );
}

export async function fetchSituationSnapshot(
  asOf?: string,
): Promise<{ snapshot: Record<string, unknown> | null; error?: string }> {
  const qs = asOf ? `?as_of=${encodeURIComponent(asOf)}` : '';
  return request(`/api/situation/snapshot${qs}`);
}

export async function fetchSituationFocus(payload: {
  session_id: string;
  subjects?: string[];
  indicators?: string[];
  horizons?: number[];
  baseline?: string | null;
}): Promise<{ focus: Record<string, unknown> }> {
  return request('/api/situation/focus', { method: 'POST', body: JSON.stringify(payload) });
}

export async function recallKnowledge(payload: {
  query: string;
  scope?: 'session' | 'domain' | 'global';
  as_of?: string;
  pit_strict?: boolean;
  sources?: string[];
  mode?: 'hybrid' | 'semantic' | 'keyword';
  limit?: number;
}): Promise<{ hits: Array<Record<string, unknown>> }> {
  return request('/api/knowledge/recall', { method: 'POST', body: JSON.stringify(payload) });
}

export async function invokeAci(payload: {
  verb: 'read';
  session_id: string;
  input: Record<string, unknown>;
}): Promise<Record<string, unknown>> {
  return request('/api/aci/invoke', { method: 'POST', body: JSON.stringify(payload) });
}

// ---------------------------------------------------------------------------
// Agent 工作台
// ---------------------------------------------------------------------------

export async function fetchAgentSessions(): Promise<AgentSession[]> {
  const data = await request<{ sessions: AgentSession[] }>('/api/agent/sessions');
  return data.sessions ?? [];
}

export async function createAgentSession(title?: string): Promise<AgentSession> {
  const data = await request<{ session: AgentSession }>('/api/agent/sessions', {
    method: 'POST',
    body: JSON.stringify({ title }),
  });
  return data.session;
}

export interface AgentSessionDetail {
  session: AgentSession;
  messages: AgentMessage[];
  versions: Record<string, string[]>;
  events: Array<Record<string, unknown>>;
}

export async function fetchAgentSession(id: string): Promise<AgentSessionDetail> {
  return request<AgentSessionDetail>(`/api/agent/sessions/${encodeURIComponent(id)}`);
}

export async function branchAgentSession(
  id: string,
  messageId: string,
): Promise<{ session: AgentSession; messages: AgentMessage[]; versions: Record<string, string[]> }> {
  return request(`/api/agent/sessions/${encodeURIComponent(id)}/branch`, {
    method: 'POST',
    body: JSON.stringify({ message_id: messageId }),
  });
}

export async function stopAgentRun(runId: string): Promise<{ ok: boolean }> {
  return request(`/api/agent/runs/${encodeURIComponent(runId)}/stop`, { method: 'POST' });
}

export async function stopAgentSession(sessionId: string): Promise<{ ok: boolean }> {
  return request(`/api/agent/sessions/${encodeURIComponent(sessionId)}/stop`, { method: 'POST' });
}

export interface AgentRunSnapshot {
  run_id: string;
  session_id: string;
  phase: 'thinking' | 'tool' | 'answering' | 'retry' | 'waiting' | 'done' | 'stopped' | 'failed';
  status_text: string;
  started_at: number;
  user_message: AgentMessage;
  assistant_id: string;
  parts: AgentMessage['parts'];
  content: string;
  retry: ChatRetryProgress | null;
  error: string | null;
  pending_action: PendingAction | null;
}

export async function fetchAgentRuns(sessionId: string): Promise<AgentRunSnapshot[]> {
  const data = await request<{ runs: AgentRunSnapshot[] }>(
    `/api/agent/runs?session_id=${encodeURIComponent(sessionId)}`,
  );
  return data.runs ?? [];
}

export async function updateAgentSession(
  id: string,
  patch: { title?: string; pinned?: boolean },
): Promise<AgentSession> {
  const data = await request<{ session: AgentSession }>(`/api/agent/sessions/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
  return data.session;
}

export async function deleteAgentSession(id: string): Promise<{ ok: boolean }> {
  return request(`/api/agent/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export interface AgentMemoryResponse {
  res?: { hits?: Array<Record<string, unknown>> };
  stats?: Record<string, unknown>;
  error?: string;
}

export async function fetchAgentMemory(q: string, asOf?: string, topK = 20): Promise<AgentMemoryResponse> {
  const params = new URLSearchParams({ q, top_k: String(topK) });
  if (asOf) params.set('as_of', asOf);
  return request(`/api/agent/memory?${params.toString()}`);
}

export interface AgentDreamResponse extends Partial<AgentDreamResult> {
  window?: Record<string, unknown>;
  performance?: Record<string, unknown>;
  cases?: number;
  limitations?: string[];
  backfilled_days?: number;
  stats?: Record<string, unknown>;
}

export async function runAgentDream(payload: {
  as_of?: string;
  lookback_days?: number;
  horizon?: number;
  session_id?: string;
}): Promise<AgentDreamResponse> {
  return request('/api/agent/dream', { method: 'POST', body: JSON.stringify(payload), timeoutMs: 150_000 });
}

export async function fetchAgentSuggestions(params: {
  asOf: string;
  pageContext?: {
    space: string;
    title: string;
    facts: Array<{ label: string; value: string }>;
  };
  contextCard?: DecisionCard | null;
}): Promise<{ ok: boolean; questions: string[]; error?: string }> {
  return request('/api/agent/suggestions', {
    method: 'POST',
    body: JSON.stringify(params),
    timeoutMs: 40_000,
  });
}

/** 渐进式重试进度（服务端 `retry` 事件）。 */
export interface ChatRetryProgress {
  attempt: number;
  max_attempts: number;
  delay_ms: number;
  reason: string;
}

/** 首帧会话事件：服务端已落盘用户消息，并分配了 run / assistant 标识。 */
export interface ChatSessionEvent {
  session: AgentSession;
  run_id: string;
  assistant_id: string;
  user_message: AgentMessage;
}

export async function streamAgentChat(params: {
  sessionId?: string;
  question: string;
  contextCard?: DecisionCard | null;
  asOf?: string;
  pageContext?: {
    space: string;
    title: string;
    facts: Array<{ label: string; value: string }>;
  };
  viewContext?: ViewContext;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  /** 编辑某条历史用户消息：在原位置生成新分支。 */
  editOf?: string;
  /** 重新生成某条助手消息：在同父节点下追加一个版本。 */
  regenerateOf?: string;
  signal?: AbortSignal;
  onSession: (event: ChatSessionEvent) => void;
  onPhase?: (phase: string, text: string) => void;
  onStepStart: (step: number) => void;
  onStepEnd: (step: number, durationMs: number) => void;
  onTool: (t: AgentToolTrace, step: number) => void;
  onDelta: (d: string, step: number) => void;
  onReasoning: (d: string, step: number) => void;
  onA2ui: (m: A2uiMessage) => void;
  onActionRequest?: (pending: PendingAction) => void;
  onActionResolved?: (event: { request_id: string; status: string; result: string | null }) => void;
  onDone: (payload: { message: AgentMessage; session: AgentSession }) => void;
  onStopped?: (payload: { message: string; session?: AgentSession }) => void;
  onError: (msg: string) => void;
  onRetry?: (progress: ChatRetryProgress | null) => void;
}) {
  await streamSse(
    '/api/agent/chat',
    {
      sessionId: params.sessionId,
      question: params.question,
      contextCard: params.contextCard,
      asOf: params.asOf,
      pageContext: params.pageContext,
      viewContext: params.viewContext,
      history: params.history,
      editOf: params.editOf,
      regenerateOf: params.regenerateOf,
    },
    params.signal,
    ({ event, data }) => {
      const parsed = parseData<Record<string, unknown>>(data);
      if (!parsed) return;
      if (event === 'session') params.onSession(parsed as unknown as ChatSessionEvent);
      else if (event === 'phase') params.onPhase?.(String(parsed.phase ?? ''), String(parsed.text ?? ''));
      else if (event === 'step_start') params.onStepStart(Number(parsed.step ?? 0));
      else if (event === 'step_end')
        params.onStepEnd(Number(parsed.step ?? 0), Number(parsed.duration_ms ?? 0));
      else if (event === 'tool') params.onTool(parsed as unknown as AgentToolTrace, Number(parsed.step ?? 0));
      else if (event === 'text_delta') {
        params.onRetry?.(null);
        params.onDelta(String(parsed.delta ?? ''), Number(parsed.step ?? 0));
      } else if (event === 'reasoning_delta')
        params.onReasoning(String(parsed.delta ?? ''), Number(parsed.step ?? 0));
      else if (event === 'retry') params.onRetry?.(parsed as unknown as ChatRetryProgress);
      else if (event === 'a2ui') params.onA2ui(parsed as unknown as A2uiMessage);
      else if (event === 'action_request') params.onActionRequest?.(parsed as unknown as PendingAction);
      else if (event === 'action_resolved')
        params.onActionResolved?.(
          parsed as unknown as { request_id: string; status: string; result: string | null },
        );
      else if (event === 'done')
        params.onDone(parsed as unknown as { message: AgentMessage; session: AgentSession });
      else if (event === 'stopped')
        params.onStopped?.(parsed as unknown as { message: string; session?: AgentSession });
      else if (event === 'error') params.onError(String(parsed.message ?? '对话失败'));
    },
  );
}

export interface StewardConfig {
  enabled: boolean;
  intervalMinutes: number;
  probeTimeoutS: number;
  allowlist: string[];
  autoCollect: boolean;
  maxCollectPerRun: number;
}

export interface AgentRuntimeStatus {
  harness: 'pi' | 'builtin';
  ready: boolean;
  error: string | null;
  model: string;
  active_sessions: number;
}

export async function fetchAgentRuntime(): Promise<AgentRuntimeStatus> {
  return request<AgentRuntimeStatus>('/api/agent/runtime');
}

export interface StewardSnapshot {
  config: StewardConfig;
  state: {
    running: boolean;
    last_run_at: string | null;
    last_results: Array<Record<string, unknown>>;
  };
  audit: Array<Record<string, unknown>>;
}

export async function fetchSteward(): Promise<StewardSnapshot> {
  return request<StewardSnapshot>('/api/steward');
}

export async function updateSteward(patch: Partial<StewardConfig>): Promise<{ config: StewardConfig }> {
  return request('/api/steward', { method: 'PUT', body: JSON.stringify(patch) });
}

export async function runStewardNow(): Promise<{
  ok: boolean;
  ran?: boolean;
  count?: number;
  reason?: string;
}> {
  return request('/api/steward/run', { method: 'POST', timeoutMs: 180_000 });
}

export async function uploadDroppedFile(file: File) {
  const fd = new FormData();
  fd.append('file', file);
  return request<{ summary?: string; ok?: boolean; error?: string }>('/api/files/upload', {
    method: 'POST',
    body: fd,
    timeoutMs: 120_000,
  });
}

/** 提交 HITL 裁决。 */
export async function submitHitl(
  runId: string,
  status: 'approved' | 'rejected' | 'overridden',
): Promise<DecisionCard | { error: string }> {
  return request(`/api/investigations/${encodeURIComponent(runId)}/hitl`, {
    method: 'POST',
    body: JSON.stringify({ status }),
  });
}

/** A2UI 动作门卫：幂等键由组件携带，服务端去重。 */
export async function submitA2uiAction(actionId: string, idempotencyKey: string) {
  return request<{ ok: boolean; deduplicated?: boolean; error?: string }>('/api/a2ui/action', {
    method: 'POST',
    body: JSON.stringify({ action_id: actionId, idempotency_key: idempotencyKey }),
  });
}

/** 人工确认挂起动作；resolve 后同一条 SSE 会继续输出。 */
export async function submitAgentAction(params: {
  sessionId: string;
  requestId: string;
  decision: 'approve' | 'reject';
  confirmed?: boolean;
  result?: string;
}) {
  return request<{ ok: boolean; error?: string }>('/api/agent/action', {
    method: 'POST',
    body: JSON.stringify(params),
  });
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
  return request<InvestigationSummary[]>('/api/investigations');
}

export interface LibrarySourcesResponse {
  list?: { sources?: Array<Record<string, unknown>> };
  health?: { entries?: Array<Record<string, unknown>> };
}

export async function fetchLibrarySources(): Promise<LibrarySourcesResponse> {
  return request<LibrarySourcesResponse>('/api/library/sources');
}

export async function fetchInvestigation(runId: string): Promise<DecisionCard> {
  return request<DecisionCard>(`/api/investigations/${encodeURIComponent(runId)}`);
}

/** 过程板历史回放：服务端落盘的 RunEvent 序列。 */
export async function fetchRunEvents(runId: string): Promise<RunEvent[]> {
  const data = await request<{ events: RunEvent[] }>(
    `/api/investigations/${encodeURIComponent(runId)}/events`,
  );
  return data.events ?? [];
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

export async function fetchDataCards(
  asOf: string,
): Promise<{ as_of: string; cards: DataCard[]; error?: string }> {
  return request(`/api/data-cards?as_of=${encodeURIComponent(asOf)}`);
}

export interface TutorialStatus {
  active: boolean;
  demo_loaded: boolean;
  workspace: string;
}

export async function fetchTutorialStatus(): Promise<TutorialStatus> {
  return request<TutorialStatus>('/api/tutorial/status');
}

export async function startTutorialSession(): Promise<{
  ok: boolean;
  error?: string;
  series_count?: number;
}> {
  return request('/api/tutorial/start', { method: 'POST', body: '{}', timeoutMs: 60_000 });
}

export async function finishTutorialSession(): Promise<{
  ok: boolean;
  demo_removed?: boolean;
  error?: string;
}> {
  return request('/api/tutorial/finish', { method: 'POST' });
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
  return request<MonitorSnapshotResponse>('/api/monitor');
}

export interface UsageSummary {
  today: { tokens: number; runTokens: number; chatTokens: number; runs: number };
  total: { tokens: number; runs: number; sessions: number };
  lastRunAt: string | null;
}

/** 全局用量：研判轨迹 + AI 会话的 token 汇总。 */
export async function fetchUsage(): Promise<UsageSummary> {
  return request<UsageSummary>('/api/usage');
}

export async function updateMonitorConfig(
  patch: Partial<MonitorConfig>,
): Promise<{ ok: boolean; config?: MonitorConfig; error?: string }> {
  return request('/api/monitor/config', { method: 'PUT', body: JSON.stringify(patch) });
}

export async function triggerSweep(): Promise<{ ok: boolean; ran: boolean; reason: string }> {
  return request('/api/monitor/sweep', { method: 'POST', timeoutMs: 120_000 });
}

export async function triggerIntraday(): Promise<{
  ok: boolean;
  ran: boolean;
  reason: string;
  escalated: boolean;
}> {
  return request('/api/monitor/intraday', { method: 'POST', timeoutMs: 120_000 });
}

export async function triggerCollectAll(asOf?: string): Promise<{
  ok: boolean;
  results: Array<{ source_id: string; ok: boolean; rows?: number; error?: string }>;
}> {
  return request('/api/collect/all', {
    method: 'POST',
    body: JSON.stringify({ as_of: asOf }),
    timeoutMs: 180_000,
  });
}

export async function triggerKbIndex(force = false): Promise<{ ok: boolean; error?: string }> {
  return request('/api/kb/index', {
    method: 'POST',
    body: JSON.stringify({ force }),
    timeoutMs: 180_000,
  });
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

export async function fetchAnnotations(
  runId: string,
): Promise<{ annotations: Annotation[]; reviews: ReviewRecord[] }> {
  return request(`/api/investigations/${encodeURIComponent(runId)}/annotations`);
}

export async function addAnnotation(
  runId: string,
  payload: { target: Annotation['target']; target_id: string; text: string; author?: string },
): Promise<{ ok: boolean; annotation?: Annotation; error?: string }> {
  return request(`/api/investigations/${encodeURIComponent(runId)}/annotations`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function addReview(
  runId: string,
  payload: { decision: ReviewRecord['decision']; comment?: string; reviewer?: string },
): Promise<{ ok: boolean; review?: ReviewRecord; error?: string }> {
  return request(`/api/investigations/${encodeURIComponent(runId)}/review`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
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
  return request(`/api/upload/preview${q}`, { method: 'POST', body: fd, timeoutMs: 120_000 });
}

export async function commitUpload(payload: {
  upload_id: string;
  overrides?: Record<string, string>;
  as_of?: string;
}): Promise<{
  ok: boolean;
  persisted?: Array<{ series_id: string; db_rows: number }>;
  failures?: Array<{ series_id: string; reason: string }>;
  rows?: number;
  error?: string;
}> {
  return request('/api/upload/commit', {
    method: 'POST',
    body: JSON.stringify(payload),
    timeoutMs: 120_000,
  });
}

export interface SeriesMeta {
  series_id: string;
  name?: string;
  unit?: string;
  frequency?: string;
}

export async function fetchSeriesCatalog(): Promise<SeriesMeta[]> {
  const data = await request<{ series: SeriesMeta[] }>('/api/series/catalog');
  return data.series ?? [];
}

export interface SituationDimension {
  value?: number;
  weight?: number | null;
  name?: string;
}

export interface SituationCoverage {
  tier: 'official' | 'reference' | 'insufficient';
  dimsCovered: number;
  dimsTotal: number;
  ratio: number;
  alertEligible: boolean;
  ledgerEligible: boolean;
  label: string;
  gaps: Array<{ dimension: string; reason: string; action: 'collect' | 'upload' }>;
}

export interface SituationHorizons {
  h5: number | null;
  h10: number | null;
  h20: number | null;
}

export interface SituationActorSnapshot {
  run_id: string;
  as_of: string;
  stale: boolean;
  cards: Array<{
    role: string;
    display_name: string;
    horizon_days: number;
    risk_level: string;
    action_label_zh: string;
    action_rationale: string;
    headline: string;
  }>;
}

export interface SituationTodo {
  kind: 'review' | 'conflict' | 'data';
  title: string;
  detail: string;
  run_id?: string;
}

export interface SituationOverview {
  cfsi?: {
    cfsi?: number;
    level?: string;
    percentile?: number;
    tau?: number;
    dims?: Record<string, SituationDimension>;
    missing_dims?: string[];
    limitations?: string[];
  } | null;
  history?: { rows?: Array<Record<string, unknown>> };
  latest?: DecisionCard | null;
  investigations?: InvestigationSummary[];
  coverage?: SituationCoverage | null;
  horizons?: SituationHorizons;
  horizon_diagnostics?: unknown;
  actor_snapshot?: SituationActorSnapshot | null;
  todos?: SituationTodo[];
  snapshot?: { snapshot_id: string; as_of: string; derived_from: string };
  error?: string;
}

export async function fetchSituationOverview(asOf: string): Promise<SituationOverview> {
  return request(`/api/situation/overview?as_of=${encodeURIComponent(asOf)}`);
}

export type BrainstormRole = 'proposer' | 'challenger' | 'devils_advocate' | 'moderator';

export interface BrainstormMessageView {
  id: string;
  thread_id: string;
  role: BrainstormRole;
  source_session: string;
  content: string;
  level: 'hypothesis';
  evidence_uris: string[];
  created_at: string;
}

export interface BrainstormThreadView {
  id: string;
  topic: string;
  as_of: string;
  pit_strict: boolean;
  max_turns: number;
  max_tokens: number;
  turns: number;
  tokens_used: number;
  messages: BrainstormMessageView[];
  status: 'open' | 'closed';
}

/** 开启 Brainstorm 群聊线程。 */
export async function openBrainstormThread(input: {
  session_id: string;
  topic: string;
  max_turns?: number;
  max_tokens?: number;
}): Promise<{ thread: BrainstormThreadView }> {
  return request('/api/brainstorm/threads', { method: 'POST', body: JSON.stringify(input) });
}

/** 追加一条沙箱发言（level 恒为 hypothesis，绝不自动晋升）。 */
export async function postBrainstormMessage(
  threadId: string,
  input: {
    role: BrainstormRole;
    source_session: string;
    content: string;
    evidence_uris?: string[];
  },
): Promise<{ ok: boolean; message?: BrainstormMessageView; reason?: string }> {
  return request(`/api/brainstorm/threads/${encodeURIComponent(threadId)}/post`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

/** 半透膜晋升：把某条沙箱发言提为正式提案（进收件箱人审）。 */
export async function promoteBrainstormMessage(
  threadId: string,
  input: { message_id: string; role?: string },
): Promise<{ ok: boolean; proposal_id?: string; reason?: string }> {
  return request(`/api/brainstorm/threads/${encodeURIComponent(threadId)}/promote`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

// ---------------------------------------------------------------------------
// 研究：策略验证聚合
// ---------------------------------------------------------------------------

export interface ValidationMetric {
  key: string;
  label: string;
  value: number | null;
  ci_low: number | null;
  ci_high: number | null;
  p_value: number | null;
  n: number;
  unit: 'ratio' | 'count' | 'score' | 'days';
  significant: boolean | null;
  positives?: number;
  horizon?: number;
  note?: string | null;
}

export interface ValidationGroup {
  note?: string;
  metrics: ValidationMetric[];
}

export interface ResearchWarningPerformance {
  status: 'ok' | 'not_connected';
  reason: string | null;
  method?: string;
  model_version?: string;
  label_rule?: string;
  label_threshold?: number | null;
  eval_dates_used?: number;
  n_skipped?: number;
  metrics: ValidationMetric[];
  limitations?: string[];
}

export interface CrisisHorizon {
  h: number;
  dayOffset: number;
  level: string | null;
  reachedHigh: boolean | null;
}

export interface CrisisRow {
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

export interface ResearchValidation {
  generated_at: string;
  snapshot: { snapshot_id: string; as_of: string; derived_from: string };
  snapshot_hash: string;
  configuration: {
    sample_start: string | null;
    sample_end: string | null;
    eval_dates: string[];
    eval_date_count: number;
    horizons: number[];
    label_rule: string;
    threshold_rule: string;
    model_version: string;
    llm_version: string;
    cost_weights: Record<string, string>;
  };
  warning_performance: ResearchWarningPerformance;
  credibility: ValidationGroup;
  decision_value: ValidationGroup;
  crises: CrisisRow[];
  crisis_summary: {
    total: number;
    available: number;
    predicted_high: number;
    hits: number;
    hit_rate: number | null;
    hit_rate_ci: [number, number] | null;
    note: string;
  };
  baselines: Array<{
    group: string;
    arm: string;
    metric: string;
    value: number | null;
    ci_low: number | null;
    ci_high: number | null;
    p_value: number | null;
    n: number;
    note: string | null;
  }>;
  limitations: string[];
}

export async function fetchResearchValidation(asOf?: string): Promise<ResearchValidation> {
  const qs = asOf ? `?as_of=${encodeURIComponent(asOf)}` : '';
  return request(`/api/research/validation${qs}`, { timeoutMs: 180_000 });
}

export interface CrisisSeriesRow {
  as_of?: string;
  cfsi?: number;
  level?: string;
  tau?: number;
  [key: string]: unknown;
}

export interface CrisisSeriesResponse {
  campaign_id: string;
  title: string;
  as_of: string;
  window_start: string;
  window_end: string;
  rows: CrisisSeriesRow[];
  error?: string;
}

export async function fetchCrisisSeries(id: string): Promise<CrisisSeriesResponse> {
  return request(`/api/research/crisis/${encodeURIComponent(id)}/series`);
}
