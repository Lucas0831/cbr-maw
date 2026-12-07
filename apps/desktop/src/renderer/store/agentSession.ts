import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { useCaseStore } from './case';
import { useRunStore } from './run';

interface AgentSessionState {
  activeSessionId: string | null;
  setActiveSessionId: (id: string | null) => void;
}

function bindSessionScopedStores(id: string | null) {
  useCaseStore.getState().bindSession(id);
  useRunStore.getState().bindSession(id);
}

export const useAgentSessionStore = create<AgentSessionState>()(
  persist(
    (set) => ({
      activeSessionId: null,
      setActiveSessionId: (id) => {
        bindSessionScopedStores(id);
        set({ activeSessionId: id });
      },
    }),
    {
      name: 'cbr_active_agent_session',
      partialize: (s) => ({ activeSessionId: s.activeSessionId }),
      onRehydrateStorage: () => (state) => {
        bindSessionScopedStores(state?.activeSessionId ?? null);
      },
    },
  ),
);
