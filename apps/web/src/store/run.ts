import type { RunEvent } from '@cbr-maw/contracts';
import { create } from 'zustand';

/**
 * 流式运行状态。SSE 每个 token 都会回调，若逐个 setState 会复制整个数组，
 * 长对话下是 O(n²)。这里用 rAF 合并：一帧内只落一次状态。
 */

export interface ChatTurn {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  surfaceId?: string;
}

const raf: (cb: () => void) => number =
  typeof requestAnimationFrame === 'function'
    ? requestAnimationFrame
    : (cb) => setTimeout(cb, 16) as unknown as number;

interface RunState {
  isRunning: boolean;
  setIsRunning: (v: boolean) => void;
  runEvents: RunEvent[];
  pushRunEvent: (ev: RunEvent) => void;
  setRunEvents: (events: RunEvent[]) => void;
  clearRunEvents: () => void;

  chatTurns: ChatTurn[];
  addChatTurn: (t: ChatTurn) => void;
  appendToLastAssistant: (delta: string, surfaceId?: string) => void;
  /** 流结束时调用，确保最后一帧增量已落盘。 */
  flushChat: () => void;
  clearChat: () => void;
}

export const useRunStore = create<RunState>((set, get) => {
  let pendingText = '';
  let pendingSurface: string | undefined;
  let chatRaf = 0;

  let pendingEvents: RunEvent[] = [];
  let eventsRaf = 0;

  const flushChat = () => {
    chatRaf = 0;
    if (!pendingText && !pendingSurface) return;
    const delta = pendingText;
    const surfaceId = pendingSurface;
    pendingText = '';
    pendingSurface = undefined;
    set((s) => {
      const turns = s.chatTurns;
      const last = turns[turns.length - 1];
      if (!last || last.role !== 'assistant') return s;
      const next = turns.slice();
      next[turns.length - 1] = {
        ...last,
        content: last.content + delta,
        surfaceId: surfaceId ?? last.surfaceId,
      };
      return { chatTurns: next };
    });
  };

  const flushEvents = () => {
    eventsRaf = 0;
    if (pendingEvents.length === 0) return;
    const batch = pendingEvents;
    pendingEvents = [];
    set((s) => ({ runEvents: s.runEvents.concat(batch) }));
  };

  return {
    isRunning: false,
    setIsRunning: (isRunning) => set({ isRunning }),

    runEvents: [],
    pushRunEvent: (ev) => {
      pendingEvents.push(ev);
      if (!eventsRaf) eventsRaf = raf(flushEvents);
    },
    setRunEvents: (events) => {
      pendingEvents = [];
      set({ runEvents: events });
    },
    clearRunEvents: () => {
      pendingEvents = [];
      set({ runEvents: [] });
    },

    chatTurns: [],
    addChatTurn: (t) => set((s) => ({ chatTurns: s.chatTurns.concat(t) })),
    appendToLastAssistant: (delta, surfaceId) => {
      pendingText += delta;
      if (surfaceId) pendingSurface = surfaceId;
      if (!chatRaf) chatRaf = raf(flushChat);
    },
    flushChat,
    clearChat: () => {
      pendingText = '';
      pendingSurface = undefined;
      set({ chatTurns: [] });
    },
  };
});
