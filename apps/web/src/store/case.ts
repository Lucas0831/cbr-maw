import type { AnalysisMode, DecisionCard, EvidenceItem } from '@cbr-maw/contracts';
import { create } from 'zustand';

/**
 * 当前研判上下文：正在看哪次研判、哪个档案、哪张卡。
 * 服务端数据（历史列表、数据卡、标注）不在这里，走 React Query。
 */
interface CaseState {
  analysisMode: AnalysisMode;
  setAnalysisMode: (m: AnalysisMode) => void;
  asOf: string;
  setAsOf: (d: string) => void;
  currentCard: DecisionCard | null;
  setCurrentCard: (c: DecisionCard | null) => void;
  inspectedEvidence: EvidenceItem | null;
  setInspectedEvidence: (e: EvidenceItem | null) => void;
}

export const useCaseStore = create<CaseState>((set) => ({
  analysisMode: 'collaborative',
  setAnalysisMode: (analysisMode) => set({ analysisMode }),
  asOf: new Date().toISOString(),
  setAsOf: (asOf) => set({ asOf }),
  currentCard: null,
  setCurrentCard: (currentCard) => set({ currentCard }),
  inspectedEvidence: null,
  setInspectedEvidence: (inspectedEvidence) => set({ inspectedEvidence }),
}));
