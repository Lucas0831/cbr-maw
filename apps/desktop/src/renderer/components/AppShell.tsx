import { IconButton, Kbd, Toaster, Tooltip, TooltipProvider } from '@cbr-maw/design-system';
import { useGSAP } from '@gsap/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Outlet, useNavigate, useRouterState, useSearch } from '@tanstack/react-router';
import { gsap } from 'gsap';
import {
  Activity,
  MessagesSquare,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRight,
  Search,
  Sun,
} from 'lucide-react';
import type React from 'react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Group, Panel, Separator } from 'react-resizable-panels';
import { AiDock } from '../features/ai/AiDock';
import { WelcomeOverlay } from '../features/onboarding/WelcomeOverlay';
import { TutorialSpotlight } from '../features/tutorial/TutorialSpotlight';
import { useAppCommand } from '../lib/appCommands';
import { buildCommandTable } from '../lib/commands';
import { desktopBridge } from '../lib/desktop';
import { useSetSpace } from '../lib/nav';
import { orpcClient } from '../lib/orpc';
import { isSpace, SPACE_META, type SpaceId } from '../lib/spaces';
import type { ResearchUnit, SituationOverview } from '../lib/types';
import { useAgentUiSync } from '../lib/useAgentUiSync';
import type { Search as SearchParams } from '../router';
import { useAgentSessionStore } from '../store/agentSession';
import { useCaseStore } from '../store/case';
import { usePageContextStore } from '../store/pageContext';
import { useRunStore } from '../store/run';
import { isAiDockVisible, isWelcomeVisible, useUiStore } from '../store/ui';
import { AgentPill } from './AgentPill';
import { SidebarNav, SnapshotBadge } from './AppShellChrome';
import { CommandPalette } from './CommandPalette';
import { WindowControls } from './WindowControls';

gsap.registerPlugin(useGSAP);

export const AppShell: React.FC = () => {
  const setSpace = useSetSpace();
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const rawSpace = pathname.replace(/^\//, '');
  const space: SpaceId = isSpace(rawSpace) ? rawSpace : 'situation';
  const search = useSearch({ strict: false }) as Partial<SearchParams>;

  const { theme, toggleTheme, sidebarCollapsed, setSidebarCollapsed, cmdkOpen, setCmdkOpen, setAiDockOpen } =
    useUiStore();
  const aiDockOpen = useUiStore(isAiDockVisible);
  const welcomeOpen = useUiStore(isWelcomeVisible);

  const { asOf, setAsOf, setCurrentCard } = useCaseStore();

  // 会话即研究单元：切换会话后从后端拉取该会话的研究时钟，灌回 as_of，
  // 使态势/研判/检索都按会话自己的时点工作，而不是沿用上一个会话的时点。
  const activeSessionId = useAgentSessionStore((s) => s.activeSessionId);
  useEffect(() => {
    if (!activeSessionId) return;
    let cancelled = false;
    void orpcClient.agent
      .researchUnitGet({ id: activeSessionId })
      .then(({ unit }) => {
        if (cancelled) return;
        const u = unit as ResearchUnit;
        if (u.asOf && u.asOf !== asOf) setAsOf(u.asOf);
      })
      .catch(() => {
        /* 研究单元暂不可用时保持当前时点，不阻断界面。 */
      });
    return () => {
      cancelled = true;
    };
    // asOf 刻意不进依赖：只在会话切换时拉取一次，避免与时点自身写入形成回环。
  }, [activeSessionId]);

  // 没有登记上下文的页面（研究、诊断、设置）至少让侧舱知道「现在在哪」；
  // /ai 本身保留离开前一页的事实，供全屏工作台继续使用。
  useEffect(() => {
    if (space === 'ai') return;
    const store = usePageContextStore.getState();
    if (store.space === space) return;
    store.setPageContext({
      space,
      title: SPACE_META[space].label,
      facts: [
        {
          label: '时点',
          value: new Date(asOf).toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' }),
        },
      ],
    });
    // 全空间 ViewContext 兜底：页面自身没登记结构化视图时，
    // 至少让 Copilot 知道当前在哪个空间；页面已登记 resources 则不覆盖。
    const current = store.view;
    if (!current.resources || current.resources.length === 0) {
      store.setViewContext({ resources: [`space://${space}`], selection: null });
    }
  }, [space, asOf]);

  const clearRunEvents = useRunStore((s) => s.clearRunEvents);
  useAgentUiSync(space);

  const bridge = desktopBridge();
  const showWindowControls = Boolean(bridge) && bridge?.platform !== 'darwin';

  // 业务中心（utilityProcess）状态：启动中 / 重启中时给出显式提示，
  // 请求会在 `lib/bridge.ts` 内等待握手完成，不会偷偷回退 HTTP。
  const [bridgeStatus, setBridgeStatus] = useState<'ready' | 'starting' | 'restarting' | null>(() => {
    if (!desktopBridge()) return null;
    return 'ready';
  });

  useEffect(() => {
    if (!desktopBridge()) return;
    const onStatus = (event: Event) => {
      const status = (event as CustomEvent<string>).detail;
      if (status === 'ready' || status === 'restarting') setBridgeStatus(status);
    };
    window.addEventListener('cbr:bridge:status', onStatus);
    return () => window.removeEventListener('cbr:bridge:status', onStatus);
  }, []);
  const modKey = typeof navigator !== 'undefined' && navigator.platform.includes('Mac') ? '⌘' : 'Ctrl';
  const queryClient = useQueryClient();
  const mainRef = useRef<HTMLElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const indicatorRef = useRef<HTMLSpanElement>(null);
  const indicatorPlaced = useRef(false);

  const { data: status, isError: statusError } = useQuery({
    queryKey: ['init-status'],
    queryFn: () => orpcClient.system.initStatus(),
    refetchInterval: 15000,
  });

  // 桌面端空间切换必须零等待：首屏空闲时把各视图的首屏数据预取进 Query 缓存，
  // 用户点导航时直接命中缓存，不再出现骨架屏或「加载中」。
  useEffect(() => {
    const prefetch = () => {
      void queryClient.prefetchQuery({
        queryKey: ['situation-overview', asOf],
        queryFn: () => orpcClient.situation.overview({ asOf }) as Promise<SituationOverview>,
      });
      void queryClient.prefetchQuery({
        queryKey: ['investigations'],
        queryFn: () => orpcClient.investigations.list(),
      });
      void queryClient.prefetchQuery({
        queryKey: ['library-sources'],
        queryFn: () => orpcClient.knowledge.sources(),
      });
      void queryClient.prefetchQuery({
        queryKey: ['data-cards', asOf],
        queryFn: () => orpcClient.knowledge.dataCards({ asOf }),
      });
      void queryClient.prefetchQuery({
        queryKey: ['series-catalog'],
        queryFn: async () => {
          const res = await orpcClient.situation.seriesCatalog();
          return (res as { series?: unknown[] })?.series ?? [];
        },
      });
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

  // 单页切换：只做极短的透明度淡入，去掉任何位移，
  // 桌面应用应是内容就位、仅一次轻微显影。
  // 用 layout 阶段写入初始透明度，避免新视图先以全不透明画出一帧再回退，产生闪跳。
  useLayoutEffect(() => {
    if (!mainRef.current) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const ctx = gsap.context(() => {
      gsap.fromTo(
        mainRef.current,
        { opacity: 0.82 },
        { opacity: 1, duration: 0.12, ease: 'power1.out', clearProps: 'opacity' },
      );
    });
    return () => ctx.revert();
  }, [space]);

  // 深链接 ?run=xxx 只对研判页有意义。其他空间带着它时只去掉这个参数，
  // 不再强制跳回研判页——否则用户切到任何页面都会被立刻弹回来。
  useEffect(() => {
    if (search.run && space !== 'investigation') {
      void navigate({
        to: '/$space',
        params: { space },
        search: (prev: Partial<SearchParams>) => {
          const { run: _run, ...rest } = prev;
          return rest;
        },
        replace: true,
      });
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
        if (space !== 'ai') setAiDockOpen(!aiDockOpen);
      }
      if ((e.metaKey || e.ctrlKey) && e.key === '\\') {
        e.preventDefault();
        const ui = useUiStore.getState();
        ui.setSidebarCollapsed(!ui.sidebarCollapsed);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cmdkOpen, setCmdkOpen, aiDockOpen, setAiDockOpen, space]);

  const newInvestigation = useCallback(() => {
    clearRunEvents();
    setCurrentCard(null);
    void navigate({ to: '/$space', params: { space: 'investigation' }, search: {} });
  }, [clearRunEvents, navigate, setCurrentCard]);

  const openDoctor = useCallback(() => setSpace('doctor'), [setSpace]);

  const runAppCommand = useAppCommand();

  // 统一命令表：Cmd+K 与 Copilot 共用同一张带风险等级的表。
  const commandTable = buildCommandTable({
    spaces: (Object.keys(SPACE_META) as SpaceId[]).map((id) => ({
      id,
      label: SPACE_META[id].label,
      hint: SPACE_META[id].hint,
    })),
  });

  const runCommand = useCallback(
    (id: string) => {
      setCmdkOpen(false);
      runAppCommand(id, 'human');
    },
    [runAppCommand, setCmdkOpen],
  );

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
        if (space !== 'ai') setAiDockOpen(!useUiStore.getState().aiDockOpen);
        return;
      }
      if (action.startsWith('space:')) {
        const next = action.slice('space:'.length);
        if (isSpace(next)) setSpace(next);
      }
    };
    window.addEventListener('cbr:menu', onMenu);
    return () => window.removeEventListener('cbr:menu', onMenu);
  }, [newInvestigation, setCmdkOpen, setSpace, space]);

  const healthy = Boolean(status?.kernel_ready);
  const configured = Boolean(status?.llm_configured);
  const statusTone: 'neutral' | 'ok' | 'warn' | 'danger' = statusError
    ? 'danger'
    : status === undefined
      ? 'neutral'
      : !healthy
        ? 'danger'
        : !configured
          ? 'warn'
          : 'ok';
  const statusText = statusError
    ? '服务未响应'
    : status === undefined
      ? '正在连接'
      : !healthy
        ? '引擎未连接'
        : !configured
          ? '模型未配置'
          : '运行正常';

  // 活跃指示条是一条连续的线，在导航项之间滑动，而不是每项各自闪一下。
  // 系统入口独立贴在底部，所以位置统一按 nav 的坐标换算，跨容器也能对准。
  useGSAP(
    () => {
      const indicator = indicatorRef.current;
      const nav = navRef.current;
      if (!indicator || !nav) return;
      const target = nav.querySelector<HTMLElement>(`[data-space="${space}"]`);
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (!target) {
        gsap.to(indicator, { autoAlpha: 0, duration: reduce ? 0 : 0.15 });
        return;
      }
      const navRect = nav.getBoundingClientRect();
      const rect = target.getBoundingClientRect();
      const height = 16;
      const x = rect.left - navRect.left;
      const y = rect.top - navRect.top + (rect.height - height) / 2;
      if (!indicatorPlaced.current || reduce) {
        gsap.set(indicator, { x, y, height, autoAlpha: 1 });
        indicatorPlaced.current = true;
        return;
      }
      gsap.to(indicator, {
        x,
        y,
        height,
        autoAlpha: 1,
        duration: 0.34,
        ease: 'power3.out',
        overwrite: 'auto',
      });
    },
    { dependencies: [space, sidebarCollapsed], scope: navRef },
  );

  // 展开时文字依次归位；收起时不拖泥带水。
  useGSAP(
    () => {
      if (sidebarCollapsed) {
        gsap.set('[data-nav-fade]', { clearProps: 'all' });
        return;
      }
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      gsap.from('[data-nav-fade]', {
        autoAlpha: 0,
        x: -3,
        duration: 0.2,
        stagger: 0.012,
        ease: 'power2.out',
        clearProps: 'all',
      });
    },
    { dependencies: [sidebarCollapsed], scope: navRef },
  );

  const aiActive = space === 'ai';
  const shortcut = modKey === '⌘' ? '⌘J' : 'Ctrl J';

  const aiButton = (
    <button
      type="button"
      data-space="ai"
      onClick={() => setSpace('ai')}
      aria-current={aiActive ? 'page' : undefined}
      aria-label="AI 工作台"
      title={sidebarCollapsed ? 'AI 工作台' : undefined}
      className={`group relative flex h-9 w-full items-center gap-2.5 rounded-md px-2.5 text-dense font-medium transition-colors duration-[var(--dur-fast)] ease-[var(--ease-out)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] ${
        aiActive
          ? 'bg-[var(--surface-elevated)] text-[var(--text-primary)]'
          : 'text-[var(--text-secondary)] hover:bg-[var(--surface-inset)] hover:text-[var(--text-primary)]'
      }`}
    >
      <MessagesSquare className="size-[17px] shrink-0" strokeWidth={aiActive ? 1.9 : 1.6} />
      <span
        aria-hidden={sidebarCollapsed || undefined}
        className={`grid min-w-0 flex-1 overflow-hidden transition-[grid-template-columns] duration-[var(--dur-slow)] ease-[var(--ease-out)] ${
          sidebarCollapsed ? 'grid-cols-[0fr]' : 'grid-cols-[1fr]'
        }`}
      >
        <span data-nav-fade className="min-w-0 overflow-hidden whitespace-nowrap text-left">
          AI 工作台
        </span>
      </span>
    </button>
  );

  if (welcomeOpen) {
    return (
      <TooltipProvider>
        <div className="h-dvh w-screen overflow-hidden bg-[var(--surface-base)] text-body text-[var(--text-primary)]">
          <WelcomeOverlay />
          <Toaster />
        </div>
      </TooltipProvider>
    );
  }

  return (
    <TooltipProvider>
      <div className="flex h-dvh w-screen flex-col overflow-hidden bg-[var(--surface-sunken)] text-body text-[var(--text-primary)]">
        {/* biome-ignore lint/a11y/noStaticElementInteractions: 标题栏双击最大化是桌面惯例，键盘用户走窗口菜单 */}
        <header
          onDoubleClick={(e) => {
            // 双击空白处切换最大化；任何交互控件都不参与。
            if (
              (e.target as HTMLElement).closest(
                'button, a, input, kbd, select, textarea, [role="button"], [role="menuitem"]',
              )
            ) {
              return;
            }
            bridge?.maximize();
          }}
          className={`flex h-12 shrink-0 items-center justify-between gap-4 border-b border-[var(--border-subtle)] bg-[var(--surface-base)] [-webkit-app-region:drag] ${
            showWindowControls ? 'pr-0' : 'pr-2'
          }`}
        >
          <div
            className={`flex min-w-0 items-center gap-2 ${bridge?.platform === 'darwin' ? 'pl-20' : 'pl-2'}`}
          >
            <Tooltip content={`${sidebarCollapsed ? '展开' : '收起'}侧栏（${modKey}\\）`} side="bottom">
              <IconButton
                label={sidebarCollapsed ? '展开侧栏' : '收起侧栏'}
                onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
                className="[-webkit-app-region:no-drag]"
              >
                {sidebarCollapsed ? (
                  <PanelLeftOpen className="size-4" strokeWidth={1.6} />
                ) : (
                  <PanelLeftClose className="size-4" strokeWidth={1.6} />
                )}
              </IconButton>
            </Tooltip>

            <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-[5px] bg-[var(--accent-primary)] text-[var(--accent-ink)]">
              <Activity className="size-3" strokeWidth={2.2} />
            </span>
            <span className="shrink-0 text-body font-semibold tracking-[-0.01em]">CBR-MAW</span>
            <span className="mx-0.5 h-3 w-px shrink-0 bg-[var(--border-default)]" aria-hidden />
            <span className="truncate text-dense text-[var(--text-secondary)]">
              {SPACE_META[space].label}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 [-webkit-app-region:no-drag]">
            <button
              type="button"
              data-tutorial="quick-search"
              onClick={() => setCmdkOpen(true)}
              aria-label="搜索与跳转"
              className="hidden h-7 w-[180px] items-center gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2 text-[var(--text-tertiary)] transition-colors duration-[var(--dur-fast)] ease-[var(--ease-out)] hover:border-[var(--border-default)] hover:text-[var(--text-secondary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] sm:inline-flex xl:w-[220px]"
            >
              <Search className="size-3.5 shrink-0" strokeWidth={1.6} />
              <span className="min-w-0 flex-1 truncate text-left text-dense">搜索</span>
              <Kbd className="shrink-0">{modKey === '⌘' ? '⌘K' : 'Ctrl K'}</Kbd>
            </button>
            <IconButton label="搜索与跳转" onClick={() => setCmdkOpen(true)} className="sm:hidden">
              <Search className="size-4" strokeWidth={1.6} />
            </IconButton>

            <SnapshotBadge asOf={asOf} />

            <AgentPill
              onOpenRun={() => setSpace('investigation')}
              onNewRun={newInvestigation}
              onOpenAi={() => setSpace('ai')}
            />

            {space === 'ai' ? null : (
              <Tooltip content={`${aiDockOpen ? '收起' : '打开'} AI 侧栏（${shortcut}）`} side="bottom">
                <IconButton
                  label={aiDockOpen ? '收起 AI 侧栏' : '打开 AI 侧栏'}
                  aria-pressed={aiDockOpen}
                  onClick={() => setAiDockOpen(!aiDockOpen)}
                  className={aiDockOpen ? 'bg-[var(--surface-elevated)] text-[var(--text-primary)]' : ''}
                >
                  <PanelRight className="size-4" strokeWidth={1.6} />
                </IconButton>
              </Tooltip>
            )}

            <Tooltip content={theme === 'dark' ? '切换到浅色' : '切换到深色'} side="bottom">
              <IconButton label={theme === 'dark' ? '切换到浅色' : '切换到深色'} onClick={toggleTheme}>
                {theme === 'dark' ? (
                  <Sun className="size-4" strokeWidth={1.6} />
                ) : (
                  <Moon className="size-4" strokeWidth={1.6} />
                )}
              </IconButton>
            </Tooltip>

            <WindowControls className="ml-0.5" />
          </div>
        </header>

        {bridgeStatus && bridgeStatus !== 'ready' ? (
          <div
            role="status"
            aria-live="polite"
            className="flex h-7 shrink-0 items-center justify-center border-b border-[var(--border-subtle)] bg-[var(--surface-elevated)] px-3 text-dense text-[var(--text-secondary)]"
          >
            后台服务{bridgeStatus === 'restarting' ? '重启中' : '启动中'}
            ，就绪后会自动继续。
          </div>
        ) : null}

        <div className="flex min-h-0 flex-1 overflow-hidden">
          <SidebarNav
            navRef={navRef}
            indicatorRef={indicatorRef}
            sidebarCollapsed={sidebarCollapsed}
            space={space}
            setSpace={setSpace}
            aiButton={aiButton}
            statusTone={statusTone}
            statusText={statusText}
            model={status?.llm_model ?? null}
            observations={status?.workspace_obs_count ?? 0}
            series={status?.workspace_series_count ?? 0}
            onOpenDoctor={openDoctor}
          />

          {aiDockOpen && space !== 'ai' ? (
            <Group orientation="horizontal" className="min-w-0 flex-1 overflow-hidden">
              <Panel minSize="45%" className="min-w-0">
                <main id="main" ref={mainRef} className="h-full min-w-0 overflow-hidden">
                  <Outlet />
                </main>
              </Panel>
              <Separator className="w-1 shrink-0 cursor-col-resize bg-[var(--border-subtle)] transition-colors hover:bg-[var(--border-strong)]" />
              <Panel defaultSize="28%" minSize="20%" maxSize="45%" className="min-w-0">
                <AiDock />
              </Panel>
            </Group>
          ) : (
            <main id="main" ref={mainRef} className="min-w-0 flex-1 overflow-hidden">
              <Outlet />
            </main>
          )}
        </div>

        <CommandPalette
          open={cmdkOpen}
          onOpenChange={setCmdkOpen}
          commandTable={commandTable}
          onRunCommand={runCommand}
        />
        <TutorialSpotlight />
        <Toaster />
      </div>
    </TooltipProvider>
  );
};
