import type { MarketColorConvention } from '@cbr-maw/contracts';
import { formatSignedChange, Kbd } from '@cbr-maw/design-system';
import { Check, Monitor, Moon, Sun, TrendingDown, TrendingUp } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import type React from 'react';
import type { ThemePreference } from '../../store/ui';

interface WelcomeAppearanceStepProps {
  themePreference: ThemePreference;
  onSelectTheme: (pref: ThemePreference) => void;
  colorConvention: MarketColorConvention;
  onSelectConvention: (c: MarketColorConvention) => void;
}

const THEME_OPTIONS: ReadonlyArray<{
  id: ThemePreference;
  label: string;
  keyHint: string;
  icon: React.FC<{ className?: string; strokeWidth?: number }>;
}> = [
  { id: 'dark', label: '暗色', keyHint: '1', icon: Moon },
  { id: 'light', label: '浅色', keyHint: '2', icon: Sun },
  { id: 'system', label: '跟随系统', keyHint: '3', icon: Monitor },
];

const CONVENTION_OPTIONS: ReadonlyArray<{
  value: MarketColorConvention;
  label: string;
  hint: string;
}> = [
  { value: 'cn', label: '红涨绿跌', hint: '中国惯例' },
  { value: 'intl', label: '绿涨红跌', hint: '国际惯例' },
  { value: 'mono', label: '单色', hint: '无障碍' },
];

const MiniWorkspaceWindow: React.FC<{ previewTheme: 'dark' | 'light' }> = ({ previewTheme }) => (
  <div
    data-theme-preview={previewTheme}
    className="flex h-full w-full overflow-hidden rounded-md border border-[var(--border-subtle)] bg-[var(--surface-sunken)] text-[var(--text-primary)]"
  >
    <div className="flex w-[27%] shrink-0 flex-col gap-1.5 border-r border-[var(--border-subtle)] bg-[var(--surface-base)] p-2">
      <div className="h-1.5 w-8 rounded-full bg-[var(--border-strong)]" />
      <div className="mt-1 h-1 w-10 rounded-full bg-[var(--border-default)]" />
      <div className="h-1 w-8 rounded-full bg-[var(--border-default)]" />
      <div className="h-1 w-9 rounded-full bg-[var(--border-subtle)]" />
    </div>

    <div className="flex min-w-0 flex-1 flex-col justify-between bg-[var(--surface-inset)] p-2">
      <div className="flex items-center justify-end gap-1">
        <span className="size-1.5 rounded-full bg-[var(--ok-solid)]" />
        <span className="size-1.5 rounded-full bg-[var(--info-solid)]" />
        <span className="size-1.5 rounded-full bg-[var(--border-strong)]" />
      </div>

      <svg viewBox="0 0 80 22" fill="none" className="h-5 w-full opacity-85" aria-hidden>
        <path
          d="M2 18 L16 14 L28 16 L42 9 L56 11 L78 4"
          stroke="var(--info-solid)"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>

      <div className="space-y-1">
        <div className="flex items-center gap-1">
          <span className="h-1 w-6 rounded-full bg-[var(--role-regulator-ink)]" />
          <span className="h-1 w-9 rounded-full bg-[var(--border-strong)]" />
        </div>
        <div className="flex items-center gap-1">
          <span className="h-1 w-7 rounded-full bg-[var(--role-institution-ink)]" />
          <span className="h-1 w-5 rounded-full bg-[var(--ok-solid)]" />
        </div>
        <div className="flex items-center gap-1">
          <span className="h-1 w-8 rounded-full bg-[var(--role-investor-ink)]" />
          <span className="h-1 w-4 rounded-full bg-[var(--warn-solid)]" />
        </div>
      </div>
    </div>
  </div>
);

export const WelcomeAppearanceStep: React.FC<WelcomeAppearanceStepProps> = ({
  themePreference,
  onSelectTheme,
  colorConvention,
  onSelectConvention,
}) => {
  const reduce = useReducedMotion();

  return (
    <div className="w-full space-y-6 text-left">
      <fieldset aria-label="外观主题" className="m-0 grid w-full grid-cols-3 gap-4 border-0 p-0">
        {THEME_OPTIONS.map((opt) => {
          const selected = themePreference === opt.id;
          const Icon = opt.icon;
          return (
            <button
              key={opt.id}
              type="button"
              aria-pressed={selected}
              onClick={() => onSelectTheme(opt.id)}
              className={`group relative flex flex-col overflow-hidden rounded-xl border text-left transition-[border-color,background-color] duration-[var(--dur-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] ${
                selected
                  ? 'border-[var(--accent-primary)] bg-[var(--surface-elevated)]'
                  : 'border-[var(--border-default)] bg-[var(--surface-inset)] hover:border-[var(--border-strong)]'
              }`}
            >
              {selected && !reduce ? (
                <motion.span
                  layoutId="welcome-theme-ring"
                  aria-hidden
                  transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                  className="pointer-events-none absolute inset-0 rounded-xl ring-1 ring-inset ring-[var(--accent-primary)]"
                />
              ) : null}

              <div className="aspect-[16/10] w-full p-2.5 pb-2">
                {opt.id === 'system' ? (
                  <div className="relative h-full w-full overflow-hidden rounded-md border border-[var(--border-subtle)]">
                    <div className="absolute inset-0 [clip-path:inset(0_50%_0_0)]">
                      <MiniWorkspaceWindow previewTheme="dark" />
                    </div>
                    <div className="absolute inset-0 [clip-path:inset(0_0_0_50%)]">
                      <MiniWorkspaceWindow previewTheme="light" />
                    </div>
                    <div
                      aria-hidden
                      className="pointer-events-none absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-[var(--border-strong)]"
                    />
                  </div>
                ) : (
                  <MiniWorkspaceWindow previewTheme={opt.id} />
                )}
              </div>

              <div
                className={`flex items-center justify-between px-3 py-2.5 text-dense font-medium transition-colors duration-[var(--dur-fast)] ${
                  selected
                    ? 'bg-[var(--accent-primary)] text-[var(--accent-ink)]'
                    : 'text-[var(--text-secondary)] group-hover:text-[var(--text-primary)]'
                }`}
              >
                <span className="inline-flex items-center gap-1.5">
                  <Icon className="size-3.5 shrink-0" strokeWidth={1.7} />
                  {opt.label}
                </span>
                {selected ? (
                  <Check className="size-3.5 shrink-0" strokeWidth={2.2} aria-hidden />
                ) : (
                  <Kbd>{opt.keyHint}</Kbd>
                )}
              </div>
            </button>
          );
        })}
      </fieldset>

      <div>
        <div className="mb-2 text-meta text-[var(--text-tertiary)]">涨跌配色</div>
        <fieldset aria-label="涨跌配色" className="m-0 grid w-full grid-cols-3 gap-3 border-0 p-0">
          {CONVENTION_OPTIONS.map((opt) => {
            const selected = colorConvention === opt.value;
            const up = formatSignedChange(2.4, opt.value, '%');
            const down = formatSignedChange(-1.15, opt.value, '%');
            return (
              <button
                key={opt.value}
                type="button"
                aria-pressed={selected}
                onClick={() => onSelectConvention(opt.value)}
                className={`relative flex flex-col gap-1.5 rounded-xl border px-3.5 py-3 text-left transition-[border-color,background-color] duration-[var(--dur-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] ${
                  selected
                    ? 'border-[var(--accent-primary)] bg-[var(--surface-elevated)]'
                    : 'border-[var(--border-default)] bg-[var(--surface-inset)] hover:border-[var(--border-strong)]'
                }`}
              >
                {selected && !reduce ? (
                  <motion.span
                    layoutId="welcome-convention-ring"
                    aria-hidden
                    transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                    className="pointer-events-none absolute inset-0 rounded-xl ring-1 ring-inset ring-[var(--accent-primary)]"
                  />
                ) : null}

                <div className="flex items-center justify-between gap-2">
                  <span className="text-dense font-medium text-[var(--text-primary)]">{opt.label}</span>
                  <span className="text-meta text-[var(--text-tertiary)]">{opt.hint}</span>
                </div>

                <div className="flex items-center gap-3 font-mono-code text-meta tabular-nums">
                  <span className={`inline-flex items-center gap-1 ${up.colorClass}`}>
                    <TrendingUp className="size-3" strokeWidth={1.8} />
                    {up.text}
                  </span>
                  <span className={`inline-flex items-center gap-1 ${down.colorClass}`}>
                    <TrendingDown className="size-3" strokeWidth={1.8} />
                    {down.text}
                  </span>
                </div>
              </button>
            );
          })}
        </fieldset>
      </div>
    </div>
  );
};
