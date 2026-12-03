import { create } from 'zustand';
import { readActiveAgentSession, writeActiveAgentSession } from '../lib/agentSession';

/**
 * 当前会话的唯一真源。
 *
 * 左侧会话栏、侧舱与全屏工作台都从这里读写：任一处切换会话，其余两处立即跟随，
 * localStorage 只作为刷新后的恢复点。
 */
interface AgentSessionState {
  activeSessionId: string | null;
  setActiveSessionId: (id: string | null) => void;
}

export const useAgentSessionStore = create<AgentSessionState>((set) => ({
  activeSessionId: readActiveAgentSession(),
  setActiveSessionId: (id) => {
    writeActiveAgentSession(id);
    set({ activeSessionId: id });
  },
}));
