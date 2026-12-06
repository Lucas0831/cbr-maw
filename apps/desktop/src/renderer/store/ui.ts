import type { MarketColorConvention } from '@cbr-maw/contracts';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type Theme = 'dark' | 'light';

export const TUTORIAL_STEP_COUNT = 8;

function initialTheme(): Theme {
  if (typeof document === 'undefined') return 'dark';
  const fromDom = document.documentElement.dataset.theme;
  if (fromDom === 'dark' || fromDom === 'light') return fromDom;
  return 'dark';
}

export function applyTheme(theme: Theme) {
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.theme = theme;
  }
}

interface UiState {
  theme: Theme;
  toggleTheme: () => void;
  colorConvention: MarketColorConvention;
  setColorConvention: (c: MarketColorConvention) => void;
  sidebarCollapsed: boolean;
  setSidebarCollapsed: (v: boolean) => void;
  cmdkOpen: boolean;
  setCmdkOpen: (v: boolean) => void;
  aiDockOpen: boolean;
  setAiDockOpen: (v: boolean) => void;
  processDrawerOpen: boolean;
  setProcessDrawerOpen: (v: boolean) => void;
  welcomeOpen: boolean;
  setWelcomeOpen: (v: boolean) => void;
  completeOnboarding: (opts: { mode: 'tutorial' | 'skip' }) => void;
  tutorialMode: 'full' | 'light';
  tutorialDone: boolean;
  tutorialActive: boolean;
  tutorialStep: number;
  startTutorial: () => void;
  nextTutorialStep: () => void;
  prevTutorialStep: () => void;
  stopTutorial: () => void;
  scrollPositions: Record<string, number>;
  setScrollPosition: (key: string, top: number) => void;
}

export const useUiStore = create<UiState>()(
  persist(
    (set) => ({
      theme: initialTheme(),
      toggleTheme: () =>
        set((s) => {
          const next: Theme = s.theme === 'dark' ? 'light' : 'dark';
          applyTheme(next);
          return { theme: next };
        }),
      colorConvention: 'cn',
      setColorConvention: (colorConvention) => set({ colorConvention }),
      sidebarCollapsed: false,
      setSidebarCollapsed: (sidebarCollapsed) => set({ sidebarCollapsed }),
      cmdkOpen: false,
      setCmdkOpen: (cmdkOpen) => set({ cmdkOpen }),
      aiDockOpen: true,
      setAiDockOpen: (aiDockOpen) => set({ aiDockOpen }),
      processDrawerOpen: true,
      setProcessDrawerOpen: (processDrawerOpen) => set({ processDrawerOpen }),
      welcomeOpen: true,
      setWelcomeOpen: (welcomeOpen) => set({ welcomeOpen }),
      completeOnboarding: () => set({ welcomeOpen: false, tutorialMode: 'light' }),
      tutorialMode: 'light',
      tutorialDone: false,
      tutorialActive: false,
      tutorialStep: 0,
      startTutorial: () => set({ tutorialActive: true, tutorialStep: 0 }),
      nextTutorialStep: () =>
        set((s) => {
          const next = s.tutorialStep + 1;
          if (next >= TUTORIAL_STEP_COUNT) {
            return { tutorialActive: false, tutorialStep: 0, tutorialDone: true };
          }
          return { tutorialStep: next };
        }),
      prevTutorialStep: () => set((s) => ({ tutorialStep: Math.max(0, s.tutorialStep - 1) })),
      stopTutorial: () => set({ tutorialActive: false, tutorialStep: 0, tutorialDone: true }),
      scrollPositions: {},
      setScrollPosition: (key, top) =>
        set((s) => {
          if (!Number.isFinite(top)) return s;
          const rounded = Math.max(0, Math.round(top));
          if (s.scrollPositions[key] === rounded) return s;
          return { scrollPositions: { ...s.scrollPositions, [key]: rounded } };
        }),
    }),
    {
      name: 'cbr_ui_prefs_v1',
      partialize: (s) => ({
        theme: s.theme,
        colorConvention: s.colorConvention,
        sidebarCollapsed: s.sidebarCollapsed,
        aiDockOpen: s.aiDockOpen,
        processDrawerOpen: s.processDrawerOpen,
        welcomeOpen: s.welcomeOpen,
        tutorialMode: s.tutorialMode,
        tutorialDone: s.tutorialDone,
        scrollPositions: s.scrollPositions,
      }),
      onRehydrateStorage: () => (state) => {
        if (state?.theme) applyTheme(state.theme);
      },
    },
  ),
);
