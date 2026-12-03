import { useEffect } from 'react';
import { create } from 'zustand';

/**
 * 当前主画面的结构化上下文。
 *
 * 只放页面上真实存在的数字与标题；追问建议由服务端根据这些事实动态生成，
 * 不在客户端写死任何问题。
 */

export interface PageFact {
  label: string;
  value: string;
}

export interface PageContext {
  space: string;
  title: string;
  facts: PageFact[];
}

interface PageContextState extends PageContext {
  signature: string;
  setPageContext: (next: PageContext) => void;
}

const EMPTY: PageContext = { space: '', title: '', facts: [] };

export const usePageContextStore = create<PageContextState>((set, get) => ({
  ...EMPTY,
  signature: '',
  setPageContext: (next) => {
    const signature = JSON.stringify(next);
    if (get().signature === signature) return;
    set({ ...next, signature });
  },
}));

/** 在视图里登记当前页面事实；值不变时不触发重渲染。 */
export function useRegisterPageContext(space: string, title: string, facts: PageFact[]) {
  const signature = JSON.stringify({ space, title, facts });
  // biome-ignore lint/correctness/useExhaustiveDependencies: signature 已覆盖全部字段，逐项依赖会因数组字面量每帧重建。
  useEffect(() => {
    usePageContextStore.getState().setPageContext({ space, title, facts });
  }, [signature]);
}
