import type { MarketColorConvention } from '@cbr-maw/contracts';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type Theme = 'dark' | 'light';
export type ThemePreference = Theme | 'system';
export type ChecklistTaskId = 'model' | 'data' | 'situation' | 'investigation' | 'shortcuts';

function systemTheme(): Theme {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return 'dark';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function initialTheme(): Theme {
  if (typeof document === 'undefined') return 'dark';
  const fromDom = document.documentElement.dataset.theme;
  if (fromDom === 'dark' || fromDom === 'light') return fromDom;
  return systemTheme();
}

export function applyTheme(theme: Theme) {
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.theme = theme;
  }
}

interface UiState {
  theme: Theme;
  themePreference: ThemePreference;
  setThemePreference: (pref: ThemePreference) => void;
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
  openWelcome: () => void;
  completeOnboarding: (opts: { mode: 'checklist' | 'tutorial' | 'skip' }) => void;
  checklistOpen: boolean;
  checklistCompleted: Partial<Record<ChecklistTaskId, boolean>>;
  checklistDismissed: boolean;
  markChecklistDone: (id: ChecklistTaskId) => void;
  dismissChecklist: () => void;
  resetChecklist: () => void;
  spotlightTaskId: ChecklistTaskId | null;
  spotlightStepIndex: number;
  focusChecklistTask: (id: ChecklistTaskId) => void;
  nextSpotlightStep: (totalSteps: number) => void;
  stopSpotlight: () => void;
  startTutorial: () => void;
  stopTutorial: () => void;
  scrollPositions: Record<string, number>;
  setScrollPosition: (key: string, top: number) => void;
}

export const useUiStore = create<UiState>()(
  persist(
    (set) => ({
      theme: initialTheme(),
      themePreference: 'system',
      setThemePreference: (pref) => {
        const theme = pref === 'system' ? systemTheme() : pref;
        applyTheme(theme);
        set({ theme, themePreference: pref });
      },
      toggleTheme: () =>
        set((s) => {
          const next: Theme = s.theme === 'dark' ? 'light' : 'dark';
          applyTheme(next);
          return { theme: next, themePreference: next };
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
      openWelcome: () => set({ welcomeOpen: true, spotlightTaskId: null, spotlightStepIndex: 0 }),
      completeOnboarding: ({ mode }) =>
        set({
          welcomeOpen: false,
          checklistOpen: mode !== 'skip',
          checklistDismissed: mode === 'skip',
        }),
      checklistOpen: false,
      checklistCompleted: {},
      checklistDismissed: false,
      markChecklistDone: (id) =>
        set((s) => {
          if (s.checklistCompleted[id]) return s;
          return { checklistCompleted: { ...s.checklistCompleted, [id]: true } };
        }),
      dismissChecklist: () =>
        set({
          checklistOpen: false,
          checklistDismissed: true,
          spotlightTaskId: null,
          spotlightStepIndex: 0,
        }),
      resetChecklist: () =>
        set({
          checklistOpen: true,
          checklistDismissed: false,
          checklistCompleted: {},
          spotlightTaskId: null,
          spotlightStepIndex: 0,
        }),
      spotlightTaskId: null,
      spotlightStepIndex: 0,
      focusChecklistTask: (id) => set({ spotlightTaskId: id, spotlightStepIndex: 0 }),
      nextSpotlightStep: (totalSteps) =>
        set((s) => {
          const next = s.spotlightStepIndex + 1;
          if (next >= totalSteps) {
            return { spotlightTaskId: null, spotlightStepIndex: 0 };
          }
          return { spotlightStepIndex: next };
        }),
      stopSpotlight: () => set({ spotlightTaskId: null, spotlightStepIndex: 0 }),
      startTutorial: () =>
        set({
          checklistOpen: true,
          checklistDismissed: false,
          checklistCompleted: {},
          spotlightTaskId: null,
          spotlightStepIndex: 0,
        }),
      stopTutorial: () => set({ spotlightTaskId: null, spotlightStepIndex: 0 }),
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
        themePreference: s.themePreference,
        colorConvention: s.colorConvention,
        sidebarCollapsed: s.sidebarCollapsed,
        aiDockOpen: s.aiDockOpen,
        processDrawerOpen: s.processDrawerOpen,
        welcomeOpen: s.welcomeOpen,
        checklistOpen: s.checklistOpen,
        checklistCompleted: s.checklistCompleted,
        checklistDismissed: s.checklistDismissed,
        scrollPositions: s.scrollPositions,
      }),
      onRehydrateStorage: () => (state) => {
        if (state?.theme) applyTheme(state.theme);
      },
    },
  ),
);
