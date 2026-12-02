import React from 'react';
import { cn } from './index.js';

/**
 * 基础 UI 原子组件。
 *
 * 存在的意义：避免各功能页各自复制一遍按钮/徽章/空态/骨架的 Tailwind 长串。
 * 所有组件只消费 `tokens.css` 的语义变量，不硬编码颜色，保证明暗双主题一致。
 */

// ---------------------------------------------------------------------------
// Button
// ---------------------------------------------------------------------------
export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'subtle';
export type ButtonSize = 'sm' | 'md' | 'lg';

const BUTTON_BASE =
  'inline-flex items-center justify-center gap-1.5 rounded-md font-medium transition-colors tactile-press ' +
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)] focus-visible:ring-offset-1 ' +
  'focus-visible:ring-offset-[var(--surface-base)] disabled:pointer-events-none disabled:opacity-50';

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary: 'bg-[var(--accent-primary)] text-[var(--accent-ink)] hover:opacity-90',
  secondary:
    'border border-[var(--border-default)] bg-[var(--surface-base)] text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-elevated)]',
  ghost: 'text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]',
  danger:
    'border border-[var(--danger-border)] bg-[var(--danger-tint)] text-[var(--danger-ink)] hover:bg-[var(--danger-border)]/20',
  subtle: 'bg-[var(--surface-inset)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]',
};

const BUTTON_SIZES: Record<ButtonSize, string> = {
  sm: 'px-2 py-1 text-[11px]',
  md: 'px-3 py-1.5 text-xs',
  lg: 'px-4 py-2 text-sm',
};

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'md', className, type = 'button', ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className={cn(BUTTON_BASE, BUTTON_VARIANTS[variant], BUTTON_SIZES[size], className)}
      {...rest}
    />
  );
});

// ---------------------------------------------------------------------------
// Badge
// ---------------------------------------------------------------------------
export type BadgeTone = 'neutral' | 'ok' | 'warn' | 'danger' | 'info' | 'accent';

const BADGE_TONES: Record<BadgeTone, string> = {
  neutral: 'border-[var(--border-default)] bg-[var(--surface-inset)] text-[var(--text-secondary)]',
  ok: 'border-[var(--ok-border)] bg-[var(--ok-tint)] text-[var(--ok-ink)]',
  warn: 'border-[var(--warn-border)] bg-[var(--warn-tint)] text-[var(--warn-ink)]',
  danger: 'border-[var(--danger-border)] bg-[var(--danger-tint)] text-[var(--danger-ink)]',
  info: 'border-[var(--info-border)] bg-[var(--info-tint)] text-[var(--info-ink)]',
  accent: 'border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--text-primary)]',
};

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
  /** 圆角药丸（默认方角）。 */
  pill?: boolean;
}

export const Badge: React.FC<BadgeProps> = ({ tone = 'neutral', pill = true, className, children, ...rest }) => (
  <span
    className={cn(
      'inline-flex items-center gap-1 border px-2 py-0.5 text-[11px] font-medium',
      pill ? 'rounded-full' : 'rounded',
      BADGE_TONES[tone],
      className,
    )}
    {...rest}
  >
    {children}
  </span>
);

// ---------------------------------------------------------------------------
// Surface / Panel
// ---------------------------------------------------------------------------
export interface SurfaceProps extends React.HTMLAttributes<HTMLDivElement> {
  /** 内边距档位。 */
  padding?: 'none' | 'sm' | 'md';
  /** 可点击表面（悬浮高亮 + 键盘可达）。 */
  interactive?: boolean;
}

export const Surface: React.FC<SurfaceProps> = ({
  padding = 'md',
  interactive = false,
  className,
  children,
  ...rest
}) => (
  <div
    className={cn(
      'surface-card',
      padding === 'sm' ? 'p-2.5' : padding === 'md' ? 'p-3.5' : '',
      interactive &&
        'cursor-pointer transition-colors hover:border-[var(--border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]',
      className,
    )}
    {...rest}
  >
    {children}
  </div>
);

// ---------------------------------------------------------------------------
// Metric（数字 + 标签 + 可选变化）
// ---------------------------------------------------------------------------
export interface MetricProps {
  label: string;
  value: React.ReactNode;
  subtext?: React.ReactNode;
  /** 变化值：正负决定语义色（按 A 股习惯红涨绿跌，由 convention 控制）。 */
  delta?: { value: number; unit?: string; convention?: 'cn' | 'intl' | 'mono' } | null;
  className?: string;
}

export const Metric: React.FC<MetricProps> = ({ label, value, subtext, delta, className }) => (
  <div className={cn('rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] p-2.5', className)}>
    <div className="text-[11px] text-[var(--text-tertiary)]">{label}</div>
    <div className="mt-1 flex items-baseline gap-1.5">
      <span className="text-lg font-semibold tabular-nums text-[var(--text-primary)]">{value}</span>
      {delta ? <DeltaText value={delta.value} unit={delta.unit} convention={delta.convention} /> : null}
    </div>
    {subtext ? <div className="mt-0.5 text-[11px] text-[var(--text-secondary)]">{subtext}</div> : null}
  </div>
);

const DeltaText: React.FC<{ value: number; unit?: string; convention?: 'cn' | 'intl' | 'mono' }> = ({
  value,
  unit = '',
  convention = 'cn',
}) => {
  if (!Number.isFinite(value) || Math.abs(value) < 1e-9) {
    return <span className="font-mono-code text-[11px] text-[var(--text-tertiary)]">—</span>;
  }
  const up = value > 0;
  const isRed = convention === 'mono' ? false : (convention === 'cn' && up) || (convention === 'intl' && !up);
  return (
    <span
      className={cn(
        'font-mono-code text-[11px] tabular-nums',
        convention === 'mono'
          ? 'text-[var(--text-secondary)]'
          : isRed
            ? 'text-[var(--danger-ink)]'
            : 'text-[var(--ok-ink)]',
      )}
    >
      {up ? '▲' : '▼'} {up ? '+' : '−'}
      {Math.abs(value).toFixed(2)}
      {unit}
    </span>
  );
};

// ---------------------------------------------------------------------------
// EmptyState / Skeleton / Divider / Kbd
// ---------------------------------------------------------------------------
export interface EmptyStateProps {
  icon?: React.ReactNode;
  title: string;
  description?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}

export const EmptyState: React.FC<EmptyStateProps> = ({ icon, title, description, action, className }) => (
  <div className={cn('flex flex-col items-center justify-center px-6 py-10 text-center', className)}>
    {icon ? <div className="mb-2.5 text-[var(--text-tertiary)]">{icon}</div> : null}
    <div className="text-xs font-medium text-[var(--text-primary)]">{title}</div>
    {description ? (
      <div className="mt-1 max-w-sm text-[11px] leading-relaxed text-[var(--text-tertiary)]">{description}</div>
    ) : null}
    {action ? <div className="mt-3">{action}</div> : null}
  </div>
);

export const Skeleton: React.FC<{ className?: string }> = ({ className }) => (
  <div
    aria-hidden
    className={cn('animate-pulse rounded-md bg-[var(--surface-elevated)]', className)}
  />
);

export const Divider: React.FC<{ className?: string }> = ({ className }) => (
  <div role="separator" className={cn('h-px w-full bg-[var(--border-subtle)]', className)} />
);

export const Kbd: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className }) => (
  <kbd
    className={cn(
      'inline-flex items-center rounded border border-[var(--border-default)] bg-[var(--surface-inset)] px-1.5 py-0.5 font-mono-code text-[10px] text-[var(--text-tertiary)]',
      className,
    )}
  >
    {children}
  </kbd>
);

// ---------------------------------------------------------------------------
// SegmentedControl（模式切换，替代散落的 button 组）
// ---------------------------------------------------------------------------
export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  icon?: React.ReactNode;
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  size = 'sm',
  className,
}: {
  options: ReadonlyArray<SegmentedOption<T>>;
  value: T;
  onChange: (next: T) => void;
  ariaLabel: string;
  size?: 'sm' | 'md';
  className?: string;
}): React.ReactElement {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={cn(
        'inline-flex items-center rounded-md border border-[var(--border-default)] bg-[var(--surface-inset)] p-0.5',
        className,
      )}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(opt.value)}
            className={cn(
              'inline-flex items-center gap-1 rounded transition-colors',
              size === 'sm' ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs',
              active
                ? 'bg-[var(--surface-elevated)] font-medium text-[var(--text-primary)]'
                : 'text-[var(--text-tertiary)] hover:text-[var(--text-secondary)]',
            )}
          >
            {opt.icon}
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
