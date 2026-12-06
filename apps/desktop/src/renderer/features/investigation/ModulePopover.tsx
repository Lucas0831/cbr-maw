import { Popover, PopoverAnchor, PopoverContent } from '@cbr-maw/design-system';
import { X } from 'lucide-react';
import type React from 'react';

/**
 * 模块浮层基座：锚定在摘要条芯片或画布节点上，单开、点外部关闭。
 * 只承载单个模块的明细，不做巨大侧栏。
 */
export const ModulePopover: React.FC<{
  open: boolean;
  onClose: () => void;
  title: string;
  anchor: React.ReactNode;
  width?: number;
  side?: 'top' | 'bottom' | 'left' | 'right';
  align?: 'start' | 'center' | 'end';
  children: React.ReactNode;
}> = ({ open, onClose, title, anchor, width = 380, side = 'bottom', align = 'end', children }) => (
  <Popover open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
    <PopoverAnchor asChild>{anchor}</PopoverAnchor>
    <PopoverContent side={side} align={align} className="p-0" sideOffset={8}>
      <div style={{ width }} className="flex max-h-[70vh] flex-col">
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-2.5 py-2">
          <span className="text-dense font-medium text-[var(--text-primary)]">{title}</span>
          <button
            type="button"
            aria-label="关闭"
            onClick={onClose}
            className="inline-flex size-5 items-center justify-center rounded text-[var(--text-tertiary)] transition-colors duration-[var(--dur-fast)] hover:bg-[var(--surface-inset)] hover:text-[var(--text-primary)]"
          >
            <X className="size-3" strokeWidth={1.8} />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-2.5">{children}</div>
      </div>
    </PopoverContent>
  </Popover>
);
