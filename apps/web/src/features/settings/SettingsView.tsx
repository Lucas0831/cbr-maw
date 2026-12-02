import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, Compass } from 'lucide-react';
import { fetchInitStatus, verifyLlmKey } from '../../lib/api';
import { MonitorSettings } from './MonitorSettings';
import { useAppStore } from '../../store/useAppStore';

export const SettingsView: React.FC = () => {
  const { theme, toggleTheme, colorConvention, setColorConvention, setOnboardingOpen } = useAppStore();
  const [tab, setTab] = useState<'general' | 'monitor' | 'advanced'>('general');
  const [apiKey, setApiKey] = useState('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const { data: status, refetch } = useQuery({ queryKey: ['init-status'], queryFn: fetchInitStatus });
  const { data: diag } = useQuery({
    queryKey: ['diagnostics'],
    queryFn: async () => (await fetch('/api/diagnostics')).json(),
    enabled: tab === 'advanced',
  });

  const handleSaveKey = async () => {
    const res = await verifyLlmKey({ apiKey: apiKey || undefined });
    setStatusMsg(res.ok ? `密钥校验通过（${res.model}，${res.latencyMs}ms）` : res.error ?? '校验失败');
    await refetch();
  };

  return (
    <div className="h-full space-y-5 overflow-y-auto p-6">
      <div className="flex items-center gap-2 border-b border-[var(--border-subtle)] pb-3">
        <button
          type="button"
          onClick={() => setTab('general')}
          className={`rounded-md px-3 py-1.5 text-xs font-medium ${
            tab === 'general' ? 'bg-[var(--surface-elevated)] text-[var(--text-primary)]' : 'text-[var(--text-secondary)]'
          }`}
        >
          常规与模型
        </button>
        <button
          type="button"
          onClick={() => setTab('monitor')}
          className={`rounded-md px-3 py-1.5 text-xs font-medium ${
            tab === 'monitor' ? 'bg-[var(--surface-elevated)] text-[var(--text-primary)]' : 'text-[var(--text-secondary)]'
          }`}
        >
          监测与告警
        </button>
        <button
          type="button"
          onClick={() => setTab('advanced')}
          className={`rounded-md px-3 py-1.5 text-xs font-medium ${
            tab === 'advanced' ? 'bg-[var(--surface-elevated)] text-[var(--text-primary)]' : 'text-[var(--text-secondary)]'
          }`}
        >
          高级设置与诊断
        </button>
      </div>

      {tab === 'monitor' ? (
        <div className="max-w-2xl">
          <MonitorSettings />
        </div>
      ) : tab === 'general' ? (
        <div className="max-w-xl space-y-4">
          <div className="surface-card space-y-3 p-4">
            <h3 className="text-xs font-semibold text-[var(--text-primary)]">模型连接与密钥</h3>
            <p className="text-[11px] text-[var(--text-tertiary)]">
              当前状态：{status?.llm_configured ? `已配置 (${status.llm_masked_key})` : '未配置'}
            </p>
            <div className="flex gap-2">
              <input
                type="password"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder="输入新的 API 密钥（sk-...）"
                className="flex-1 rounded-lg border border-[var(--border-default)] bg-[var(--surface-inset)] px-3 py-1.5 font-mono-code text-xs text-[var(--text-primary)] outline-none"
              />
              <button
                type="button"
                onClick={handleSaveKey}
                className="rounded-lg bg-[var(--accent-primary)] px-3 py-1.5 text-xs font-medium text-[var(--accent-ink)]"
              >
                验证保存
              </button>
            </div>
            {statusMsg && (
              <div className="flex items-center gap-1.5 text-xs text-[var(--ok-ink)]">
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>{statusMsg}</span>
              </div>
            )}
          </div>

          <div className="surface-card space-y-3 p-4">
            <h3 className="text-xs font-semibold text-[var(--text-primary)]">界面与金融显示约定</h3>
            <div className="flex items-center justify-between text-xs">
              <span className="text-[var(--text-secondary)]">外观主题</span>
              <button
                type="button"
                onClick={toggleTheme}
                className="rounded-md border border-[var(--border-default)] px-2.5 py-1 text-[var(--text-primary)]"
              >
                {theme === 'dark' ? '深色模式 (Obsidian)' : '浅色模式 (Geist)'}
              </button>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-[var(--text-secondary)]">涨跌配色约定</span>
              <select
                value={colorConvention}
                onChange={(e) => setColorConvention(e.target.value as typeof colorConvention)}
                className="rounded-md border border-[var(--border-default)] bg-[var(--surface-inset)] px-2.5 py-1 text-xs text-[var(--text-primary)]"
              >
                <option value="cn">中国惯例（红涨绿跌）</option>
                <option value="intl">国际惯例（绿涨红跌）</option>
                <option value="mono">单色打印 / 色觉无障碍</option>
              </select>
            </div>
            <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-3 text-xs">
              <span className="text-[var(--text-secondary)]">开局与历史推演引导</span>
              <button
                type="button"
                onClick={() => setOnboardingOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-default)] px-2.5 py-1 text-[var(--text-primary)]"
              >
                <Compass className="h-3.5 w-3.5" />
                <span>重新打开开局引导</span>
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="max-w-2xl space-y-3 text-xs">
          <div className="surface-card p-4">
            <div className="font-semibold text-[var(--text-primary)]">本地引擎与诊断信息</div>
            <div className="mt-2 space-y-1 font-mono-code text-[11px] text-[var(--text-secondary)]">
              <div>kernel_ready: {String(diag?.kernel_ready ?? false)}</div>
              <div>collector_ready: {String(diag?.collector_ready ?? false)}</div>
              <div>data_home: {String(diag?.data_home ?? '')}</div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
