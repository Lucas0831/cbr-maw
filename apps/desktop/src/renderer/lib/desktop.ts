import type { UiRuntimeFlags } from '@cbr-maw/contracts';

export interface WindowChrome {
  overlayColor: string;
  overlaySymbolColor: string;
  backgroundColor: string;
}

/**
 * 桌面壳能力的唯一判空入口。
 *
 * 浏览器 / 纯 dev 下 `window.cbrDesktop` 不存在，所有桌面专属 UI（自绘窗口按钮、
 * 标题栏拖拽等）都必须显式回退，不能假定 Electron 宿主一定存在。
 */
export interface DesktopBridge {
  platform?: string;
  uiFlags?: UiRuntimeFlags | null;
  minimize: () => void;
  maximize: () => void;
  close: () => void;
  setWindowChrome?: (chrome: WindowChrome) => void;
}

export function desktopBridge(): DesktopBridge | null {
  if (typeof window === 'undefined') return null;
  return (window as unknown as { cbrDesktop?: DesktopBridge }).cbrDesktop ?? null;
}

export function uiRuntimeFlags(): UiRuntimeFlags | null {
  return desktopBridge()?.uiFlags ?? null;
}
