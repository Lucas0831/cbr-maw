export const SIDEBAR_AUTO_COLLAPSE_WIDTH = 1280;
export const AI_DOCK_OVERLAY_WIDTH = 1100;
export const MAIN_MIN_WIDTH_PX = 540;
export const AI_DOCK_MIN_WIDTH_PX = 280;

export interface ShellLayoutInput {
  viewportWidth: number;
  sidebarPrefCollapsed: boolean;
  compactSidebarOpen: boolean;
  aiDockOpen: boolean;
  onAiStage: boolean;
}

export interface ShellLayoutState {
  /** Window is narrower than 1280px: keep the in-flow navigation rail collapsed to 56px. */
  autoCompactSidebar: boolean;
  /** Rail passes collapsed=true when either user collapsed it or window forces compact rail. */
  railCollapsed: boolean;
  /** Render the expanded 248px navigation drawer floating above content instead of squeezing <main>. */
  sidebarOverlayOpen: boolean;
  /** Render AiDock as a right overlay panel instead of an inline horizontal split panel. */
  aiDockAsOverlay: boolean;
  /** Show inline horizontal Group/Panel split between <main> and AiDock. */
  aiDockSplitOpen: boolean;
  /** Show AiDock right slide-over overlay panel. */
  aiDockOverlayOpen: boolean;
}

/**
 * Resolve three-tier desktop shell layout modes from viewport width and user panel preferences.
 */
export function resolveShellLayout(input: ShellLayoutInput): ShellLayoutState {
  const autoCompactSidebar = input.viewportWidth < SIDEBAR_AUTO_COLLAPSE_WIDTH;
  const aiDockAsOverlay = input.viewportWidth < AI_DOCK_OVERLAY_WIDTH;
  const dockVisible = input.aiDockOpen && !input.onAiStage;

  return {
    autoCompactSidebar,
    railCollapsed: autoCompactSidebar || input.sidebarPrefCollapsed,
    sidebarOverlayOpen: autoCompactSidebar && input.compactSidebarOpen,
    aiDockAsOverlay,
    aiDockSplitOpen: dockVisible && !aiDockAsOverlay,
    aiDockOverlayOpen: dockVisible && aiDockAsOverlay,
  };
}
