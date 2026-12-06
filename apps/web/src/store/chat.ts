import { useA2uiStore } from '@cbr-maw/a2ui-react';
import type {
  AgentMessage,
  AgentMessagePart,
  DecisionCard,
  PendingAction,
  StageSnapshot,
  ViewContext,
} from '@cbr-maw/contracts';
import { create } from 'zustand';
import { appendDelta, setStepDuration, upsertToolPart } from '../features/ai/messageParts';
import { useRunStore } from './run';
import {
  type AgentRunSnapshot,
  branchAgentSession,
  type ChatRetryProgress,
  fetchAgentRuns,
  fetchAgentSession,
  stopAgentSession,
  streamAgentChat,
  streamAgentInvestigation,
} from '../lib/api';

/**
 * 会话级对话运行时。
 *
 * 流式过程存放在按 `sessionId` 切片的全局 store 里，而不是组件 state：
 * 切会话、切侧舱/全屏、甚至组件卸载都不会中断写入；回到该会话时直接读回同一切片。
 * 服务端 run 与连接解耦，刷新后通过 `fetchAgentRuns` 接管快照。
 */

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
  /** 本进程是否有活跃 SSE 在写；为 false 且 running 时需要轮询快照。 */
  attached: boolean;
  runId: string | null;
  assistantId: string | null;
  /** 乐观插入的用户消息临时 id，首帧会话事件到达后替换成服务端 id。 */
  optimisticUserId: string | null;
  parts: AgentMessagePart[];
  content: string;
  phase: ChatPhase;
  statusText: string;
  retry: ChatRetryProgress | null;
  error: string | null;
  draft: string;
  stopReason: 'done' | 'stopped' | 'failed';
  /** 最近一次收到真实流事件的时间；用于自动判定连接是否已静默失效。 */
  lastEventAt: number;
  /** 当前挂起、等待人工点击的页面动作。 */
  pendingAction: PendingAction | null;
}

export interface ChatRequestContext {
  contextCard?: DecisionCard | null;
  asOf?: string;
  pageContext?: { space: string; title: string; facts: Array<{ label: string; value: string }> };
  viewContext?: ViewContext;
}

interface ChatState {
  slices: Record<string, ChatSlice>;
  ensure: (id: string) => ChatSlice;
  setDraft: (id: string, text: string) => void;
  load: (id: string) => Promise<void>;
  syncRun: (id: string) => Promise<void>;
  send: (id: string, text: string, ctx: ChatRequestContext) => Promise<void>;
  /** 页面按钮触发协同研判：同一会话内新增隐藏 run，过程实时进入研判块。 */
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

const controllers = new Map<string, AbortController>();

type InvestigationPart = Extract<AgentMessagePart, { type: 'investigation' }>;

function emptyInvestigationBlock(): InvestigationPart {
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

function mergeSnapshot(list: StageSnapshot[], snap: StageSnapshot): StageSnapshot[] {
  const next = [...list];
  const index = next.findIndex((item) => item.stage === snap.stage);
  if (index >= 0) next[index] = snap;
  else next.push(snap);
  return next;
}

function blank(sessionId: string): ChatSlice {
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

function localId(prefix: string) {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function dedupe(list: AgentMessage[]): AgentMessage[] {
  const seen = new Set<string>();
  const out: AgentMessage[] = [];
  for (const message of list) {
    if (seen.has(message.id)) continue;
    seen.add(message.id);
    out.push(message);
  }
  return out;
}

export const useChatStore = create<ChatState>((set, get) => {
  const update = (id: string, patch: (slice: ChatSlice) => Partial<ChatSlice>) =>
    set((state) => {
      const current = state.slices[id] ?? blank(id);
      return { slices: { ...state.slices, [id]: { ...current, ...patch(current) } } };
    });

  const ensure = (id: string) => {
    const existing = get().slices[id];
    if (existing) return existing;
    const slice = blank(id);
    set((state) => ({ slices: { ...state.slices, [id]: slice } }));
    return slice;
  };

  /** 收到任意真实流事件即证明连接仍有效，同时刷新静默看门狗计时。 */
  const touch = () => ({ attached: true as const, lastEventAt: Date.now() });

  const reconcile = async (id: string, checkRun = false) => {
    // 流可能只是静默失效，而服务端 run 仍在跑：此时切回快照继续，而不是判定为停止。
    if (checkRun) {
      try {
        const list = await fetchAgentRuns(id);
        const run = list.find((item) => item.session_id === id);
        if (run) {
          adoptRun(id, run);
          return;
        }
      } catch {
        /* 查询失败时继续走终态收敛 */
      }
    }
    try {
      const detail = await fetchAgentSession(id);
      update(id, () => ({ messages: detail.messages, versions: detail.versions, loaded: true }));
    } catch {
      /* 拉取失败时保留本地流式内容，下一次进入会话会再同步 */
    }
    update(id, () => ({
      running: false,
      attached: false,
      parts: [],
      content: '',
      phase: 'idle',
      statusText: '',
      retry: null,
      optimisticUserId: null,
      assistantId: null,
      runId: null,
      stopReason: 'done',
      pendingAction: null,
    }));
  };

  /** 用服务端快照接管活动 run；只有确认无本地流时才由调用方使用。 */
  const adoptRun = (id: string, run: AgentRunSnapshot) =>
    update(id, (current) => ({
      running: true,
      attached: false,
      runId: run.run_id,
      assistantId: run.assistant_id,
      parts: run.parts ?? [],
      content: run.content ?? '',
      phase: run.phase as ChatPhase,
      statusText: run.status_text || '思考中',
      retry: run.retry ?? null,
      error: run.error ?? null,
      lastEventAt: Date.now(),
      pendingAction: run.pending_action ?? null,
      messages: dedupe([...current.messages, run.user_message]),
      optimisticUserId: null,
    }));

  const run = async (
    id: string,
    text: string,
    ctx: ChatRequestContext,
    mode: 'send' | 'edit' | 'regen',
    ids?: { userId?: string; assistantId?: string },
  ) => {
    const slice = ensure(id);
    if (slice.running) return;

    const optimisticUser: AgentMessage = {
      id: localId('u'),
      session_id: id,
      role: 'user',
      content: text,
      created_at: new Date().toISOString(),
      citations: [],
      tools: [],
      surface_ids: [],
      parts: [],
      parent_id: null,
      stop_reason: 'done',
    };

    update(id, (current) => {
      if (mode === 'regen' && ids?.assistantId) {
        const index = current.messages.findIndex((m) => m.id === ids.assistantId);
        return {
          messages: index >= 0 ? current.messages.slice(0, index) : current.messages,
          optimisticUserId: null,
        };
      }
      if (mode === 'edit' && ids?.userId) {
        const index = current.messages.findIndex((m) => m.id === ids.userId);
        const head = index >= 0 ? current.messages.slice(0, index) : current.messages;
        return {
          messages: [...head, optimisticUser],
          optimisticUserId: optimisticUser.id,
        };
      }
      return {
        messages: [...current.messages, optimisticUser],
        optimisticUserId: optimisticUser.id,
      };
    });
    update(id, () => ({
      running: true,
      attached: true,
      phase: 'thinking',
      statusText: mode === 'regen' ? '重新生成' : '思考中',
      retry: null,
      error: null,
      parts: [],
      content: '',
      assistantId: null,
      runId: null,
      stopReason: 'done',
      lastEventAt: Date.now(),
    }));

    const controller = new AbortController();
    controllers.set(id, controller);

    const history = get()
      .slices[id].messages.filter((m) => m.content.trim())
      .map((m) => ({ role: m.role, content: m.content }));

    try {
      await streamAgentChat({
        sessionId: id,
        question: text,
        contextCard: ctx.contextCard,
        asOf: ctx.asOf,
        pageContext: ctx.pageContext,
        viewContext: ctx.viewContext,
        history,
        editOf: mode === 'edit' ? ids?.userId : undefined,
        regenerateOf: mode === 'regen' ? ids?.assistantId : undefined,
        signal: controller.signal,
        onSession: (event) => {
          update(id, (current) => {
            const temp = current.optimisticUserId;
            const messages = temp
              ? current.messages.map((m) => (m.id === temp ? event.user_message : m))
              : dedupe([...current.messages, event.user_message]);
            return {
              ...touch(),
              messages: dedupe(messages),
              optimisticUserId: null,
              runId: event.run_id,
              assistantId: event.assistant_id,
            };
          });
        },
        onPhase: (phase, statusText) =>
          update(id, () => ({ ...touch(), phase: phase as ChatPhase, statusText })),
        onStepStart: (step) =>
          update(id, (current) => ({
            ...touch(),
            parts: [...current.parts, { type: 'step-start', step }],
          })),
        onStepEnd: (step, durationMs) =>
          update(id, (current) => ({
            ...touch(),
            parts: setStepDuration(current.parts, step, durationMs),
          })),
        onTool: (trace, step) =>
          update(id, (current) => ({ ...touch(), parts: upsertToolPart(current.parts, trace, step) })),
        onDelta: (delta, step) =>
          update(id, (current) => ({
            ...touch(),
            parts: appendDelta(current.parts, 'text', delta, step),
            content: current.content + delta,
          })),
        onReasoning: (delta, step) =>
          update(id, (current) => ({
            ...touch(),
            parts: appendDelta(current.parts, 'reasoning', delta, step),
          })),
        onRetry: (progress) =>
          update(id, () => ({
            ...touch(),
            retry: progress,
            phase: progress ? 'retry' : 'thinking',
            statusText: progress ? `重试中，第 ${progress.attempt}/${progress.max_attempts} 次` : '思考中',
          })),
        onA2ui: (message) => useA2uiStore.getState().applyMessage(message),
        onActionRequest: (pending) =>
          update(id, () => ({
            ...touch(),
            pendingAction: pending,
            phase: 'waiting',
            statusText: '等待确认',
          })),
        onActionResolved: (event) =>
          update(id, (current) => ({
            ...touch(),
            pendingAction:
              current.pendingAction?.request_id === event.request_id ? null : current.pendingAction,
            phase: 'thinking',
            statusText: '继续生成',
          })),
        onDone: () => void reconcile(id),
        onStopped: () => void reconcile(id),
        onError: (message) => {
          update(id, () => ({ error: message }));
          void reconcile(id);
        },
      });

      // 流在没有终态事件时结束（连接被中断等）：以服务端快照为准收敛，避免永远停在“生成中”。
      if (get().slices[id]?.running) {
        update(id, () => ({ attached: false }));
        await get().syncRun(id);
      }
    } catch {
      if (controller.signal.aborted) {
        await reconcile(id);
      } else {
        // 网络中断不等同于运行失败：先看服务端是否仍在跑，能接续就继续接续。
        await reconcile(id, true);
      }
    } finally {
      controllers.delete(id);
    }
  };

  return {
    slices: {},
    ensure,
    setDraft: (id, text) => update(id, () => ({ draft: text })),
    clearError: (id) => update(id, () => ({ error: null })),
    load: async (id) => {
      const current = get().slices[id] ?? ensure(id);
      try {
        const detail = await fetchAgentSession(id);
        update(id, () =>
          current.attached
            ? { versions: detail.versions, loaded: true }
            : { messages: detail.messages, versions: detail.versions, loaded: true },
        );
      } catch {
        update(id, () => ({ loaded: true }));
      }
      // 刷新后/切回后接管仍在服务端运行的 run。
      await get().syncRun(id);
    },
    syncRun: async (id) => {
      const slice = get().slices[id];
      // 本进程有活跃 SSE 且最近仍有事件时以流为准；静默超过 8s 视为失效，改用快照 + 轮询。
      const fresh = slice?.attached && slice.running && Date.now() - (slice.lastEventAt || 0) < 8_000;
      if (fresh) return;
      let run: AgentRunSnapshot | undefined;
      try {
        const list = await fetchAgentRuns(id);
        run = list.find((item) => item.session_id === id);
      } catch {
        return;
      }
      if (!run) {
        if (get().slices[id]?.running) await reconcile(id);
        return;
      }
      adoptRun(id, run);
    },
    send: (id, text, ctx) => run(id, text.trim(), ctx, 'send'),
    startInvestigation: async (id, params) => {
      const slice = get().slices[id] ?? ensure(id);
      if (slice.running) return;
      // 画布与对话共享同一事件源：run store 同步接收阶段快照与角色增量。
      const runStore = useRunStore.getState();
      runStore.clearRunEvents();
      runStore.setIsRunning(true);
      update(id, () => ({
        running: true,
        attached: true,
        phase: 'tool',
        statusText: '协同研判中',
        parts: [],
        content: '',
        retry: null,
        error: null,
        assistantId: null,
        runId: null,
        stopReason: 'done',
        lastEventAt: Date.now(),
      }));

      const withBlock = (fn: (block: InvestigationPart) => InvestigationPart) =>
        update(id, (current) => {
          const parts = [...current.parts];
          const index = parts.findIndex((part) => part.type === 'investigation');
          const base =
            index >= 0 && parts[index]?.type === 'investigation'
              ? (parts[index] as InvestigationPart)
              : emptyInvestigationBlock();
          const next = fn({ ...base, snapshots: [...base.snapshots], streams: [...base.streams] });
          if (index >= 0) parts[index] = next;
          else parts.push(next);
          return { ...touch(), parts };
        });

      const controller = new AbortController();
      controllers.set(id, controller);
      try {
        await streamAgentInvestigation({
          sessionId: id,
          asOf: params.asOf,
          mode: params.mode,
          weakEvidence: params.weakEvidence,
          signal: controller.signal,
          onSession: (event) =>
            update(id, (current) => ({
              ...touch(),
              runId: event.run_id,
              assistantId: event.assistant_id,
              // 隐藏指令只用于回溯，不进入可见消息流。
              messages: event.user_message.hidden_user
                ? current.messages
                : dedupe([...current.messages, event.user_message]),
            })),
          onStart: () => withBlock((block) => ({ ...block, status: 'running' })),
          onEvent: (ev) => useRunStore.getState().pushRunEvent(ev),
          onSnapshot: (snap) => {
            withBlock((block) => ({
              ...block,
              run_id: snap.run_id,
              status: 'running',
              snapshots: mergeSnapshot(block.snapshots, snap),
            }));
            useRunStore.getState().pushSnapshot(snap);
            update(id, () => ({ ...touch(), statusText: `${snap.stage} · ${snap.summary ?? '进行中'}` }));
          },
          onRoleStream: (ev) => {
            withBlock((block) => {
              const streams = block.streams.map((item) => ({ ...item }));
              const index = streams.findIndex((item) => item.role === ev.role && item.field === ev.field);
              if (index >= 0) streams[index].text += ev.delta;
              else streams.push({ role: ev.role, field: ev.field, text: ev.delta });
              return { ...block, streams };
            });
            useRunStore.getState().pushRoleStream(ev);
          },
          onBlockDone: ({ card, status, runId }) => {
            withBlock((block) => ({
              ...block,
              run_id: runId || block.run_id,
              card,
              status: status === 'stopped' ? 'stopped' : status === 'failed' ? 'failed' : 'done',
            }));
            update(id, () => ({
              ...touch(),
              phase: status === 'done' ? 'answering' : 'stopped',
              statusText: status === 'done' ? '研判完成' : '已停止',
            }));
          },
          onFinished: (payload) => {
            update(id, (current) => ({
              ...touch(),
              messages: payload.message
                ? dedupe([...current.messages, payload.message])
                : current.messages,
            }));
          },
          onStopped: () => update(id, () => ({ ...touch(), phase: 'stopped' })),
          onError: (message) => update(id, () => ({ ...touch(), error: message })),
        });
      } catch (err) {
        if (!controller.signal.aborted) {
          update(id, () => ({ error: err instanceof Error ? err.message : String(err) }));
        }
      } finally {
        controllers.delete(id);
        useRunStore.getState().setIsRunning(false);
        update(id, (current) => ({
          running: false,
          attached: false,
          phase: current.error ? 'failed' : 'idle',
          statusText: '',
          stopReason: current.error ? 'failed' : 'done',
        }));
        try {
          const detail = await fetchAgentSession(id);
          update(id, () => ({ messages: detail.messages, versions: detail.versions, loaded: true }));
        } catch {
          /* 保留本地流式内容，下次进入会话再同步 */
        }
      }
    },
    editUser: (id, userId, text, ctx) => run(id, text.trim(), ctx, 'edit', { userId }),
    regenerate: (id, assistantId, ctx) => run(id, '', ctx, 'regen', { assistantId }),
    stop: async (id) => {
      // 让服务端主动停止并落盘部分内容；SSE 收到 stopped 后自行收敛。
      await stopAgentSession(id).catch(() => undefined);
    },
    switchVersion: async (id, messageId) => {
      const res = await branchAgentSession(id, messageId);
      update(id, () => ({ messages: res.messages, versions: res.versions }));
    },
    appendNote: (id, content) =>
      update(id, (current) => ({
        messages: [
          ...current.messages,
          {
            id: localId('note'),
            session_id: id,
            role: 'assistant',
            content,
            created_at: new Date().toISOString(),
            citations: [],
            tools: [],
            surface_ids: [],
            parts: [],
            parent_id: null,
            stop_reason: 'done',
          },
        ],
      })),
    setPendingAction: (id, pendingAction) => update(id, () => ({ pendingAction })),
  };
});

/**
 * 静默看门狗：SSE 超过 8s 没有任何真实事件即视为连接失效，切回轮询接管。
 * 服务端 run 与连接解耦，所以「连接静默」不等于「运行停止」：轮询会继续接续，
 * 一旦流重新送来事件，事件回调会把 attached 重新置真并停止轮询。
 */
if (typeof window !== 'undefined') {
  const IDLE_MS = 8_000;
  const timer = window.setInterval(() => {
    const { slices } = useChatStore.getState();
    const now = Date.now();
    const patches: Record<string, ChatSlice> = {};
    let changed = false;
    for (const [id, slice] of Object.entries(slices)) {
      if (
        slice.running &&
        slice.attached &&
        !slice.pendingAction &&
        now - (slice.lastEventAt || 0) > IDLE_MS
      ) {
        patches[id] = { ...slice, attached: false };
        changed = true;
      }
    }
    if (changed) useChatStore.setState((state) => ({ slices: { ...state.slices, ...patches } }));
  }, 1_500);
  const guard = window as unknown as { __cbrChatWatchdog?: number };
  if (guard.__cbrChatWatchdog) window.clearInterval(guard.__cbrChatWatchdog);
  guard.__cbrChatWatchdog = timer;
}

/** 订阅某个会话的切片（未初始化时返回稳定的空切片）。 */
export function useChatSlice(sessionId: string | null): ChatSlice | null {
  return useChatStore((state) => (sessionId ? (state.slices[sessionId] ?? null) : null));
}
