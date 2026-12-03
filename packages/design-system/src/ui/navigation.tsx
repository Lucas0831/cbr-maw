import { Tabs as RTabs, ToggleGroup as RToggleGroup } from 'radix-ui';
import type React from 'react';
import { cn } from '../index.js';

// ---------------------------------------------------------------------------
// Tabs —— Radix，自带 roving tabindex 与 aria-controls
// ---------------------------------------------------------------------------
export const Tabs = RTabs.Root;

export const TabsList: React.FC<{ children: React.ReactNode; className?: string; ariaLabel: string }> = ({
  children,
  className,
  ariaLabel,
}) => (
  <RTabs.List
    data-slot="tabs-list"
    aria-label={ariaLabel}
    className={cn('flex shrink-0 items-center gap-1 border-b border-[var(--border-subtle)]', className)}
  >
    {children}
  </RTabs.List>
);

export const TabsTrigger: React.FC<{ value: string; children: React.ReactNode; className?: string }> = ({
  value,
  children,
  className,
}) => (
  <RTabs.Trigger
    value={value}
    data-slot="tabs-trigger"
    className={cn(
      'relative -mb-px inline-flex h-9 items-center gap-2 rounded-t-md px-3 text-body text-[var(--text-tertiary)]',
      'transition-colors duration-[var(--dur-fast)] hover:text-[var(--text-secondary)]',
      'data-[state=active]:text-[var(--text-primary)]',
      "after:absolute after:inset-x-2 after:-bottom-px after:h-0.5 after:bg-transparent after:content-['']",
      'data-[state=active]:after:bg-[var(--text-primary)]',
      className,
    )}
  >
    {children}
  </RTabs.Trigger>
);

export const TabsPanel: React.FC<{
  value: string;
  children: React.ReactNode;
  className?: string;
  /** 桌面端切换标签时保留内容与滚动位置，避免重新挂载带来的闪烁。 */
  forceMount?: boolean;
}> = ({ value, children, className, forceMount }) => (
  <RTabs.Content
    value={value}
    forceMount={forceMount ? true : undefined}
    className={cn('min-h-0 focus-visible:outline-none', className)}
  >
    {children}
  </RTabs.Content>
);

// ---------------------------------------------------------------------------
// SegmentedControl —— shadcn 无对应物，用 Radix ToggleGroup 单选语义实现，
// 方向键、Home/End 与 roving tabindex 由 Radix 提供。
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
    <RToggleGroup.Root
      type="single"
      value={value}
      onValueChange={(next) => {
        if (next) onChange(next as T);
      }}
      aria-label={ariaLabel}
      data-slot="segmented-control"
      className={cn(
        'inline-flex shrink-0 items-center rounded-md border border-[var(--border-default)] bg-[var(--surface-inset)] p-0.5',
        className,
      )}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <RToggleGroup.Item
            key={opt.value}
            value={opt.value}
            aria-checked={active}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-sm transition-colors duration-[var(--dur-fast)]',
              'text-[var(--text-tertiary)] hover:text-[var(--text-secondary)]',
              'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--focus-ring)]',
              size === 'sm' ? 'h-6 px-2.5 text-dense' : 'h-8 px-3 text-body',
              active &&
                'bg-[var(--surface-elevated)] font-medium text-[var(--text-primary)] shadow-[var(--shadow-e1)]',
            )}
          >
            {opt.icon}
            {opt.label}
          </RToggleGroup.Item>
        );
      })}
    </RToggleGroup.Root>
  );
}
