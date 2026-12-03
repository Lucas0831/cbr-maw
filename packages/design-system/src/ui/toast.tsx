import type React from 'react';
import { Toaster as SonnerToaster } from 'sonner';

/**
 * 全局通知。用 sonner 统一"保存成功 / 导出完成 / 后台任务结束"的反馈，
 * 避免各页自己拼一行会随页面滚走的文本。
 */
export const Toaster: React.FC = () => (
  <SonnerToaster
    position="bottom-right"
    offset={16}
    gap={8}
    toastOptions={{
      classNames: {
        toast:
          'rounded-lg border border-[var(--border-default)] bg-[var(--surface-overlay)] text-[var(--text-primary)] shadow-[var(--shadow-e3)] text-body',
        description: 'text-dense text-[var(--text-tertiary)]',
        actionButton: 'bg-[var(--accent-primary)] text-[var(--accent-ink)] text-dense rounded-md',
        cancelButton: 'bg-[var(--surface-elevated)] text-[var(--text-secondary)] text-dense rounded-md',
        error: 'border-[var(--danger-border)] text-[var(--danger-ink)]',
        success: 'border-[var(--ok-border)] text-[var(--ok-ink)]',
      },
    }}
  />
);
