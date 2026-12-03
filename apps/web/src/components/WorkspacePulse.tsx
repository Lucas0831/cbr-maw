import { gsap } from 'gsap';
import { Compass } from 'lucide-react';
import type React from 'react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/**
 * 工作区状态按钮。
 *
 * 收缩态只显示状态点与待处理数量；点开后是一个贴住按钮、自动收进视口内的
 * 纵向菜单。之前的径向菜单在窗口右侧会把动作甩出屏幕，这里改成普通列表，
 * 并对手滑、窗口缩放、滚动都做了收起处理。
 */

export interface PulseAction {
  id: string;
  label: string;
  hint?: string;
  icon: React.ReactNode;
  onSelect: () => void;
  tone?: 'default' | 'accent';
  disabled?: boolean;
}

export interface WorkspacePulseProps {
  tone: 'ok' | 'warn' | 'danger';
  statusLabel: string;
  pending: number;
  actions: PulseAction[];
}

const PANEL_WIDTH = 268;
const GAP = 8;

export const WorkspacePulse: React.FC<WorkspacePulseProps> = ({ tone, statusLabel, pending, actions }) => {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ left: 0, top: 0 });
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const toneClass =
    tone === 'danger'
      ? 'bg-[var(--danger-solid)]'
      : tone === 'warn'
        ? 'bg-[var(--warn-solid)]'
        : 'bg-[var(--ok-solid)]';

  const openMenu = () => {
    const rect = buttonRef.current?.getBoundingClientRect();
    if (!rect) return;
    const left = Math.min(Math.max(GAP, rect.right - PANEL_WIDTH), window.innerWidth - PANEL_WIDTH - GAP);
    const estimated = 44 + actions.length * 44;
    const top = Math.min(rect.bottom + GAP, Math.max(GAP, window.innerHeight - estimated - GAP));
    setPos({ left, top });
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onViewportChange = () => setOpen(false);
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('scroll', onViewportChange, true);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('scroll', onViewportChange, true);
    };
  }, [open]);

  // 打开后把焦点交给第一项，键盘用户不必再 Tab 一次。
  useEffect(() => {
    if (!open) return;
    const first = panelRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]');
    first?.focus({ preventScroll: true });
  }, [open]);

  useLayoutEffect(() => {
    if (!open || !panelRef.current) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const ctx = gsap.context(() => {
      gsap.fromTo(
        '.pulse-panel',
        { opacity: 0, y: -4, scale: 0.985 },
        { opacity: 1, y: 0, scale: 1, duration: 0.16, ease: 'power2.out' },
      );
      gsap.fromTo(
        '.pulse-item',
        { opacity: 0, x: -3 },
        { opacity: 1, x: 0, duration: 0.18, stagger: 0.025, ease: 'power2.out', delay: 0.03 },
      );
    }, panelRef);
    return () => ctx.revert();
  }, [open]);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => (open ? setOpen(false) : openMenu())}
        aria-label={`工作区状态：${statusLabel}${pending > 0 ? `，${pending} 项待处理` : ''}`}
        aria-expanded={open}
        aria-haspopup="menu"
        title={`工作区状态 · ${statusLabel}`}
        className="group inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full border border-[var(--border-default)] bg-[var(--surface-elevated)] pl-2 pr-1.5 transition-colors duration-[var(--dur-fast)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-overlay)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] [-webkit-app-region:no-drag]"
      >
        <Compass
          className="size-3.5 shrink-0 text-[var(--text-tertiary)] transition-colors group-hover:text-[var(--text-secondary)]"
          strokeWidth={1.6}
        />
        <span aria-hidden className="relative flex size-2 shrink-0 items-center justify-center">
          {tone !== 'ok' ? <span className={`absolute inset-0 rounded-full opacity-20 ${toneClass}`} /> : null}
          <span className={`relative size-1.5 rounded-full ${toneClass}`} />
        </span>
        {pending > 0 ? (
          <span
            aria-hidden
            className="flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--surface-inset)] px-1 text-[10px] font-semibold leading-none text-[var(--danger-solid)]"
          >
            {pending > 9 ? '9+' : pending}
          </span>
        ) : null}
      </button>

      {open
        ? createPortal(
            <div ref={panelRef} className="fixed inset-0 z-[var(--z-overlay)]">
              <button
                type="button"
                aria-label="关闭菜单"
                className="absolute inset-0 cursor-default"
                onClick={() => setOpen(false)}
              />
              <div
                role="menu"
                aria-label="工作区快捷动作"
                className="pulse-panel absolute overflow-hidden rounded-xl border border-[var(--border-default)] bg-[var(--surface-overlay)] p-1 shadow-[var(--shadow-e2)]"
                style={{ left: pos.left, top: pos.top, width: PANEL_WIDTH }}
              >
                <div className="flex items-center justify-between gap-2 px-2 pb-1 pt-1.5 text-meta text-[var(--text-tertiary)]">
                  <span className="truncate">{statusLabel}</span>
                  {pending > 0 ? <span className="shrink-0 text-[var(--warn-ink)]">{pending} 项待处理</span> : null}
                </div>

                {actions.map((action) => (
                  <button
                    key={action.id}
                    type="button"
                    role="menuitem"
                    disabled={action.disabled}
                    onClick={() => {
                      setOpen(false);
                      action.onSelect();
                    }}
                    className="pulse-item flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-[var(--surface-elevated)] focus-visible:bg-[var(--surface-elevated)] focus-visible:outline-none disabled:opacity-45"
                  >
                    <span
                      className={`inline-flex size-7 shrink-0 items-center justify-center rounded-md ${
                        action.tone === 'accent'
                          ? 'bg-[var(--accent-primary)] text-[var(--accent-ink)]'
                          : 'bg-[var(--surface-inset)] text-[var(--text-secondary)]'
                      }`}
                    >
                      {action.icon}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-dense text-[var(--text-primary)]">{action.label}</span>
                      {action.hint ? (
                        <span className="block truncate text-meta text-[var(--text-tertiary)]">{action.hint}</span>
                      ) : null}
                    </span>
                  </button>
                ))}
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
};
