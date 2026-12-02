import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

export const VIZ_PALETTE_DARK = [
  '#6C9BE8',
  '#F0A44B',
  '#34C2B0',
  '#A78BFA',
  '#F08A5D',
  '#9DC15A',
  '#4FC3E8',
  '#E17FD0',
] as const;

export const VIZ_PALETTE_LIGHT = [
  '#3B6FD4',
  '#D97706',
  '#0E9384',
  '#7C3AED',
  '#C2410C',
  '#4D7C0F',
  '#0891B2',
  '#A21CAF',
] as const;

export function formatSignedChange(
  value: number,
  convention: 'cn' | 'intl' | 'mono' = 'cn',
  unit = '',
): { text: string; arrow: '▲' | '▼' | '—'; colorClass: string } {
  if (Math.abs(value) < 1e-9) {
    return { text: `0.00${unit}`, arrow: '—', colorClass: 'text-[var(--text-tertiary)]' };
  }
  const isUp = value > 0;
  const arrow = isUp ? '▲' : '▼';
  const sign = isUp ? '+' : '−';
  const text = `${arrow} ${sign}${Math.abs(value).toFixed(2)}${unit}`;
  if (convention === 'mono') {
    return { text, arrow, colorClass: 'text-[var(--text-primary)]' };
  }
  const isRed = (convention === 'cn' && isUp) || (convention === 'intl' && !isUp);
  return {
    text,
    arrow,
    colorClass: isRed ? 'text-[var(--danger-ink)]' : 'text-[var(--ok-ink)]',
  };
}

export * from './components.js';
