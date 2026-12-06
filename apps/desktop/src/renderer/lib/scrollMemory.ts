import { useUiStore } from '../store/ui';

export function getScrollTop(key: string): number | null {
  const value = useUiStore.getState().scrollPositions[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function setScrollTop(key: string, top: number): void {
  useUiStore.getState().setScrollPosition(key, top);
}

export function makeScrollKey(panel: 'dock' | 'stage', sessionId: string | null): string | null {
  return sessionId ? `${panel}:${sessionId}` : null;
}
