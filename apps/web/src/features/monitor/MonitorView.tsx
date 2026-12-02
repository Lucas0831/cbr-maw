import React from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Database,
  RefreshCw,
  ShieldAlert,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { Badge, Button, EmptyState, Metric, SegmentedControl, Skeleton, Surface } from '@cbr-maw/design-system';
import type { DecisionCard } from '@cbr-maw/contracts';
import { EChartBox } from '../../components/EChartBox';
import { fetchMonitor, fetchInitStatus, fetchSituationOverview } from '../../lib/api';
import { useCssVars } from '../../lib/useCssVar';
import { useAppStore } from '../../store/useAppStore';

const RISK_TONE: Record<string, 'ok' | 'warn' | 'danger' | 'info'> = {
  low: 'info',
  medium: 'warn',
  high: 'danger',
  critical: 'danger',
};

const RISK_ZH: Record<string, string> = {
  low: '蓝色低风险',
  medium: '黄色中度风险',
  high: '橙色高风险',
  critical: '红色极高风险',
};

function fmtPct(v: number | null | undefined): string {
  return typeof v === 'number' ? `${(v * 100).toFixed(1)}%` : '—';
}

function fmtAgo(iso: string | null | undefined): string {
  if (!iso) return '尚未运行';
  const ms = Date.now() - new Date(iso).getTime();
  const min = Math.round(ms / 60000);
  if (min < 1) return '刚刚';
  if (min < 60) return `${min} 分钟前`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} 小时前`;
  return `${Math.round(h / 24)} 天前`;
}

/** 变化行：只呈现真正发生变化的事实，不堆砌未变化字段。 */
const DeltaRow: React.FC<{ label: string; from: string; to: string; tone?: 'ok' | 'warn' | 'danger' }> = ({
  label,
  from,
  to,
  tone = 'warn',
}) => (
  <div className="flex items-center justify-between gap-3 rounded-md bg-[var(--surface-inset)] px-2.5 py-1.5">
    <span className="text-[11px] text-[var(--text-tertiary)]">{label}</span>
    <span className="flex items-center gap-1.5 font-mono-code text-[11px]">
      <span className="text-[var(--text-tertiary)] line-through">{from}</span>
      <ArrowRight className="h-3 w-3 text-[var(--text-tertiary)]" strokeWidth={1.5} />
      <Badge tone={tone} pill={false}>
        {to}
      </Badge>
    </span>
  </div>
);

export const MonitorView: React.FC = () => {
  const { setSpace, setCurrentCard, activeCampaign } = useAppStore();
  const [range, setRange] = React.useState<'today' | 'week'>('today');
  // ECharts 不解析 CSS 变量，必须取实际色值。
  const chartColors = useCssVars({
    line: '--info-solid',
    area: '--info-tint',
    axis: '--border-default',
    grid: '--border-subtle',
    label: '--text-tertiary',
  });

  const { data: status } = useQuery({ queryKey: ['init-status'], queryFn: fetchInitStatus, refetchInterval: 30000 });
  const { data, isLoading, refetch, isFetching } = useQuery({
    queryKey: ['monitor'],
    queryFn: fetchMonitor,
    refetchInterval: 60000,
  });

  const asOfForChart = data?.latest?.as_of ?? new Date().toISOString();
  const { data: situation } = useQuery({
    queryKey: ['monitor-cfsi', asOfForChart],
    queryFn: () => fetchSituationOverview(asOfForChart),
    staleTime: 5 * 60 * 1000,
  });
  const allHistoryPoints = (situation?.history?.rows ?? []) as Array<Record<string, unknown>>;
  // 时间范围只影响图表窗口：今日=最近 21 个点，本周=最近 60 个点。
  const historyPoints = allHistoryPoints.slice(range === 'today' ? -21 : -60);

  const latest: DecisionCard | null = data?.latest ?? null;
  const delta = data?.delta ?? null;
  const coverage = latest?.coverage ?? null;
  const stats = data?.ledger?.stats;

  const openCard = () => {
    if (latest) {
      setCurrentCard(latest);
      setSpace('investigation');
    }
  };

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-[1100px] space-y-4 px-6 py-5">
        {/* ── 头部：一句话回答"现在怎么样" ── */}
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-base font-semibold text-[var(--text-primary)]">今日风险监测</h1>
              {coverage ? (
                <Badge tone={coverage.tier === 'official' ? 'ok' : coverage.tier === 'reference' ? 'warn' : 'danger'}>
                  {coverage.tier === 'official' ? '正式口径' : coverage.tier === 'reference' ? '参考级' : '数据不足'}
                  {' · '}
                  {coverage.dims_covered}/{coverage.dims_total} 维
                </Badge>
              ) : null}
            </div>
            <p className="mt-1 flex items-center gap-1.5 font-mono-code text-[11px] text-[var(--text-tertiary)]">
              <Clock className="h-3 w-3" strokeWidth={1.5} />
              上次研判 {fmtAgo(data?.state?.lastFullRunAt)}
              {data?.config?.sweepAt ? ` · 每日 ${data.config.sweepAt} 自动巡检` : ''}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <SegmentedControl
              ariaLabel="时间范围"
              value={range}
              onChange={setRange}
              options={[
                { value: 'today', label: '今日' },
                { value: 'week', label: '本周' },
              ]}
            />
            <Button variant="secondary" size="sm" onClick={() => void refetch()} disabled={isFetching}>
              <RefreshCw className={`h-3 w-3 ${isFetching ? 'animate-spin' : ''}`} strokeWidth={1.5} />
              刷新
            </Button>
          </div>
        </header>

        {/* ── 数据覆盖不足：可操作缺口卡片 ── */}
        {coverage && coverage.tier !== 'official' ? (
          <Surface className="border-[var(--warn-border)] bg-[var(--warn-tint)]">
            <div className="flex items-start gap-2">
              <Database className="mt-0.5 h-4 w-4 shrink-0 text-[var(--warn-ink)]" strokeWidth={1.5} />
              <div className="min-w-0 flex-1">
                <div className="text-xs font-medium text-[var(--warn-ink)]">
                  当前为参考级，不产生正式告警、不进入命中台账
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                  缺 {coverage.gaps.length} 个维度：
                  {coverage.gaps.map((g) => g.dimension).join('、')}。补齐后自动恢复正式口径。
                </p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {coverage.gaps.map((g) => (
                    <Button
                      key={g.dimension}
                      size="sm"
                      variant="secondary"
                      onClick={() => setSpace('library')}
                    >
                      {g.dimension} · 去补齐
                    </Button>
                  ))}
                </div>
              </div>
            </div>
          </Surface>
        ) : null}

        {/* ── 核心：变化优先 ── */}
        <section className="grid grid-cols-1 gap-3 lg:grid-cols-3">
          <Surface className="lg:col-span-2">
            <div className="mb-2.5 flex items-center justify-between">
              <h2 className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                <Activity className="h-3.5 w-3.5" strokeWidth={1.5} />
                相较上次的变化
              </h2>
              {delta?.has_baseline ? (
                <span className="font-mono-code text-[10px] text-[var(--text-tertiary)]">
                  基准 {fmtAgo(delta.baseline_at)}
                </span>
              ) : null}
            </div>

            {isLoading ? (
              <div className="space-y-2">
                <Skeleton className="h-9 w-full" />
                <Skeleton className="h-9 w-full" />
              </div>
            ) : !delta ? (
              <EmptyState
                icon={<Activity className="h-6 w-6" strokeWidth={1.5} />}
                title="还没有研判记录"
                description="系统会在每日巡检时自动运行一次；也可以现在手动开始一次协同研判。"
                action={
                  <Button variant="primary" size="sm" onClick={() => setSpace('investigation')}>
                    开始研判
                  </Button>
                }
              />
            ) : !delta.has_baseline ? (
              <EmptyState
                icon={<CheckCircle2 className="h-6 w-6" strokeWidth={1.5} />}
                title="首次研判已完成"
                description="从下一次开始，这里会显示相较上次的风险等级、三主体行动与分期限概率变化。"
              />
            ) : !delta.material ? (
              <div className="flex items-start gap-2 rounded-lg bg-[var(--surface-inset)] px-3 py-2.5">
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--ok-ink)]" strokeWidth={1.5} />
                <div>
                  <div className="text-[11px] font-medium text-[var(--text-primary)]">无实质变化</div>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--text-tertiary)]">
                    {delta.quiet_reason}
                  </p>
                </div>
              </div>
            ) : (
              <div className="space-y-1.5">
                {delta.conclusions.risk_level ? (
                  <DeltaRow
                    label="风险等级"
                    from={RISK_ZH[delta.conclusions.risk_level.from] ?? delta.conclusions.risk_level.from}
                    to={RISK_ZH[delta.conclusions.risk_level.to] ?? delta.conclusions.risk_level.to}
                    tone={RISK_TONE[delta.conclusions.risk_level.to] === 'danger' ? 'danger' : 'warn'}
                  />
                ) : null}
                {delta.conclusions.actions.map((a) => (
                  <DeltaRow key={a.role} label={`${a.role} 行动`} from={a.from} to={a.to} />
                ))}
                {delta.conclusions.horizons.h5 !== null ? (
                  <DeltaRow
                    label="5 日概率"
                    from={fmtPct((latest?.horizon_probs.h5 ?? 0) - delta.conclusions.horizons.h5!)}
                    to={fmtPct(latest?.horizon_probs.h5)}
                  />
                ) : null}
                {delta.conclusions.conflicts_added > 0 ? (
                  <div className="flex items-center gap-1.5 rounded-md bg-[var(--warn-tint)] px-2.5 py-1.5 text-[11px] text-[var(--warn-ink)]">
                    <AlertTriangle className="h-3 w-3" strokeWidth={1.5} />
                    新增 {delta.conclusions.conflicts_added} 项未决跨主体冲突
                  </div>
                ) : null}

                {/* 归因：只陈述事实与证据编号 */}
                {delta.attributions.length > 0 ? (
                  <div className="mt-2 border-t border-[var(--border-subtle)] pt-2">
                    <div className="mb-1 text-[10px] font-medium uppercase tracking-wider text-[var(--text-tertiary)]">
                      归因（可核验）
                    </div>
                    <ul className="space-y-1">
                      {delta.attributions.slice(0, 4).map((a, i) => (
                        <li key={i} className="flex items-start gap-1.5 text-[11px] text-[var(--text-secondary)]">
                          <span className="mt-1 h-1 w-1 shrink-0 rounded-full bg-[var(--text-tertiary)]" />
                          <span>
                            {a.statement}
                            {a.evidence_ids.length > 0 ? (
                              <span className="ml-1 font-mono-code text-[10px] text-[var(--info-ink)]">
                                [{a.evidence_ids.slice(0, 3).join(', ')}]
                              </span>
                            ) : null}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            )}
          </Surface>

          {/* ── 当前状态摘要 ── */}
          <Surface>
            <h2 className="mb-2.5 text-xs font-semibold text-[var(--text-primary)]">当前状态</h2>
            {latest ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Badge tone={RISK_TONE[latest.risk_level] ?? 'neutral'}>{RISK_ZH[latest.risk_level]}</Badge>
                  <span className="font-mono-code text-[11px] tabular-nums text-[var(--text-secondary)]">
                    置信度 {latest.confidence.toFixed(2)}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      ['5 日', latest.horizon_probs.h5],
                      ['10 日', latest.horizon_probs.h10],
                      ['20 日', latest.horizon_probs.h20],
                    ] as const
                  ).map(([label, v]) => (
                    <div key={label} className="rounded-md bg-[var(--surface-inset)] px-2 py-1.5">
                      <div className="text-[10px] text-[var(--text-tertiary)]">{label}</div>
                      <div className="mt-0.5 text-xs font-semibold tabular-nums text-[var(--text-primary)]">
                        {fmtPct(v)}
                      </div>
                    </div>
                  ))}
                </div>
                <Button variant="secondary" size="sm" className="w-full" onClick={openCard}>
                  查看完整决策卡
                  <ArrowRight className="h-3 w-3" strokeWidth={1.5} />
                </Button>
              </div>
            ) : (
              <p className="text-[11px] text-[var(--text-tertiary)]">尚无研判结果。</p>
            )}
          </Surface>
        </section>

        {/* ── CFSI 走势：趋势比单点更有信息量 ── */}
        {historyPoints.length > 1 ? (
          <Surface>
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-xs font-semibold text-[var(--text-primary)]">压力指数走势</h2>
              <span className="font-mono-code text-[10px] text-[var(--text-tertiary)]">
                最近 {historyPoints.length} 个采样点 · 0–100 为训练期经验压力分位
              </span>
            </div>
            <EChartBox
              className="h-40 w-full"
              option={{
                animationDuration: 420,
                grid: { left: 34, right: 12, top: 10, bottom: 20 },
                xAxis: {
                  type: 'category',
                  data: historyPoints.map((r) => String(r.as_of ?? r.obs_date ?? r.date ?? '')),
                  axisLine: { lineStyle: { color: chartColors.axis } },
                  axisLabel: { color: chartColors.label, fontSize: 9, hideOverlap: true },
                },
                yAxis: {
                  type: 'value',
                  min: 0,
                  max: 100,
                  splitLine: { lineStyle: { color: chartColors.grid } },
                  axisLabel: { color: chartColors.label, fontSize: 9 },
                },
                tooltip: { trigger: 'axis' },
                series: [
                  {
                    name: 'CFSI',
                    type: 'line',
                    smooth: 0.25,
                    showSymbol: false,
                    lineStyle: { width: 1.6, color: chartColors.line },
                    areaStyle: { color: chartColors.area },
                    data: historyPoints.map((r) => Number(r.cfsi ?? 0)),
                  },
                ],
              }}
            />
          </Surface>
        ) : null}

        {/* ── 命中台账：把"该不该信"变成事实 ── */}
        <Surface>
          <div className="mb-2.5 flex items-center justify-between">
            <h2 className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
              <ShieldAlert className="h-3.5 w-3.5" strokeWidth={1.5} />
              在线命中台账
            </h2>
            <span className="font-mono-code text-[10px] text-[var(--text-tertiary)]">
              已登记 {stats?.total ?? 0} 次 · 已结算 {stats?.settled ?? 0} 次
            </span>
          </div>
          {!stats || stats.total === 0 ? (
            <p className="text-[11px] leading-relaxed text-[var(--text-tertiary)]">
              台账随每次正式口径研判自动登记，并在 5/10/20 个交易日后自动结算。
              参考级研判不计入，避免不同数据口径混在一起统计。
            </p>
          ) : (
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  ['5 日', stats.hit_rate.h5, stats.false_alarm.h5, stats.miss.h5],
                  ['10 日', stats.hit_rate.h10, stats.false_alarm.h10, stats.miss.h10],
                  ['20 日', stats.hit_rate.h20, stats.false_alarm.h20, stats.miss.h20],
                ] as const
              ).map(([label, hit, fa, miss]) => (
                <div key={label} className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] p-2.5">
                  <div className="flex items-baseline justify-between">
                    <span className="text-[10px] text-[var(--text-tertiary)]">{label}窗口</span>
                    <span className="text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                      {hit === null ? '—' : `${(hit * 100).toFixed(0)}%`}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center justify-between font-mono-code text-[10px] text-[var(--text-tertiary)]">
                    <span>命中率</span>
                    <span className="flex gap-2">
                      <span>误报 {fa === null ? '—' : `${(fa * 100).toFixed(0)}%`}</span>
                      <span>漏报 {miss === null ? '—' : `${(miss * 100).toFixed(0)}%`}</span>
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Surface>

        {/* ── 系统状态 ── */}
        <div className="flex flex-wrap items-center gap-3 text-[10px] text-[var(--text-tertiary)]">
          <span className="flex items-center gap-1">
            <span
              className={`h-1.5 w-1.5 rounded-full ${status?.kernel_ready ? 'bg-[var(--ok-solid)]' : 'bg-[var(--warn-solid)]'}`}
            />
            引擎 {status?.kernel_ready ? '就绪' : '待唤醒'}
          </span>
          <span className="flex items-center gap-1">
            <span
              className={`h-1.5 w-1.5 rounded-full ${status?.llm_configured ? 'bg-[var(--ok-solid)]' : 'bg-[var(--danger-solid)]'}`}
            />
            模型 {status?.llm_configured ? '已配置' : '未配置'}
          </span>
          <span className="flex items-center gap-1">
            <span
              className={`h-1.5 w-1.5 rounded-full ${status?.jev_available ? 'bg-[var(--ok-solid)]' : 'bg-[var(--warn-solid)]'}`}
            />
            语义裁判 {status?.jev_available ? '可用' : '回退规则'}
          </span>
          {activeCampaign ? <span>当前档案：{activeCampaign.title}</span> : null}
          <span className="ml-auto font-mono-code">
            数据目录：{data?.dataHome ?? '~/.cbr'}
          </span>
        </div>
      </div>
    </div>
  );
};
