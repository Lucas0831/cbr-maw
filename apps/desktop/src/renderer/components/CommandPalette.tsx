import { Kbd } from '@cbr-maw/design-system';
import { Command } from 'cmdk';
import { MessageSquarePlus, Search } from 'lucide-react';
import type React from 'react';
import { type buildCommandTable, requiresApproval } from '../lib/commands';
import { isSpace, SPACE_META } from '../lib/spaces';
import { ACTION_ICONS, NAV_ICONS } from './AppShellChrome';

interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  commandTable: ReturnType<typeof buildCommandTable>;
  onRunCommand: (id: string) => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  onOpenChange,
  commandTable,
  onRunCommand,
}) => (
  <Command.Dialog
    open={open}
    onOpenChange={onOpenChange}
    label="命令面板"
    loop
    overlayClassName="fixed inset-0 z-[var(--z-overlay)] bg-[var(--surface-scrim)] cmdk-overlay-enter"
    contentClassName="cmdk-content-enter fixed inset-x-0 top-[min(12vh,4.5rem)] z-[var(--z-modal)] mx-auto flex max-h-[calc(100dvh-6rem)] w-[calc(100vw-2rem)] max-w-xl flex-col overflow-hidden rounded-xl border border-[var(--border-strong)] bg-[var(--surface-overlay)] shadow-[var(--shadow-e3)]"
  >
    <div className="flex items-center gap-2.5 border-b border-[var(--border-subtle)] px-4">
      <Search className="size-4 shrink-0 text-[var(--text-tertiary)]" strokeWidth={1.6} />
      <Command.Input
        placeholder="搜索或跳转…"
        className="h-12 w-full bg-transparent text-body text-[var(--text-primary)] outline-none placeholder:text-[var(--text-tertiary)]"
      />
      <Kbd className="shrink-0">Esc</Kbd>
    </div>
    <Command.List className="min-h-0 flex-1 max-h-[min(60dvh,26rem)] overflow-y-auto overscroll-contain p-1.5">
      <Command.Empty className="py-10 text-center text-dense text-[var(--text-tertiary)]">
        没有匹配项。
      </Command.Empty>
      <Command.Group
        heading="工作空间"
        className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:text-meta [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-[var(--text-tertiary)]"
      >
        {commandTable
          .filter((c) => c.group === '工作空间')
          .map((cmd) => {
            const spaceId = cmd.id.slice('ui.navigate.'.length);
            if (!isSpace(spaceId)) return null;
            const Icon = NAV_ICONS[spaceId];
            const meta = SPACE_META[spaceId];
            return (
              <Command.Item
                key={cmd.id}
                value={`${cmd.label} ${(cmd.keywords ?? []).join(' ')}`}
                onSelect={() => onRunCommand(cmd.id)}
                className="cmdk-item group flex h-9 items-center gap-2.5 rounded-md px-2.5 text-body text-[var(--text-secondary)]"
              >
                <Icon
                  className="size-4 shrink-0 text-[var(--text-tertiary)] transition-colors duration-[var(--dur-fast)] group-aria-selected:text-[var(--text-primary)]"
                  strokeWidth={1.6}
                />
                <span>前往 {meta.label}</span>
                <span className="ml-auto text-meta text-[var(--text-tertiary)] transition-opacity duration-[var(--dur-fast)] opacity-70 group-aria-selected:opacity-100">
                  {meta.hint}
                </span>
              </Command.Item>
            );
          })}
      </Command.Group>
      <Command.Group
        heading="动作"
        className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:pt-3 [&_[cmdk-group-heading]]:text-meta [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-[var(--text-tertiary)]"
      >
        {commandTable
          .filter((c) => c.group === '动作' && !requiresApproval(c))
          .map((cmd) => {
            const Icon = ACTION_ICONS[cmd.id] ?? MessageSquarePlus;
            return (
              <Command.Item
                key={cmd.id}
                value={`${cmd.label} ${(cmd.keywords ?? []).join(' ')}`}
                onSelect={() => onRunCommand(cmd.id)}
                className="cmdk-item group flex h-9 items-center gap-2.5 rounded-md px-2.5 text-body text-[var(--text-secondary)]"
              >
                <Icon
                  className="size-4 shrink-0 text-[var(--text-tertiary)] transition-colors duration-[var(--dur-fast)] group-aria-selected:text-[var(--text-primary)]"
                  strokeWidth={1.6}
                />
                <span>{cmd.label}</span>
              </Command.Item>
            );
          })}
      </Command.Group>
    </Command.List>
  </Command.Dialog>
);
