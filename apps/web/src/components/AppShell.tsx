import React, { useEffect } from 'react';
import { Command } from 'cmdk';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  BookOpen,
  Gauge,
  Compass,
  Database,
  FlaskConical,
  MessageSquarePlus,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings,
  Sun,
  Minus,
  Square,
  X,
} from 'lucide-react';
import { fetchCampaigns, fetchInitStatus, activateCampaign } from '../lib/api';
import { useAppStore, type SpaceId } from '../store/useAppStore';

const NAV_ITEMS: Array<{ id: SpaceId; label: string; icon: React.FC<{ className?: string; strokeWidth?: number }> }> = [
  { id: 'monitor', label: '今日监测', icon: Gauge },
  { id: 'investigation', label: '研判工作台', icon: MessageSquarePlus },
  { id: 'situation', label: '市场态势', icon: Activity },
  { id: 'library', label: '资料库', icon: Database },
  { id: 'experiments', label: '论文实验', icon: FlaskConical },
];

export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    space,
    setSpace,
    theme,
    toggleTheme,
    sidebarCollapsed,
    setSidebarCollapsed,
    cmdkOpen,
    setCmdkOpen,
    runMode,
    setRunMode,
    analysisMode,
    setAnalysisMode,
    activeCampaign,
    setActiveCampaign,
    asOf,
    startTutorial,
    setOnboardingOpen,
    clearChat,
    clearRunEvents,
    setCurrentCard,
  } = useAppStore();

  const { data: status } = useQuery({ queryKey: ['init-status'], queryFn: fetchInitStatus, refetchInterval: 15000 });
  const { data: campaigns = [] } = useQuery({ queryKey: ['campaigns'], queryFn: fetchCampaigns });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdkOpen(!cmdkOpen);
      } else if (e.key === 'Escape' && cmdkOpen) {
        setCmdkOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cmdkOpen, setCmdkOpen]);

  const handleSelectCampaign = async (c: (typeof campaigns)[number]) => {
    await activateCampaign(c.id);
    setActiveCampaign(c);
    setRunMode('campaign');
    setSpace('investigation');
    setCmdkOpen(false);
  };

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[var(--surface-sunken)] text-[var(--text-primary)]">
      {/* 44px 极简一体顶栏 */}
      <header className="flex h-11 shrink-0 items-center justify-between border-b border-[var(--border-default)] bg-[var(--surface-base)] px-3 [-webkit-app-region:drag]">
        <div className="flex items-center gap-2.5 [-webkit-app-region:no-drag]">
          <button
            type="button"
            onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
            aria-label="切换侧栏"
            className="rounded p-1 text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]"
          >
            {sidebarCollapsed ? <PanelLeftOpen className="h-4 w-4" strokeWidth={1.5} /> : <PanelLeftClose className="h-4 w-4" strokeWidth={1.5} />}
          </button>
          <span className="text-xs font-semibold tracking-tight">CBR-MAW</span>

          <div className="ml-2 flex items-center rounded-md border border-[var(--border-default)] bg-[var(--surface-inset)] p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setRunMode('campaign')}
              className={`rounded px-2 py-0.5 transition-colors ${
                runMode === 'campaign'
                  ? 'bg-[var(--surface-elevated)] font-medium text-[var(--text-primary)]'
                  : 'text-[var(--text-tertiary)] hover:text-[var(--text-secondary)]'
              }`}
            >
              历史推演
            </button>
            <button
              type="button"
              onClick={() => setRunMode('live')}
              className={`rounded px-2 py-0.5 transition-colors ${
                runMode === 'live'
                  ? 'bg-[var(--surface-elevated)] font-medium text-[var(--text-primary)]'
                  : 'text-[var(--text-tertiary)] hover:text-[var(--text-secondary)]'
              }`}
            >
              实时监测
            </button>
          </div>

          <span className="hidden font-mono-code text-[11px] text-[var(--text-tertiary)] md:inline">
            {runMode === 'campaign' && activeCampaign ? `${activeCampaign.title} · ${activeCampaign.date}` : `时点 ${asOf.slice(0, 10)}`}
          </span>
        </div>

        <div className="flex items-center gap-2 [-webkit-app-region:no-drag]">
          <select
            value={analysisMode}
            onChange={(e) => setAnalysisMode(e.target.value as typeof analysisMode)}
            aria-label="协作模式"
            className="rounded-md border border-[var(--border-default)] bg-[var(--surface-inset)] px-2 py-1 text-[11px] text-[var(--text-secondary)] outline-none"
          >
            <option value="collaborative">三主体协同 (R0–R5)</option>
            <option value="independent">三主体独立对照</option>
            <option value="single">单智能体基准</option>
          </select>

          <button
            type="button"
            onClick={() => setCmdkOpen(true)}
            className="hidden items-center gap-1.5 rounded-md border border-[var(--border-default)] bg-[var(--surface-inset)] px-2.5 py-1 text-[11px] text-[var(--text-tertiary)] hover:border-[var(--border-strong)] hover:text-[var(--text-secondary)] sm:inline-flex"
          >
            <Search className="h-3 w-3" strokeWidth={1.5} />
            <span>命令面板</span>
            <kbd className="font-mono-code text-[10px]">Ctrl K</kbd>
          </button>

          <div
            title={status?.kernel_ready ? '量化内核与模型就绪' : '点击设置检查引擎状态'}
            className="flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] px-2 py-1 text-[11px] text-[var(--text-secondary)]"
          >
            <span className={`h-1.5 w-1.5 rounded-full ${status?.kernel_ready ? 'bg-[var(--ok-solid)]' : 'bg-[var(--warn-solid)]'}`} />
            <span className="hidden lg:inline">{status?.kernel_ready ? '引擎就绪' : '待唤醒'}</span>
          </div>

          <button
            type="button"
            onClick={startTutorial}
            title="重看新手引导"
            className="rounded p-1.5 text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]"
          >
            <Compass className="h-3.5 w-3.5" strokeWidth={1.5} />
          </button>

          <button
            type="button"
            onClick={toggleTheme}
            title="切换深浅色"
            className="rounded p-1.5 text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]"
          >
            {theme === 'dark' ? <Sun className="h-3.5 w-3.5" strokeWidth={1.5} /> : <Moon className="h-3.5 w-3.5" strokeWidth={1.5} />}
          </button>

          {typeof window !== 'undefined' && (window as unknown as { cbrDesktop?: { minimize: () => void; maximize: () => void; close: () => void } }).cbrDesktop && (
            <div className="ml-1 flex items-center border-l border-[var(--border-subtle)] pl-2">
              <button
                type="button"
                onClick={() => (window as unknown as { cbrDesktop: { minimize: () => void } }).cbrDesktop.minimize()}
                aria-label="最小化"
                className="rounded p-1 text-[var(--text-tertiary)] hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]"
              >
                <Minus className="h-3.5 w-3.5" strokeWidth={1.5} />
              </button>
              <button
                type="button"
                onClick={() => (window as unknown as { cbrDesktop: { maximize: () => void } }).cbrDesktop.maximize()}
                aria-label="最大化"
                className="rounded p-1 text-[var(--text-tertiary)] hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]"
              >
                <Square className="h-3 w-3" strokeWidth={1.5} />
              </button>
              <button
                type="button"
                onClick={() => (window as unknown as { cbrDesktop: { close: () => void } }).cbrDesktop.close()}
                aria-label="关闭"
                className="rounded p-1 text-[var(--text-tertiary)] hover:bg-[var(--danger-tint)] hover:text-[var(--danger-ink)]"
              >
                <X className="h-3.5 w-3.5" strokeWidth={1.5} />
              </button>
            </div>
          )}
        </div>
      </header>

      {/* 主体：左侧细导航 + 右侧工作区 */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <aside
          className={`flex shrink-0 flex-col justify-between border-r border-[var(--border-default)] bg-[var(--surface-base)] transition-all ${
            sidebarCollapsed ? 'w-14' : 'w-56'
          }`}
        >
          <div className="flex flex-col gap-1 p-2">
            <button
              type="button"
              onClick={() => {
                clearChat();
                clearRunEvents();
                setCurrentCard(null);
                setSpace('investigation');
              }}
              className="mb-2 flex items-center justify-center gap-2 rounded-lg bg-[var(--accent-primary)] px-2.5 py-1.5 text-xs font-medium text-[var(--accent-ink)] tactile-press"
            >
              <MessageSquarePlus className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} />
              {!sidebarCollapsed && <span>新建研判</span>}
            </button>

            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = space === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSpace(item.id)}
                  className={`flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-xs transition-colors ${
                    active
                      ? 'bg-[var(--surface-elevated)] font-medium text-[var(--text-primary)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)]/60 hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" strokeWidth={1.5} />
                  {!sidebarCollapsed && <span>{item.label}</span>}
                </button>
              );
            })}

            {!sidebarCollapsed && (
              <div className="mt-4 border-t border-[var(--border-subtle)] pt-3">
                <div className="px-2 text-[10px] font-medium uppercase tracking-wider text-[var(--text-tertiary)]">
                  历史危机档案
                </div>
                <div className="mt-1.5 space-y-0.5">
                  {campaigns.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => handleSelectCampaign(c)}
                      className={`flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-[11px] transition-colors ${
                        activeCampaign?.id === c.id && runMode === 'campaign'
                          ? 'bg-[var(--surface-elevated)] text-[var(--text-primary)]'
                          : 'text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)]/50'
                      }`}
                    >
                      <span className="truncate">{c.title}</span>
                      <span className="font-mono-code text-[10px] text-[var(--text-tertiary)]">{c.date.slice(0, 4)}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="border-t border-[var(--border-subtle)] p-2 space-y-1">
            <button
              type="button"
              onClick={() => setOnboardingOpen(true)}
              className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-xs text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]"
            >
              <BookOpen className="h-4 w-4 shrink-0" strokeWidth={1.5} />
              {!sidebarCollapsed && <span>开局档案室</span>}
            </button>
            <button
              type="button"
              onClick={() => setSpace('settings')}
              className={`flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-xs ${
                space === 'settings'
                  ? 'bg-[var(--surface-elevated)] font-medium text-[var(--text-primary)]'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Settings className="h-4 w-4 shrink-0" strokeWidth={1.5} />
              {!sidebarCollapsed && <span>设置与诊断</span>}
            </button>
          </div>
        </aside>

        <main className="min-w-0 flex-1 overflow-hidden">{children}</main>
      </div>

      {/* Ctrl+K 全局命令面板 */}
      {cmdkOpen && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 pt-24 backdrop-blur-[2px]"
          onClick={() => setCmdkOpen(false)}
        >
          <div
            className="w-full max-w-lg overflow-hidden rounded-xl border border-[var(--border-strong)] bg-[var(--surface-base)] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <Command className="w-full">
              <div className="flex items-center border-b border-[var(--border-subtle)] px-3">
                <Search className="mr-2 h-4 w-4 text-[var(--text-tertiary)]" strokeWidth={1.5} />
                <Command.Input
                  placeholder="输入指令、切换空间或选择历史危机..."
                  className="h-10 w-full bg-transparent text-xs text-[var(--text-primary)] outline-none placeholder:text-[var(--text-tertiary)]"
                />
              </div>
              <Command.List className="max-h-72 overflow-y-auto p-2 text-xs">
                <Command.Empty className="py-6 text-center text-[var(--text-tertiary)]">未找到匹配指令</Command.Empty>
                <Command.Group heading="工作空间" className="text-[10px] text-[var(--text-tertiary)]">
                  {NAV_ITEMS.map((item) => (
                    <Command.Item
                      key={item.id}
                      onSelect={() => {
                        setSpace(item.id);
                        setCmdkOpen(false);
                      }}
                      className="mt-1 flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-[var(--text-primary)] aria-selected:bg-[var(--surface-elevated)]"
                    >
                      <item.icon className="h-3.5 w-3.5" strokeWidth={1.5} />
                      <span>前往 {item.label}</span>
                    </Command.Item>
                  ))}
                </Command.Group>
                <Command.Group heading="历史危机推演" className="mt-2 text-[10px] text-[var(--text-tertiary)]">
                  {campaigns.map((c) => (
                    <Command.Item
                      key={c.id}
                      onSelect={() => handleSelectCampaign(c)}
                      className="mt-1 flex cursor-pointer items-center justify-between rounded-md px-2.5 py-1.5 text-[var(--text-primary)] aria-selected:bg-[var(--surface-elevated)]"
                    >
                      <span>{c.title}</span>
                      <span className="font-mono-code text-[10px] text-[var(--text-tertiary)]">{c.date}</span>
                    </Command.Item>
                  ))}
                </Command.Group>
              </Command.List>
            </Command>
          </div>
        </div>
      )}
    </div>
  );
};
