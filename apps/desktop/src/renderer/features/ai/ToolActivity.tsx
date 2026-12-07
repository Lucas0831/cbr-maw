import { cn, Spinner } from '@cbr-maw/design-system';
import type React from 'react';
import type { ChatRetryProgress } from '../../lib/types';

/** 渐进式重试提示：告诉用户连接正在自动恢复，而不是让界面无故停住。 */
export const RetryNotice: React.FC<{ progress: ChatRetryProgress | null; className?: string }> = ({
  progress,
  className,
}) => {
  if (!progress) return null;
  const wait = progress.delay_ms > 0 ? `${(progress.delay_ms / 1000).toFixed(1)}s 后` : '正在';
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        'flex items-center gap-2 rounded-md border border-[var(--warn-border)] bg-[var(--warn-tint)] px-2.5 py-1.5 text-meta text-[var(--warn-ink)]',
        className,
      )}
    >
      <Spinner className="size-3 shrink-0" />
      <span className="shrink-0 font-medium">
        连接中断 · {wait}自动重试（{progress.attempt}/{progress.max_attempts}）
      </span>
      <span className="min-w-0 truncate text-[var(--text-tertiary)]">{progress.reason}</span>
    </div>
  );
};
