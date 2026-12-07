import type {
  AgentMessage,
  AgentMessagePart,
  DecisionCard,
  PendingAction,
  StageSnapshot,
  ViewContext,
} from '@cbr-maw/contracts';
import type { ChatRetryProgress } from '../lib/types';

export type ChatPhase =
  | 'idle'
  | 'thinking'
  | 'tool'
  | 'answering'
  | 'retry'
  | 'waiting'
  | 'done'
  | 'stopped'
  | 'failed';

export interface ChatSlice {
  sessionId: string;
  messages: AgentMessage[];
  versions: Record<string, string[]>;
  loaded: boolean;
  running: boolean;
  attached: boolean;
  runId: string | null;
  assistantId: string | null;
  optimisticUserId: string | null;
  parts: AgentMessagePart[];
  content: string;
  phase: ChatPhase;
  statusText: string;
  retry: ChatRetryProgress | null;
  error: string | null;
  draft: string;
  stopReason: 'done' | 'stopped' | 'failed';
  lastEventAt: number;
  pendingAction: PendingAction | null;
}

export interface ChatRequestContext {
  contextCard?: DecisionCard | null;
  asOf?: string;
  pageContext?: { space: string; title: string; facts: Array<{ label: string; value: string }> };
  viewContext?: ViewContext;
}

export interface ChatState {
  slices: Record<string, ChatSlice>;
  ensure: (id: string) => ChatSlice;
  setDraft: (id: string, text: string) => void;
  load: (id: string) => Promise<void>;
  syncRun: (id: string) => Promise<void>;
  send: (id: string, text: string, ctx: ChatRequestContext) => Promise<void>;
  startInvestigation: (
    id: string,
    params: { asOf: string; mode: string; weakEvidence?: boolean },
  ) => Promise<void>;
  editUser: (id: string, userId: string, text: string, ctx: ChatRequestContext) => Promise<void>;
  regenerate: (id: string, assistantId: string, ctx: ChatRequestContext) => Promise<void>;
  stop: (id: string) => Promise<void>;
  switchVersion: (id: string, messageId: string) => Promise<void>;
  clearError: (id: string) => void;
  appendNote: (id: string, content: string) => void;
  setPendingAction: (id: string, pending: PendingAction | null) => void;
}

export type InvestigationPart = Extract<AgentMessagePart, { type: 'investigation' }>;

export function emptyInvestigationBlock(): InvestigationPart {
  return {
    type: 'investigation',
    step: 0,
    run_id: '',
    status: 'running',
    snapshots: [],
    streams: [],
    card: null,
  };
}

export function mergeSnapshot(list: StageSnapshot[], snap: StageSnapshot): StageSnapshot[] {
  const next = [...list];
  const index = next.findIndex((item) => item.stage === snap.stage);
  if (index >= 0) next[index] = snap;
  else next.push(snap);
  return next;
}

export function blankChatSlice(sessionId: string): ChatSlice {
  return {
    sessionId,
    messages: [],
    versions: {},
    loaded: false,
    running: false,
    attached: false,
    runId: null,
    assistantId: null,
    optimisticUserId: null,
    parts: [],
    content: '',
    phase: 'idle',
    statusText: '',
    retry: null,
    error: null,
    draft: '',
    stopReason: 'done',
    lastEventAt: 0,
    pendingAction: null,
  };
}
