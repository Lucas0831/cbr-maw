import { describe, expect, it } from 'vitest';

function luminance(hex: string): number {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const f = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

function contrast(a: string, b: string): number {
  const l1 = luminance(a);
  const l2 = luminance(b);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

describe('WCAG 2.2 AA contrast audit', () => {
  it('dark mode semantic ink colors pass >= 4.5:1 on #101115', () => {
    const bg = '#101115';
    for (const ink of ['#4ade80', '#60a5fa', '#fbbf24', '#f87171', '#9ca3af']) {
      expect(contrast(ink, bg)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('light mode semantic ink colors pass >= 4.5:1 on #ffffff', () => {
    const bg = '#ffffff';
    for (const ink of ['#15803d', '#1d4ed8', '#b45309', '#b91c1c', '#4b5563']) {
      expect(contrast(ink, bg)).toBeGreaterThanOrEqual(4.5);
    }
  });
});
