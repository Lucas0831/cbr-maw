import { create } from 'zustand';
import type {
  AnalysisMode,
  CampaignMeta,
  DecisionCard,
  EvidenceItem,
  MarketColorConvention,
  RunEvent,
} from '@cbr-maw/contracts';

export type SpaceId = 'monitor' | 'investigation' | 'situation' | 'library' | 'experiments' | 'settings';

export interface ChatTurn {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  surfaceId?: string;
}

interface AppState {
  space: SpaceId;
  setSpace: (s: SpaceId) => void;
  theme: 'dark' | 'light';
  toggleTheme: () => void;
  colorConvention: MarketColorConvention;
  setColorConvention: (c: MarketColorConvention) => void;
  sidebarCollapsed: boolean;
  setSidebarCollapsed: (v: boolean) => void;
  cmdkOpen: boolean;
  setCmdkOpen: (v: boolean) => void;

  // 首次启动欢迎页与新手引导
  welcomeOpen: boolean;
  setWelcomeOpen: (v: boolean) => void;
  /** 完成首次引导：mode=tutorial 表示走了全仿真，skip 表示直接开始。 */
  completeOnboarding: (opts: { mode: 'tutorial' | 'skip' }) => void;
  /** 是否已经历过首次全仿真（之后只提供轻量指引）。 */
  tutorialMode: 'full' | 'light';
  onboardingOpen: boolean;
  setOnboardingOpen: (v: boolean) => void;
  tutorialActive: boolean;
  tutorialStep: number;
  startTutorial: () => void;
  nextTutorialStep: () => void;
  stopTutorial: () => void;

  // 研判上下文
  runMode: 'campaign' | 'live';
  setRunMode: (m: 'campaign' | 'live') => void;
  analysisMode: AnalysisMode;
  setAnalysisMode: (m: AnalysisMode) => void;
  activeCampaign: CampaignMeta | null;
  setActiveCampaign: (c: CampaignMeta | null) => void;
  asOf: string;
  setAsOf: (d: string) => void;

  // 实时运行与决策卡
  isRunning: boolean;
  setIsRunning: (v: boolean) => void;
  runEvents: RunEvent[];
  pushRunEvent: (ev: RunEvent) => void;
  clearRunEvents: () => void;
  currentCard: DecisionCard | null;
  setCurrentCard: (c: DecisionCard | null) => void;
  inspectedEvidence: EvidenceItem | null;
  setInspectedEvidence: (e: EvidenceItem | null) => void;

  // 对话流
  chatTurns: ChatTurn[];
  addChatTurn: (t: ChatTurn) => void;
  appendToLastAssistant: (delta: string, surfaceId?: string) => void;
  clearChat: () => void;
}

export const useAppStore = create<AppState>((set) => ({
  space: 'monitor',
  setSpace: (space) => set({ space }),
  theme: 'light',
  toggleTheme: () =>
    set((s) => {
      const next = s.theme === 'dark' ? 'light' : 'dark';
      document.documentElement.dataset.theme = next;
      return { theme: next };
    }),
  colorConvention: 'cn',
  setColorConvention: (colorConvention) => set({ colorConvention }),
  sidebarCollapsed: false,
  setSidebarCollapsed: (sidebarCollapsed) => set({ sidebarCollapsed }),
  cmdkOpen: false,
  setCmdkOpen: (cmdkOpen) => set({ cmdkOpen }),

  welcomeOpen: !localStorage.getItem('cbr_onboarded'),
  setWelcomeOpen: (welcomeOpen) => set({ welcomeOpen }),
  completeOnboarding: ({ mode }) => {
    localStorage.setItem('cbr_onboarded', '1');
    // 全仿真只在第一次可用；之后重看为轻量指引。
    localStorage.setItem('cbr_tutorial_mode', mode === 'tutorial' ? 'light' : 'light');
    set({ welcomeOpen: false, tutorialMode: 'light' });
  },
  tutorialMode: (localStorage.getItem('cbr_tutorial_mode') as 'full' | 'light' | null) ?? 'full',
  onboardingOpen: false,
  setOnboardingOpen: (onboardingOpen) => {
    if (!onboardingOpen) localStorage.setItem('cbr_onboarded', '1');
    set({ onboardingOpen });
  },
  tutorialActive: false,
  tutorialStep: 0,
  startTutorial: () => set({ tutorialActive: true, tutorialStep: 0, space: 'investigation' }),
  nextTutorialStep: () =>
    set((s) => (s.tutorialStep >= 4 ? { tutorialActive: false, tutorialStep: 0 } : { tutorialStep: s.tutorialStep + 1 })),
  stopTutorial: () => set({ tutorialActive: false, tutorialStep: 0 }),

  runMode: 'campaign',
  setRunMode: (runMode) => set({ runMode }),
  analysisMode: 'collaborative',
  setAnalysisMode: (analysisMode) => set({ analysisMode }),
  activeCampaign: null,
  setActiveCampaign: (activeCampaign) =>
    set({
      activeCampaign,
      asOf: activeCampaign ? activeCampaign.as_of : new Date().toISOString(),
    }),
  asOf: '2024-08-05T18:00:00+08:00',
  setAsOf: (asOf) => set({ asOf }),

  isRunning: false,
  setIsRunning: (isRunning) => set({ isRunning }),
  runEvents: [],
  pushRunEvent: (ev) => set((s) => ({ runEvents: [...s.runEvents, ev] })),
  clearRunEvents: () => set({ runEvents: [] }),
  currentCard: null,
  setCurrentCard: (currentCard) => set({ currentCard }),
  inspectedEvidence: null,
  setInspectedEvidence: (inspectedEvidence) => set({ inspectedEvidence }),

  chatTurns: [],
  addChatTurn: (t) => set((s) => ({ chatTurns: [...s.chatTurns, t] })),
  appendToLastAssistant: (delta, surfaceId) =>
    set((s) => {
      const copy = [...s.chatTurns];
      const last = copy[copy.length - 1];
      if (last && last.role === 'assistant') {
        copy[copy.length - 1] = {
          ...last,
          content: last.content + delta,
          surfaceId: surfaceId ?? last.surfaceId,
        };
      }
      return { chatTurns: copy };
    }),
  clearChat: () => set({ chatTurns: [] }),
}));
