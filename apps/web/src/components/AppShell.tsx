import {
  Button,
  IconButton,
  Kbd,
  StatusDot,
  Toaster,
  Tooltip,
  TooltipProvider,
} from '@cbr-maw/design-system';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Outlet, useNavigate, useRouterState, useSearch } from '@tanstack/react-router';
import { Command } from 'cmdk';
import {
  Activity,
  Database,
  FlaskConical,
  MessageSquarePlus,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
  Stethoscope,
  Sun,
  Upload,
} from 'lucide-react';
import type React from 'react';
import { useCallback, useEffect, useRef } from 'react';
import { gsap } from 'gsap';
import { AiDock } from '../features/ai/AiDock';
import { WelcomeOverlay } from '../features/onboarding/WelcomeOverlay';
import { TutorialSpotlight } from '../features/tutorial/TutorialSpotlight';
import {
  fetchDataCards,
  fetchInitStatus,
  fetchInvestigations,
  fetchLibrarySources,
  fetchSeriesCatalog,
  fetchSituationOverview,
} from '../lib/api';
import { useSetSpace } from '../lib/nav';
import { SPACE_GROUPS, SPACE_META, isSpace, type SpaceId } from '../lib/spaces';
import type { Search as SearchParams } from '../router';
import { useCaseStore } from '../store/case';
import { useRunStore } from '../store/run';
import { useUiStore } from '../store/ui';
import { WindowControls } from './WindowControls';
import { WorkspacePulse } from './WorkspacePulse';

const NAV_ICONS: Record<SpaceId, React.FC<{ className?: string; strokeWidth?: number }>> = {
  ai: Sparkles,
  situation: Activity,
  investigation: MessageSquarePlus,
  experiments: FlaskConical,
  library: Database,
  doctor: Stethoscope,
  settings: Settings,
};

type DesktopBridge = {
  platform?: string;
  minimize: () => void;
  maximize: () => void;
  close: () => void;
};

function desktopBridge(): DesktopBridge | null {
  if (typeof window === 'undefined') return null;
  return (window as unknown as { cbrDesktop?: DesktopBridge }).cbrDesktop ?? null;
}

interface NavItemProps {
  id: SpaceId;
  active: boolean;
  collapsed: boolean;
  onClick: () => void;
}

const NavItem: React.FC<NavItemProps> = ({ id, active, collapsed, onClick }) => {
  const meta = SPACE_META[id];
  const Icon = NAV_ICONS[id];

  const button = (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
      aria-label={meta.label}
      className={`group relative flex items-center rounded-md transition-colors duration-[var(--dur-fast)] ease-[var(--ease-out)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] ${
        collapsed ? 'mx-auto size-9 justify-center' : 'h-10 w-full gap-2.5 px-2.5'
      } ${
        active
          ? 'bg-[var(--surface-elevated)] text-[var(--text-primary)]'
          : 'text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]'
      }`}
    >
      {active ? (
        <span
          aria-hidden
          className={`absolute rounded-full bg-[var(--accent-primary)] ${
            collapsed ? '-left-1 top-2.5 h-4 w-0.5' : 'left-0 top-2.5 h-5 w-0.5'
          }`}
        />
      ) : null}
      <Icon className="size-[18px] shrink-0" strokeWidth={active ? 1.9 : 1.6} />
      {!collapsed ? (
        <span className="flex min-w-0 flex-1 items-center justify-between gap-2">
          <span className="truncate text-dense font-medium">{meta.label}</span>
          <span className="truncate text-meta font-normal text-[var(--text-tertiary)]">{meta.hint}</span>
        </span>
      ) : null}
    </button>
  );

  return collapsed ? (
    <Tooltip content={`${meta.label} · ${meta.hint}`} side="right">
      {button}
    </Tooltip>
  ) : (
    button
  );
};

export const AppShell: React.FC = () => {
  const setSpace = useSetSpace();
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const rawSpace = pathname.replace(/^\//, '');
  const space: SpaceId = isSpace(rawSpace) ? rawSpace : 'situation';
  const search = useSearch({ strict: false }) as Partial<SearchParams>;

  const {
    theme,
    toggleTheme,
    sidebarCollapsed,
    setSidebarCollapsed,
    cmdkOpen,
    setCmdkOpen,
    aiDockOpen,
    setAiDockOpen,
  } = useUiStore();

  const { asOf, setAsOf, setCurrentCard } = useCaseStore();

  const clearChat = useRunStore((s) => s.clearChat);
  const clearRunEvents = useRunStore((s) => s.clearRunEvents);

  const bridge = desktopBridge();
  const showWindowControls = Boolean(bridge) && bridge?.platform !== 'darwin';
  const queryClient = useQueryClient();
  const mainRef = useRef<HTMLElement>(null);

  const { data: status } = useQuery({ queryKey: ['init-status'], queryFn: fetchInitStatus, refetchInterval: 15000 });
  const { data: library } = useQuery({ queryKey: ['library-sources'], queryFn: fetchLibrarySources });

  // 待处理只统计「真的坏了」的来源；未探测与需授权不在这里制造噪音。
  const unhealthySources = (library?.health?.entries ?? []).filter((e) => {
    const state = String((e as Record<string, unknown>).state);
    return state === 'restricted' || state === 'unreachable';
  }).length;

  // 桌面端空间切换必须零等待：首屏空闲时把各视图的首屏数据预取进 Query 缓存，
  // 用户点导航时直接命中缓存，不再出现骨架屏或「加载中」。
  useEffect(() => {
    const prefetch = () => {
      void queryClient.prefetchQuery({
        queryKey: ['situation-overview', asOf],
        queryFn: () => fetchSituationOverview(asOf),
      });
      void queryClient.prefetchQuery({ queryKey: ['investigations'], queryFn: fetchInvestigations });
      void queryClient.prefetchQuery({ queryKey: ['library-sources'], queryFn: fetchLibrarySources });
      void queryClient.prefetchQuery({ queryKey: ['data-cards', asOf], queryFn: () => fetchDataCards(asOf) });
      void queryClient.prefetchQuery({ queryKey: ['series-catalog'], queryFn: fetchSeriesCatalog });
    };
    const idleId =
      typeof window.requestIdleCallback === 'function'
        ? window.requestIdleCallback(prefetch, { timeout: 1200 })
        : undefined;
    const timer = idleId === undefined ? window.setTimeout(prefetch, 400) : undefined;
    return () => {
      if (idleId !== undefined) window.cancelIdleCallback(idleId);
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [queryClient, asOf]);

  // 单页切换：主舞台做一次很短的位移淡入，避免整页硬切。
  useEffect(() => {
    if (!mainRef.current) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const ctx = gsap.context(() => {
      gsap.fromTo(
        mainRef.current,
        { opacity: 0.65, y: 6 },
        { opacity: 1, y: 0, duration: 0.24, ease: 'power2.out', clearProps: 'transform' },
      );
    });
    return () => ctx.revert();
  }, [space]);

  // 深链接 ?run=xxx：研判页自己处理，这里只保留 URL 合法性。
  useEffect(() => {
    if (search.run && space !== 'investigation') {
      void navigate({ to: '/$space', params: { space: 'investigation' }, search: { run: search.run } });
    }
  }, [search.run, space, navigate]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdkOpen(!cmdkOpen);
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'j') {
        e.preventDefault();
        setAiDockOpen(!aiDockOpen);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cmdkOpen, setCmdkOpen, aiDockOpen, setAiDockOpen]);

  const newInvestigation = useCallback(() => {
    clearChat();
    clearRunEvents();
    setCurrentCard(null);
    void navigate({ to: '/$space', params: { space: 'investigation' }, search: {} });
  }, [clearChat, clearRunEvents, navigate, setCurrentCard]);

  const goNow = useCallback(() => {
    setAsOf(new Date().toISOString());
    setSpace('situation');
  }, [setAsOf, setSpace]);

  const upload = useCallback(() => setSpace('library'), [setSpace]);
  const openDoctor = useCallback(() => setSpace('doctor'), [setSpace]);

  // 原生菜单（Electron Menu）通过 preload 转发成 DOM 事件，渲染层只负责响应。
  useEffect(() => {
    const onMenu = (event: Event) => {
      const action = (event as CustomEvent<string>).detail;
      if (action === 'command-palette') {
        setCmdkOpen(true);
        return;
      }
      if (action === 'new-investigation') {
        newInvestigation();
        return;
      }
      if (action === 'toggle-ai') {
        setAiDockOpen(!useUiStore.getState().aiDockOpen);
        return;
      }
      if (action.startsWith('space:')) {
        const next = action.slice('space:'.length);
        if (isSpace(next)) setSpace(next);
      }
    };
    window.addEventListener('cbr:menu', onMenu);
    return () => window.removeEventListener('cbr:menu', onMenu);
  }, [newInvestigation, setCmdkOpen, setSpace]);

  const healthy = Boolean(status?.kernel_ready);
  const configured = Boolean(status?.llm_configured);
  const pulseTone: 'ok' | 'warn' | 'danger' = !healthy ? 'danger' : !configured ? 'warn' : 'ok';
  const pulseLabel = !healthy ? '内核未就绪' : !configured ? '模型未配置' : '全部就绪';
  const pending = unhealthySources;

  return (
    <TooltipProvider>
      <div className="flex h-dvh w-screen flex-col overflow-hidden bg-[var(--surface-sunken)] text-body text-[var(--text-primary)]">
        {/* biome-ignore lint/a11y/noStaticElementInteractions: 标题栏双击最大化是桌面惯例，键盘用户走窗口菜单 */}
        <header
          onDoubleClick={(e) => {
            // 双击标题栏切换最大化；窗口按钮自己处理点击，不参与。
            if ((e.target as HTMLElement).closest('[data-window-control]')) return;
            bridge?.maximize();
          }}
          className={`flex h-12 shrink-0 items-center justify-between gap-4 border-b border-[var(--border-subtle)] bg-[var(--surface-base)] [-webkit-app-region:drag] ${
            showWindowControls ? 'pr-0' : 'pr-2'
          }`}
        >
          <div
            className={`flex min-w-0 items-center gap-2 [-webkit-app-region:no-drag] ${
              bridge?.platform === 'darwin' ? 'pl-20' : 'pl-2'
            }`}
          >
            <Tooltip content={sidebarCollapsed ? '展开侧栏' : '收起侧栏'} side="bottom">
              <IconButton
                label={sidebarCollapsed ? '展开侧栏' : '收起侧栏'}
                onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
              >
                {sidebarCollapsed ? (
                  <PanelLeftOpen className="size-4" strokeWidth={1.6} />
                ) : (
                  <PanelLeftClose className="size-4" strokeWidth={1.6} />
                )}
              </IconButton>
            </Tooltip>

            <span className="inline-flex size-5 items-center justify-center rounded-[5px] bg-[var(--accent-primary)] text-[var(--accent-ink)]">
              <Activity className="size-3" strokeWidth={2.2} />
            </span>
            <span className="text-body font-semibold tracking-[-0.01em]">CBR-MAW</span>
            <span className="hidden text-meta text-[var(--text-tertiary)] lg:inline">
              跨境金融风险协同研判
            </span>
            <span className="text-[var(--border-strong)]" aria-hidden>
              /
            </span>
            <span className="text-dense text-[var(--text-secondary)]">{SPACE_META[space].label}</span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 [-webkit-app-region:no-drag]">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setCmdkOpen(true)}
              className="hidden shrink-0 gap-2 px-2 text-[var(--text-tertiary)] sm:inline-flex"
            >
              <Search className="size-3.5" strokeWidth={1.6} />
              <span>搜索与跳转</span>
              <Kbd>{navigator.platform.includes('Mac') ? '⌘K' : 'Ctrl K'}</Kbd>
            </Button>

            <WorkspacePulse
              tone={pulseTone}
              statusLabel={pulseLabel}
              pending={pending}
              actions={[
                {
                  id: 'new-investigation',
                  label: '新建研判',
                  hint: '从当前时点开始',
                  icon: <MessageSquarePlus className="size-4" strokeWidth={1.8} />,
                  onSelect: newInvestigation,
                  tone: 'accent',
                },
                {
                  id: 'ai',
                  label: '问 AI',
                  hint: '在右侧打开对话',
                  icon: <Sparkles className="size-4" strokeWidth={1.8} />,
                  onSelect: () => setAiDockOpen(true),
                },
                {
                  id: 'upload',
                  label: '上传资料',
                  hint: 'Excel、CSV、Markdown',
                  icon: <Upload className="size-4" strokeWidth={1.8} />,
                  onSelect: upload,
                },
                {
                  id: 'now',
                  label: '回到现在',
                  hint: '把时点拉回当前',
                  icon: <RefreshCw className="size-4" strokeWidth={1.8} />,
                  onSelect: goNow,
                },
                {
                  id: 'doctor',
                  label: '检查系统',
                  hint: '内核、数据源、模型',
                  icon: <Stethoscope className="size-4" strokeWidth={1.8} />,
                  onSelect: openDoctor,
                },
              ]}
            />

            <Tooltip content={theme === 'dark' ? '切换到浅色' : '切换到深色'} side="bottom">
              <IconButton label={theme === 'dark' ? '切换到浅色' : '切换到深色'} onClick={toggleTheme}>
                {theme === 'dark' ? <Sun className="size-4" strokeWidth={1.6} /> : <Moon className="size-4" strokeWidth={1.6} />}
              </IconButton>
            </Tooltip>

            <WindowControls className="ml-0.5" />
          </div>
        </header>

        <div className="flex min-h-0 flex-1 overflow-hidden">
          <nav
            aria-label="主导航"
            className={`flex shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--surface-base)] transition-[width] duration-[var(--dur-base)] ease-[var(--ease-out)] ${
              sidebarCollapsed ? 'w-14' : 'w-[248px]'
            }`}
          >
            <div className={`flex flex-col ${sidebarCollapsed ? 'items-center gap-1 p-2' : 'gap-1 p-2'}`}>
              <Tooltip content={aiDockOpen ? '收起 AI 工作台' : '打开 AI 工作台'} side="right">
                <button
                  type="button"
                  onClick={() => setAiDockOpen(!aiDockOpen)}
                  aria-pressed={aiDockOpen}
                  aria-label="AI 工作台"
                  className={`group relative flex items-center rounded-lg border border-[var(--border-strong)] bg-[var(--surface-elevated)] text-[var(--accent-primary)] transition-colors duration-[var(--dur-fast)] hover:border-[var(--text-tertiary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] ${
                    sidebarCollapsed ? 'size-9 justify-center' : 'h-11 w-full gap-2.5 px-2.5'
                  }`}
                >
                  <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-md bg-[var(--accent-primary)] text-[var(--accent-ink)]">
                    <Sparkles className="size-3.5" strokeWidth={1.9} />
                  </span>
                  {!sidebarCollapsed ? (
                    <span className="flex min-w-0 flex-1 flex-col items-start">
                      <span className="text-dense font-semibold text-[var(--text-primary)]">AI 工作台</span>
                      <span className="truncate text-meta text-[var(--text-tertiary)]">会话 · 记忆 · RAG</span>
                    </span>
                  ) : null}
                  {!sidebarCollapsed ? <Kbd className="shrink-0">{navigator.platform.includes('Mac') ? '⌘J' : 'Ctrl J'}</Kbd> : null}
                </button>
              </Tooltip>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
              {SPACE_GROUPS.map((group) => {
                const items = (Object.keys(SPACE_META) as SpaceId[]).filter(
                  (id) => SPACE_META[id].group === group.id,
                );
                return (
                  <section key={group.id} className="pt-2 first:pt-1">
                    {!sidebarCollapsed ? (
                      <h2 className="px-2 pb-1 text-[10px] font-medium uppercase tracking-[0.08em] text-[var(--text-tertiary)]">
                        {group.label}
                      </h2>
                    ) : (
                      <div className="mx-auto mb-1 h-px w-5 bg-[var(--border-subtle)]" aria-hidden />
                    )}
                    <div className="flex flex-col gap-0.5">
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

            <div className={`shrink-0 border-t border-[var(--border-subtle)] ${sidebarCollapsed ? 'p-2' : 'p-2.5'}`}>
              {sidebarCollapsed ? (
                <Tooltip content={`${pulseLabel}${pending ? ` · ${pending} 项待处理` : ''}`} side="right">
                  <button
                    type="button"
                    onClick={openDoctor}
                    aria-label="运行状态"
                    className="mx-auto flex size-9 items-center justify-center rounded-md text-[var(--text-tertiary)] hover:bg-[var(--surface-elevated)]"
                  >
                    <StatusDot tone={pulseTone} />
                  </button>
                </Tooltip>
              ) : (
                <button
                  type="button"
                  onClick={openDoctor}
                  className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-[var(--surface-elevated)]"
                >
                  <StatusDot tone={pulseTone} label={pulseLabel} />
                  <span className="text-meta text-[var(--text-tertiary)]">
                    {pending > 0 ? `${pending} 项待处理` : '诊断'}
                  </span>
                </button>
              )}
            </div>
          </nav>

          <main id="main" ref={mainRef} className="min-w-0 flex-1 overflow-hidden">
            <Outlet />
          </main>

          <AiDock />
        </div>

        <Command.Dialog
          open={cmdkOpen}
          onOpenChange={setCmdkOpen}
          label="命令面板"
          loop
          overlayClassName="fixed inset-0 z-[var(--z-overlay)] bg-[var(--surface-scrim)]"
          contentClassName="fixed left-1/2 top-[14vh] z-[var(--z-modal)] w-[calc(100vw-2rem)] max-w-xl -translate-x-1/2 overflow-hidden rounded-xl border border-[var(--border-strong)] bg-[var(--surface-overlay)] shadow-[var(--shadow-e3)]"
        >
          <div className="flex items-center gap-2 border-b border-[var(--border-subtle)] px-4">
            <Search className="size-4 shrink-0 text-[var(--text-tertiary)]" strokeWidth={1.6} />
            <Command.Input
              placeholder="输入指令、切换空间或执行动作…"
              className="h-12 w-full bg-transparent text-body text-[var(--text-primary)] outline-none placeholder:text-[var(--text-tertiary)]"
            />
            <Kbd className="shrink-0">Esc</Kbd>
          </div>
          <Command.List className="max-h-[min(60vh,26rem)] overflow-y-auto overscroll-contain p-2">
            <Command.Empty className="py-8 text-center text-dense text-[var(--text-tertiary)]">没有匹配项。</Command.Empty>
            <Command.Group
              heading="工作空间"
              className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:text-meta [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-[var(--text-tertiary)]"
            >
              {(Object.keys(SPACE_META) as SpaceId[]).map((id) => {
                const Icon = NAV_ICONS[id];
                const meta = SPACE_META[id];
                return (
                  <Command.Item
                    key={id}
                    onSelect={() => {
                      setSpace(id);
                      setCmdkOpen(false);
                    }}
                    className="flex h-9 items-center gap-2.5 rounded-md px-2.5 text-body text-[var(--text-secondary)] aria-selected:bg-[var(--surface-elevated)] aria-selected:text-[var(--text-primary)]"
                  >
                    <Icon className="size-4" strokeWidth={1.6} />
                    <span>前往 {meta.label}</span>
                    <span className="ml-auto text-meta text-[var(--text-tertiary)]">{meta.hint}</span>
                  </Command.Item>
                );
              })}
            </Command.Group>
            <Command.Group
              heading="动作"
              className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:pt-3 [&_[cmdk-group-heading]]:text-meta [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-[var(--text-tertiary)]"
            >
              <Command.Item
                onSelect={() => {
                  setCmdkOpen(false);
                  newInvestigation();
                }}
                className="flex h-9 items-center gap-2.5 rounded-md px-2.5 text-body text-[var(--text-secondary)] aria-selected:bg-[var(--surface-elevated)] aria-selected:text-[var(--text-primary)]"
              >
                <MessageSquarePlus className="size-4" strokeWidth={1.6} />
                <span>新建研判</span>
              </Command.Item>
              <Command.Item
                onSelect={() => {
                  setCmdkOpen(false);
                  setAiDockOpen(true);
                }}
                className="flex h-9 items-center gap-2.5 rounded-md px-2.5 text-body text-[var(--text-secondary)] aria-selected:bg-[var(--surface-elevated)] aria-selected:text-[var(--text-primary)]"
              >
                <Sparkles className="size-4" strokeWidth={1.6} />
                <span>打开 AI 工作台</span>
                <Kbd className="ml-auto">{navigator.platform.includes('Mac') ? '⌘J' : 'Ctrl J'}</Kbd>
              </Command.Item>
              <Command.Item
                onSelect={() => {
                  setCmdkOpen(false);
                  openDoctor();
                }}
                className="flex h-9 items-center gap-2.5 rounded-md px-2.5 text-body text-[var(--text-secondary)] aria-selected:bg-[var(--surface-elevated)] aria-selected:text-[var(--text-primary)]"
              >
                <Stethoscope className="size-4" strokeWidth={1.6} />
                <span>运行诊断</span>
              </Command.Item>
            </Command.Group>
          </Command.List>
        </Command.Dialog>
        <TutorialSpotlight />
        <WelcomeOverlay />
        <Toaster />
      </div>
    </TooltipProvider>
  );
};
