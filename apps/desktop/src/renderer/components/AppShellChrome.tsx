import { Badge, Tooltip } from '@cbr-maw/design-system';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  Database,
  FlaskConical,
  MessageSquarePlus,
  MessagesSquare,
  RefreshCw,
  Settings,
  ShieldAlert,
  Stethoscope,
  Users,
} from 'lucide-react';
import type React from 'react';
import { SessionList } from '../features/ai/SessionList';
import { OnboardingChecklistCard } from '../features/tutorial/OnboardingChecklistCard';
import { orpcClient } from '../lib/orpc';
import { SPACE_GROUPS, SPACE_META, type SpaceId } from '../lib/spaces';
import type { SituationOverview } from '../lib/types';
import { PersonalSpace } from './PersonalSpace';

export const NAV_ICONS: Record<SpaceId, React.FC<{ className?: string; strokeWidth?: number }>> = {
  ai: MessagesSquare,
  situation: Activity,
  investigation: ShieldAlert,
  experiments: FlaskConical,
  library: Database,
  brainstorm: Users,
  doctor: Stethoscope,
  settings: Settings,
};

export const ACTION_ICONS: Record<string, React.FC<{ className?: string; strokeWidth?: number }>> = {
  'ui.new_investigation': MessageSquarePlus,
  'ui.open_ai': MessagesSquare,
  'ui.restart_tutorial': RefreshCw,
  'ui.open_welcome': RefreshCw,
  'ui.go_now': RefreshCw,
  'ui.run_doctor': Stethoscope,
};

interface NavItemProps {
  id: SpaceId;
  active: boolean;
  collapsed: boolean;
  onClick: () => void;
}

export const NavItem: React.FC<NavItemProps> = ({ id, active, collapsed, onClick }) => {
  const meta = SPACE_META[id];
  const Icon = NAV_ICONS[id];

  return (
    <button
      type="button"
      data-space={id}
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      aria-label={meta.label}
      title={collapsed ? `${meta.label} · ${meta.hint}` : undefined}
      className={`group relative flex h-9 w-full items-center gap-2.5 rounded-md px-2.5 text-dense font-medium transition-colors duration-[var(--dur-fast)] ease-[var(--ease-out)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] ${
        active
          ? 'bg-[var(--surface-elevated)] text-[var(--text-primary)]'
          : 'text-[var(--text-secondary)] hover:bg-[var(--surface-inset)] hover:text-[var(--text-primary)]'
      }`}
    >
      <Icon className="size-[17px] shrink-0" strokeWidth={active ? 1.9 : 1.6} />
      <span
        aria-hidden={collapsed || undefined}
        className={`grid min-w-0 flex-1 overflow-hidden transition-[grid-template-columns] duration-[var(--dur-slow)] ease-[var(--ease-out)] ${
          collapsed ? 'grid-cols-[0fr]' : 'grid-cols-[1fr]'
        }`}
      >
        <span data-nav-fade className="min-w-0 overflow-hidden whitespace-nowrap text-left">
          {meta.label}
        </span>
      </span>
    </button>
  );
};

export const SnapshotBadge: React.FC<{ asOf: string }> = ({ asOf }) => {
  const { data } = useQuery({
    queryKey: ['situation-overview', asOf],
    queryFn: () => orpcClient.situation.overview({ asOf }) as Promise<SituationOverview>,
    staleTime: 60_000,
  });
  const coverage = data?.coverage;
  const tier = coverage?.tier;
  const tone = tier === 'official' ? 'ok' : tier === 'reference' ? 'warn' : 'danger';
  const label = tier === 'official' ? '正式口径' : tier === 'reference' ? '参考级' : '数据不足';
  const day = new Date(asOf).toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' });
  return (
    <Tooltip
      content={`数据截止 ${new Date(asOf).toLocaleString('zh-CN')}${
        coverage ? `，覆盖 ${coverage.dimsCovered}/${coverage.dimsTotal} 个维度` : ''
      }`}
      side="bottom"
    >
      <span className="hidden h-7 items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2 text-meta text-[var(--text-secondary)] lg:inline-flex">
        <Database className="size-3 shrink-0" strokeWidth={1.6} />
        <span className="shrink-0">数据截止 {day}</span>
        {coverage ? (
          <Badge tone={tone} pill={false}>
            {label}
          </Badge>
        ) : null}
      </span>
    </Tooltip>
  );
};

interface SidebarNavProps {
  navRef: React.RefObject<HTMLElement | null>;
  indicatorRef: React.RefObject<HTMLSpanElement | null>;
  sidebarCollapsed: boolean;
  space: SpaceId;
  setSpace: (id: SpaceId) => void;
  aiButton: React.ReactNode;
  statusTone: 'ok' | 'warn' | 'danger' | 'neutral';
  statusText: string;
  model: string | null;
  observations: number;
  series: number;
  onOpenDoctor: () => void;
}

export const SidebarNav: React.FC<SidebarNavProps> = ({
  navRef,
  indicatorRef,
  sidebarCollapsed,
  space,
  setSpace,
  aiButton,
  statusTone,
  statusText,
  model,
  observations,
  series,
  onOpenDoctor,
}) => (
  <nav
    ref={navRef}
    aria-label="主导航"
    className={`relative flex shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--surface-base)] transition-[width] duration-[var(--dur-slow)] ease-[var(--ease-out)] ${
      sidebarCollapsed ? 'w-14' : 'w-[248px]'
    }`}
  >
    <span
      ref={indicatorRef}
      aria-hidden
      className="pointer-events-none absolute left-0 top-0 z-[var(--z-sticky)] w-0.5 rounded-full bg-[var(--accent-primary)] opacity-0"
    />
    <div className="shrink-0 p-2 pb-1">{aiButton}</div>

    <div className="shrink-0 overflow-x-hidden px-2 pb-1">
      {SPACE_GROUPS.filter((group) => group.id === 'analysis').map((group) => {
        const items = (Object.keys(SPACE_META) as SpaceId[]).filter(
          (id) => id !== 'ai' && SPACE_META[id].group === group.id,
        );
        if (items.length === 0) return null;
        return (
          <section key={group.id} className="pt-3 first:pt-1">
            <div data-nav-fade className="relative h-[22px]">
              <h2
                className={`absolute bottom-1 left-2 right-2 text-meta font-normal text-[var(--text-tertiary)] transition-opacity duration-[var(--dur-base)] ease-[var(--ease-out)] ${
                  sidebarCollapsed ? 'opacity-0' : 'opacity-100'
                }`}
              >
                {group.label}
              </h2>
            </div>
            <div className="flex flex-col gap-1">
              {items.map((id) => (
                <NavItem
                  key={id}
                  id={id}
                  active={space === id}
                  collapsed={sidebarCollapsed}
                  onClick={() => setSpace(id)}
                />
              ))}
            </div>
          </section>
        );
      })}
    </div>

    <div
      className={`min-h-0 flex-1 overflow-hidden border-t transition-[border-color] duration-[var(--dur-base)] ease-[var(--ease-out)] ${
        sidebarCollapsed ? 'border-transparent' : 'border-[var(--border-subtle)]'
      }`}
    >
      <section
        aria-hidden={sidebarCollapsed || undefined}
        className={`flex h-full min-h-0 flex-col px-2 pb-1 pt-3 transition-opacity duration-[var(--dur-base)] ease-[var(--ease-out)] ${
          sidebarCollapsed ? 'pointer-events-none opacity-0' : 'opacity-100'
        }`}
      >
        <SessionList variant="sidebar" fill withSearch />
      </section>
    </div>

    <div
      className={`shrink-0 overflow-x-hidden border-t px-2 transition-[border-color] duration-[var(--dur-base)] ease-[var(--ease-out)] ${
        sidebarCollapsed ? 'border-transparent' : 'border-[var(--border-subtle)]'
      }`}
    >
      {SPACE_GROUPS.filter((group) => group.id === 'knowledge').map((group) => {
        const items = (Object.keys(SPACE_META) as SpaceId[]).filter(
          (id) => id !== 'ai' && SPACE_META[id].group === group.id,
        );
        return (
          <section key={group.id} className="pt-1.5">
            <div data-nav-fade className="relative h-[22px]">
              <h2
                className={`absolute bottom-1 left-2 right-2 text-meta font-normal text-[var(--text-tertiary)] transition-opacity duration-[var(--dur-base)] ease-[var(--ease-out)] ${
                  sidebarCollapsed ? 'opacity-0' : 'opacity-100'
                }`}
              >
                {group.label}
              </h2>
            </div>
            <div className="flex flex-col gap-0.5 pb-1.5">
              {items.map((id) => (
                <NavItem
                  key={id}
                  id={id}
                  active={space === id}
                  collapsed={sidebarCollapsed}
                  onClick={() => setSpace(id)}
                />
              ))}
            </div>
          </section>
        );
      })}
    </div>

    <OnboardingChecklistCard collapsed={sidebarCollapsed} />

    <div className="shrink-0 border-t border-[var(--border-subtle)] p-2">
      <PersonalSpace
        collapsed={sidebarCollapsed}
        navRef={navRef}
        statusTone={statusTone}
        statusText={statusText}
        model={model}
        observations={observations}
        series={series}
        onOpenSettings={() => setSpace('settings')}
        onOpenDoctor={onOpenDoctor}
      />
    </div>
  </nav>
);
