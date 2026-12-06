import { describe, expect, it } from 'vitest';
import {
  AI_DOCK_OVERLAY_WIDTH,
  resolveShellLayout,
  SIDEBAR_AUTO_COLLAPSE_WIDTH,
} from './shellLayout.js';

describe('resolveShellLayout', () => {
  it('uses full inline sidebar and split AiDock at wide desktop widths (>= 1280px)', () => {
    expect(
      resolveShellLayout({
        viewportWidth: 1600,
        sidebarPrefCollapsed: false,
        compactSidebarOpen: true,
        aiDockOpen: true,
        onAiStage: false,
      }),
    ).toEqual({
      autoCompactSidebar: false,
      railCollapsed: false,
      sidebarOverlayOpen: false,
      aiDockAsOverlay: false,
      aiDockSplitOpen: true,
      aiDockOverlayOpen: false,
    });
  });

  it('auto-collapses the in-flow sidebar rail below 1280px while preserving split AiDock above 1100px', () => {
    expect(
      resolveShellLayout({
        viewportWidth: SIDEBAR_AUTO_COLLAPSE_WIDTH - 1,
        sidebarPrefCollapsed: false,
        compactSidebarOpen: false,
        aiDockOpen: true,
        onAiStage: false,
      }),
    ).toEqual({
      autoCompactSidebar: true,
      railCollapsed: true,
      sidebarOverlayOpen: false,
      aiDockAsOverlay: false,
      aiDockSplitOpen: true,
      aiDockOverlayOpen: false,
    });

    const overlayExpanded = resolveShellLayout({
      viewportWidth: 1180,
      sidebarPrefCollapsed: false,
      compactSidebarOpen: true,
      aiDockOpen: true,
      onAiStage: false,
    });
    expect(overlayExpanded.railCollapsed).toBe(true);
    expect(overlayExpanded.sidebarOverlayOpen).toBe(true);
  });

  it('switches AiDock to a right overlay drawer below 1100px so <main> is never squeezed', () => {
    expect(
      resolveShellLayout({
        viewportWidth: AI_DOCK_OVERLAY_WIDTH - 1,
        sidebarPrefCollapsed: false,
        compactSidebarOpen: false,
        aiDockOpen: true,
        onAiStage: false,
      }),
    ).toEqual({
      autoCompactSidebar: true,
      railCollapsed: true,
      sidebarOverlayOpen: false,
      aiDockAsOverlay: true,
      aiDockSplitOpen: false,
      aiDockOverlayOpen: true,
    });
  });

  it('suppresses AiDock entirely on the dedicated AI workspace stage', () => {
    const onStage = resolveShellLayout({
      viewportWidth: 960,
      sidebarPrefCollapsed: false,
      compactSidebarOpen: false,
      aiDockOpen: true,
      onAiStage: true,
    });
    expect(onStage.aiDockSplitOpen).toBe(false);
    expect(onStage.aiDockOverlayOpen).toBe(false);
  });
});
