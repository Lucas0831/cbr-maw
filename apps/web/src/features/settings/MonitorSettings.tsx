import React, { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Bell, CheckCircle2, Clock, Gauge, RotateCcw, Send, Webhook } from 'lucide-react';
import { Badge, Button, Divider, SegmentedControl, Surface } from '@cbr-maw/design-system';
import type { MonitorConfig, NotifyConfig } from '@cbr-maw/contracts';
import { fetchMonitor, updateMonitorConfig } from '../../lib/api';
import { useAppStore } from '../../store/useAppStore';

type NotifyFormat = NotifyConfig['webhookFormat'];

interface NotifyConfigResponse extends NotifyConfig {}

const FIELD =
  'w-full rounded-md border border-[var(--border-default)] bg-[var(--surface-inset)] px-2.5 py-1.5 text-[11px] text-[var(--text-primary)] outline-none placeholder:text-[var(--text-tertiary)] focus:border-[var(--border-strong)]';

const Row: React.FC<{ label: string; hint?: string; children: React.ReactNode }> = ({ label, hint, children }) => (
  <div className="flex items-start justify-between gap-4 py-2.5">
    <div className="min-w-0">
      <div className="text-[11px] font-medium text-[var(--text-primary)]">{label}</div>
      {hint ? <div className="mt-0.5 text-[10px] leading-relaxed text-[var(--text-tertiary)]">{hint}</div> : null}
    </div>
    <div className="shrink-0">{children}</div>
  </div>
);

const Toggle: React.FC<{ value: boolean; onChange: (v: boolean) => void; label: string }> = ({
  value,
  onChange,
  label,
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={value}
    aria-label={label}
    onClick={() => onChange(!value)}
    className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors ${
      value
        ? 'border-[var(--accent-primary)] bg-[var(--text-primary)]'
        : 'border-[var(--border-strong)] bg-[var(--surface-elevated)]'
    }`}
  >
    <span
      className={`pointer-events-none block h-3.5 w-3.5 rounded-full transition-transform duration-150 ${
        value
          ? 'translate-x-[18px] bg-[var(--surface-base)]'
          : 'translate-x-[3px] bg-[var(--text-tertiary)]'
      }`}
    />
  </button>
);

export const MonitorSettings: React.FC = () => {
  const { setWelcomeOpen } = useAppStore();
  const { data: monitor } = useQuery({ queryKey: ['monitor'], queryFn: fetchMonitor, refetchInterval: 30000 });
  const [monitorCfg, setMonitorCfg] = useState<MonitorConfig | null>(null);
  const [notifyCfg, setNotifyCfg] = useState<NotifyConfigResponse | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    if (monitor?.config && !monitorCfg) setMonitorCfg(monitor.config);
  }, [monitor?.config, monitorCfg]);

  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch('/api/notify/config');
        setNotifyCfg((await res.json()) as NotifyConfigResponse);
      } catch {
        setNotifyCfg(null);
      }
    })();
  }, []);

  const saveMonitor = async (patch: Partial<MonitorConfig>) => {
    if (!monitorCfg) return;
    const next = { ...monitorCfg, ...patch };
    setMonitorCfg(next);
    const res = await updateMonitorConfig(patch);
    if (res?.config) setMsg('监测设置已保存');
  };

  const saveNotify = async (patch: Partial<NotifyConfig>) => {
    if (!notifyCfg) return;
    const next = { ...notifyCfg, ...patch };
    setNotifyCfg(next);
    await fetch('/api/notify/config', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    setMsg('告警设置已保存');
  };

  const sendTest = async () => {
    setTesting(true);
    setMsg(null);
    try {
      const res = await fetch('/api/notify/test', { method: 'POST' });
      const data = (await res.json()) as { ok: boolean; errors?: string[]; skippedReason?: string };
      setMsg(
        data.ok
          ? '测试通知已发送（原生 / webhook）'
          : data.skippedReason ?? (data.errors?.join('；') || '发送失败'),
      );
    } catch (err) {
      setMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="space-y-3">
      {/* 监测节奏 */}
      <Surface>
        <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
          <Clock className="h-3.5 w-3.5" strokeWidth={1.5} />
          监测节奏
        </div>
        <p className="mt-1 text-[10px] leading-relaxed text-[var(--text-tertiary)]">
          早间巡检到点自动运行；应用未打开时会在下次启动补跑。盘中新数据先跑 1 秒确定性闸门，跨档才升级为完整协同。
        </p>
        <Divider className="my-2" />
        {monitorCfg ? (
          <>
            <Row label="早间巡检" hint="默认 08:00，需在开盘前拿到隔夜外盘与跨境资金变化">
              <div className="flex items-center gap-2">
                <input
                  type="time"
                  value={monitorCfg.sweepAt}
                  onChange={(e) => void saveMonitor({ sweepAt: e.target.value })}
                  className="rounded-md border border-[var(--border-default)] bg-[var(--surface-inset)] px-2 py-1 font-mono-code text-[11px] text-[var(--text-primary)]"
                />
                <Toggle
                  label="早间巡检开关"
                  value={monitorCfg.sweepEnabled}
                  onChange={(v) => void saveMonitor({ sweepEnabled: v })}
                />
              </div>
            </Row>
            <Row label="盘中数据驱动" hint="有新观测时先跑确定性信号，跨档才升级">
              <Toggle
                label="盘中开关"
                value={monitorCfg.intradayEnabled}
                onChange={(v) => void saveMonitor({ intradayEnabled: v })}
              />
            </Row>
            <Row label="冷却时间" hint="两次完整协同的最小间隔，避免盘中反复烧 token">
              <div className="flex items-center gap-1.5">
                <input
                  type="number"
                  min={5}
                  max={720}
                  value={monitorCfg.cooldownMinutes}
                  onChange={(e) => setMonitorCfg({ ...monitorCfg, cooldownMinutes: Number(e.target.value) })}
                  onBlur={(e) => void saveMonitor({ cooldownMinutes: Number(e.target.value) })}
                  className="w-16 rounded-md border border-[var(--border-default)] bg-[var(--surface-inset)] px-2 py-1 font-mono-code text-[11px]"
                />
                <span className="text-[10px] text-[var(--text-tertiary)]">分钟</span>
              </div>
            </Row>
            <Row label="每日完整协同上限" hint="达到上限后降级为仅确定性信号，并在时间线留痕">
              <div className="flex items-center gap-1.5">
                <input
                  type="number"
                  min={1}
                  max={48}
                  value={monitorCfg.maxFullRunsPerDay}
                  onChange={(e) => setMonitorCfg({ ...monitorCfg, maxFullRunsPerDay: Number(e.target.value) })}
                  onBlur={(e) => void saveMonitor({ maxFullRunsPerDay: Number(e.target.value) })}
                  className="w-16 rounded-md border border-[var(--border-default)] bg-[var(--surface-inset)] px-2 py-1 font-mono-code text-[11px]"
                />
                <span className="text-[10px] text-[var(--text-tertiary)]">次</span>
              </div>
            </Row>
            <Row label="每日 token 预算" hint="0 表示不限制；超限后降级为确定性信号">
              <div className="flex items-center gap-1.5">
                <input
                  type="number"
                  min={0}
                  step={10000}
                  value={monitorCfg.dailyTokenBudget}
                  onChange={(e) => setMonitorCfg({ ...monitorCfg, dailyTokenBudget: Number(e.target.value) })}
                  onBlur={(e) => void saveMonitor({ dailyTokenBudget: Number(e.target.value) })}
                  className="w-28 rounded-md border border-[var(--border-default)] bg-[var(--surface-inset)] px-2 py-1 font-mono-code text-[11px]"
                />
                <span className="text-[10px] text-[var(--text-tertiary)]">tokens</span>
              </div>
            </Row>
            <div className="mt-1 flex items-center gap-2 text-[10px] text-[var(--text-tertiary)]">
              <Gauge className="h-3 w-3" strokeWidth={1.5} />
              今日已用 {monitor?.state?.fullRunsToday ?? 0} 次完整协同 ·{' '}
              {(monitor?.state?.tokensToday ?? 0).toLocaleString()} tokens
            </div>
          </>
        ) : (
          <div className="py-3 text-[11px] text-[var(--text-tertiary)]">正在读取监测配置…</div>
        )}
      </Surface>

      {/* 告警触达 */}
      <Surface>
        <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
          <Bell className="h-3.5 w-3.5" strokeWidth={1.5} />
          告警触达
        </div>
        <p className="mt-1 text-[10px] leading-relaxed text-[var(--text-tertiary)]">
          只发送<strong className="text-[var(--text-secondary)]">实质变化</strong>（等级跨档、主体行动变更、新增未决冲突、概率跨 5pp）。
          无变化时保持静默。
        </p>
        <Divider className="my-2" />
        {notifyCfg ? (
          <>
            <Row label="系统原生通知" hint="桌面端直接弹出，无需配置">
              <Toggle
                label="原生通知开关"
                value={notifyCfg.nativeEnabled}
                onChange={(v) => void saveNotify({ nativeEnabled: v })}
              />
            </Row>
            <Row label="通知最低等级" hint="低于该等级的变化只在应用内展示">
              <SegmentedControl
                ariaLabel="最低等级"
                value={notifyCfg.minLevel}
                onChange={(v) => void saveNotify({ minLevel: v })}
                options={[
                  { value: 'medium', label: '中' },
                  { value: 'high', label: '高' },
                  { value: 'critical', label: '极高' },
                ]}
              />
            </Row>
            <Row label="极高风险要求确认" hint="确认前托盘持续标记，并写入审计链">
              <Toggle
                label="critical 确认开关"
                value={notifyCfg.requireAckForCritical}
                onChange={(v) => void saveNotify({ requireAckForCritical: v })}
              />
            </Row>
            <div className="mt-1 border-t border-[var(--border-subtle)] pt-2.5">
              <label className="mb-1 flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-secondary)]">
                <Webhook className="h-3 w-3" strokeWidth={1.5} />
                Webhook（企业微信 / 飞书 / 钉钉 / 通用）
              </label>
              <div className="flex items-center gap-1.5">
                <input
                  value={notifyCfg.webhookUrl}
                  onChange={(e) => setNotifyCfg({ ...notifyCfg, webhookUrl: e.target.value })}
                  onBlur={(e) => void saveNotify({ webhookUrl: e.target.value })}
                  placeholder="https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=..."
                  className={FIELD}
                />
                <select
                  value={notifyCfg.webhookFormat}
                  onChange={(e) => void saveNotify({ webhookFormat: e.target.value as NotifyFormat })}
                  className="shrink-0 rounded-md border border-[var(--border-default)] bg-[var(--surface-inset)] px-2 py-1.5 text-[11px] text-[var(--text-secondary)]"
                >
                  <option value="wecom">企业微信</option>
                  <option value="feishu">飞书</option>
                  <option value="dingtalk">钉钉</option>
                  <option value="generic">通用 JSON</option>
                </select>
              </div>
            </div>
            <div className="mt-2.5 flex items-center gap-2">
              <Button size="sm" variant="secondary" onClick={() => void sendTest()} disabled={testing}>
                <Send className="h-3 w-3" strokeWidth={1.5} />
                {testing ? '发送中…' : '发送测试通知'}
              </Button>
              {msg ? (
                <span className="flex items-center gap-1 text-[10px] text-[var(--ok-ink)]">
                  <CheckCircle2 className="h-3 w-3" strokeWidth={1.5} />
                  {msg}
                </span>
              ) : null}
            </div>
          </>
        ) : (
          <div className="py-3 text-[11px] text-[var(--text-tertiary)]">正在读取告警配置…</div>
        )}
      </Surface>

      {/* 引导重看 */}
      <Surface>
        <div className="flex items-center justify-between">
          <div>
            <div className="text-[11px] font-medium text-[var(--text-primary)]">新手引导</div>
            <div className="mt-0.5 text-[10px] text-[var(--text-tertiary)]">
              全仿真教程仅首次可用；之后重看为轻量指引（直接在真实数据上标注）。
            </div>
          </div>
          <Button size="sm" variant="secondary" onClick={() => setWelcomeOpen(true)}>
            <RotateCcw className="h-3 w-3" strokeWidth={1.5} />
            重看引导
          </Button>
        </div>
        <div className="mt-2 flex items-center gap-1.5">
          <Badge tone="ok">数据目录 ~/.cbr</Badge>
          <Badge tone="neutral">KD 密钥本地加密</Badge>
        </div>
      </Surface>
    </div>
  );
};
