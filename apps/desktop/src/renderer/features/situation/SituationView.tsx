import {
  Alert,
  Badge,
  Button,
  EmptyState,
  PageHeader,
  RiskBadge,
  riskMeta,
  Skeleton,
  Surface,
} from '@cbr-maw/design-system';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { Activity, AlertTriangle, ArrowRight, Clock, Database, GitBranch, RefreshCw } from 'lucide-react';
import React from 'react';
import { EChartBox } from '../../components/EChartBox';
import { useSetSpace } from '../../lib/nav';
import { orpcClient } from '../../lib/orpc';
import type { SituationDimension, SituationOverview } from '../../lib/types';
import { useCssVars } from '../../lib/useCssVar';
import { useCaseStore } from '../../store/case';
import { useRegisterPageContext, useRegisterViewContext } from '../../store/pageContext';
import { fmtAgo, SituationDetails } from './SituationDetails';

const DIM_ORDER = ['equity', 'bond', 'credit', 'fx', 'crossborder', 'global'] as const;

const DIM_LABEL: Record<string, string> = {
  equity: '股票市场',
  bond: '债券与资金面',
  credit: '信用溢价',
  fx: '人民币汇率',
  crossborder: '跨境资金',
  global: '全球传导',
};

function fmtTime(iso: string): string {
  return new Date(iso).toLocaleString('zh-CN', { dateStyle: 'medium', timeStyle: 'short' });
}

/** 维度值可能是 0–1 的标准化压力，也可能是 0–100 的分位；统一到 0–100。 */
function toScore(value: number | null | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, value <= 1 ? value * 100 : value));
}

function parseDimRecord(raw: unknown): Record<string, number> {
  let value: unknown = raw;
  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw);
    } catch {
      return {};
    }
  }
  if (!value || typeof value !== 'object') return {};
  const out: Record<string, number> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (typeof item === 'number') out[key] = item;
    else if (item && typeof item === 'object' && typeof (item as { value?: unknown }).value === 'number') {
      out[key] = (item as { value: number }).value;
    }
  }
  return out;
}

const DimBar: React.FC<{ value: number; tone: 'danger' | 'warn' | 'info' }> = ({ value, tone }) => (
  <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-inset)]" aria-hidden>
    <div
      className={`h-full rounded-full ${
        tone === 'danger'
          ? 'bg-[var(--danger-solid)]'
          : tone === 'warn'
            ? 'bg-[var(--warn-solid)]'
            : 'bg-[var(--info-solid)]'
      }`}
      style={{ width: `${Math.max(2, value)}%` }}
    />
  </div>
);

const SectionHead: React.FC<{
  icon?: React.ReactNode;
  title: string;
  meta?: React.ReactNode;
  action?: React.ReactNode;
}> = ({ icon, title, meta, action }) => (
  <div className="mb-2.5 flex items-center justify-between gap-2">
    <h2 className="flex items-center gap-1.5 text-dense font-semibold text-[var(--text-primary)]">
      {icon}
      {title}
    </h2>
    <div className="flex shrink-0 items-center gap-2">
      {meta ? <span className="meta">{meta}</span> : null}
      {action}
    </div>
  </div>
);

export const SituationView: React.FC = () => {
  const asOf = useCaseStore((s) => s.asOf);
  const setSpace = useSetSpace();
  const navigate = useNavigate();
  const [showLimits, setShowLimits] = React.useState(false);

  const colors = useCssVars({
    info: '--info-solid',
    infoTint: '--info-tint',
    warn: '--warn-solid',
    danger: '--danger-solid',
    axis: '--border-default',
    grid: '--border-subtle',
    label: '--text-tertiary',
  });

  const { data, isLoading, isFetching, refetch } = useQuery({
    queryKey: ['situation-overview', asOf],
    queryFn: () => orpcClient.situation.overview({ asOf }) as Promise<SituationOverview>,
  });

  const cfsi = data?.cfsi ?? null;
  const coverage = data?.coverage ?? null;
  const latest = data?.latest ?? null;
  const investigations = data?.investigations ?? [];
  const horizons = data?.horizons ?? null;
  const todos = data?.todos ?? [];
  const actorSnapshot = data?.actor_snapshot ?? null;
  const rows = (data?.history?.rows ?? []) as Array<Record<string, unknown>>;

  const dims = React.useMemo(() => {
    const source = cfsi?.dims ?? {};
    return DIM_ORDER.map((key) => {
      const item = (source[key] ?? {}) as SituationDimension;
      const value = toScore(item.value);
      return {
        key,
        label: item.name ?? DIM_LABEL[key] ?? key,
        value,
        weight: typeof item.weight === 'number' ? item.weight : null,
        missing: typeof item.value !== 'number',
      };
    });
  }, [cfsi?.dims]);

  // 与上一观测点比较：历史行里的 dims 是 JSON 字符串，解析后做差。
  const previousDims = React.useMemo(() => {
    if (rows.length < 2) return {} as Record<string, number>;
    for (let i = rows.length - 2; i >= 0; i -= 1) {
      const parsed = parseDimRecord(rows[i]?.dims);
      if (Object.keys(parsed).length > 0) return parsed;
    }
    return {} as Record<string, number>;
  }, [rows]);

  const rankedDims = React.useMemo(() => {
    return [...dims]
      .filter((d) => !d.missing)
      .sort((a, b) => b.value - a.value)
      .map((d) => {
        const prev = previousDims[d.key];
        const delta = typeof prev === 'number' ? d.value - toScore(prev) : null;
        return { ...d, delta };
      });
  }, [dims, previousDims]);

  const dominant = rankedDims[0] ?? null;
  const deteriorating = rankedDims.filter((d) => typeof d.delta === 'number' && d.delta >= 2).slice(0, 3);
  const easing = rankedDims.filter((d) => typeof d.delta === 'number' && d.delta <= -2).slice(0, 3);
  const missing = cfsi?.missing_dims ?? [];
  const horizonMissing =
    typeof horizons?.h5 !== 'number' ||
    typeof horizons?.h10 !== 'number' ||
    typeof horizons?.h20 !== 'number';

  const radarValues = DIM_ORDER.map((key) => {
    const hit = dims.find((d) => d.key === key);
    return hit && !hit.missing ? Number(hit.value.toFixed(1)) : 0;
  });

  const transmission = latest?.transmission_chain ?? [];
  const drivers = (latest?.drivers ?? []).filter((d) => typeof d.contribution === 'number').slice(0, 4);
  const pendingTriage =
    latest?.hitl_status === 'pending' || (latest ? latest.verification.unresolved_conflicts > 0 : false);

  useRegisterPageContext('situation', '市场态势', [
    { label: 'CFSI', value: typeof cfsi?.cfsi === 'number' ? cfsi.cfsi.toFixed(1) : '—' },
    { label: '定级', value: cfsi?.level ? riskMeta(cfsi.level).short : '—' },
    { label: '覆盖', value: coverage ? `${coverage.dimsCovered}/${coverage.dimsTotal} 维` : '—' },
    { label: '最近研判', value: latest ? fmtAgo(latest.created_at) : '无' },
  ]);

  useRegisterViewContext({
    resources: latest ? [`run://${latest.run_id}`] : [],
  });

  const openRun = (runId: string) => {
    void navigate({
      to: '/$space',
      params: { space: 'investigation' },
      search: { run: runId },
    });
  };

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-[1240px] space-y-3 px-4 py-4 @2xl:px-6 @2xl:py-5">
        <PageHeader
          title="市场态势"
          description={
            <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <Clock className="size-3" strokeWidth={1.6} />
              时点 {fmtTime(asOf)}
            </span>
          }
          badges={
            coverage ? (
              <Badge
                tone={coverage.tier === 'official' ? 'ok' : coverage.tier === 'reference' ? 'warn' : 'danger'}
              >
                {coverage.tier === 'official'
                  ? '正式口径'
                  : coverage.tier === 'reference'
                    ? '参考级'
                    : '数据不足'}
                {coverage.dimsCovered}/{coverage.dimsTotal} 维
              </Badge>
            ) : null
          }
          actions={
            <>
              <Button variant="secondary" size="md" onClick={() => void refetch()} disabled={isFetching}>
                <RefreshCw className={`size-3 ${isFetching ? 'animate-spin' : ''}`} strokeWidth={1.6} />
                刷新
              </Button>
              <Button
                variant="primary"
                size="md"
                onClick={() => setSpace('investigation')}
                data-tutorial="situation-start"
              >
                <Activity className="size-3.5" strokeWidth={1.8} />
                发起研判
              </Button>
            </>
          }
        />

        {/* 今日态势条：压力位置 / 预警窗口 / 需要你处理 */}
        <section
          data-tutorial="situation-today"
          className="grid grid-cols-1 gap-2.5 @3xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)_minmax(0,1fr)]"
        >
          <Surface padding="sm">
            <div className="flex items-center justify-between gap-2">
              <span className="text-dense font-semibold text-[var(--text-primary)]">压力分位</span>
            </div>
            <div className="mt-1.5 flex items-baseline gap-2">
              <span className="font-mono-code text-display font-semibold tabular-nums text-[var(--text-primary)]">
                {typeof cfsi?.cfsi === 'number' ? cfsi.cfsi.toFixed(1) : '—'}
              </span>
              <span className="text-dense text-[var(--text-tertiary)]">分位</span>
              {cfsi?.level ? <RiskBadge level={cfsi.level as never} /> : null}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-meta text-[var(--text-tertiary)]">
              <span>覆盖 {coverage ? `${coverage.dimsCovered}/${coverage.dimsTotal} 维` : '—'}</span>
              <span>τ {typeof cfsi?.tau === 'number' ? cfsi.tau.toFixed(1) : '—'}</span>
              <span>最近研判 {latest ? fmtAgo(latest.created_at) : '尚无'}</span>
            </div>
          </Surface>

          <Surface padding="sm">
            <div className="flex items-center justify-between gap-2">
              <span className="text-dense font-semibold text-[var(--text-primary)]">预警窗口</span>
              <span className="meta">进入高压概率</span>
            </div>
            <div className="mt-2 flex flex-col gap-1.5">
              {[
                { label: '5 日', value: horizons?.h5 ?? null },
                { label: '10 日', value: horizons?.h10 ?? null },
                { label: '20 日', value: horizons?.h20 ?? null },
              ].map((h) => {
                const missing = h.value === null || typeof h.value !== 'number';
                const pct = missing ? 0 : Math.max(0, Math.min(100, h.value! * 100));
                return (
                  <div key={h.label} className="flex items-center gap-2.5">
                    <span className="w-10 shrink-0 text-meta text-[var(--text-secondary)]">{h.label}</span>
                    <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-[var(--surface-inset)]">
                      <div
                        className={`h-full rounded-full ${
                          missing
                            ? 'bg-[var(--border-default)]'
                            : pct >= 50
                              ? 'bg-[var(--danger-solid)]'
                              : pct >= 25
                                ? 'bg-[var(--warn-solid)]'
                                : 'bg-[var(--info-solid)]'
                        }`}
                        style={{ width: `${missing ? 0 : Math.max(2, pct)}%` }}
                      />
                    </div>
                    <span
                      className={`w-14 shrink-0 text-right font-mono-code text-dense tabular-nums ${
                        missing ? 'text-[var(--text-tertiary)]' : 'text-[var(--text-primary)]'
                      }`}
                    >
                      {missing ? '未接入' : `${pct.toFixed(1)}%`}
                    </span>
                  </div>
                );
              })}
            </div>
            {horizonMissing ? (
              <p className="mt-1.5 text-meta leading-relaxed text-[var(--text-tertiary)]">
                未接入的期限缺少预测数据，补齐资料库后重算。
              </p>
            ) : null}
          </Surface>

          <Surface padding="sm">
            <div className="flex items-center justify-between gap-2">
              <span className="text-dense font-semibold text-[var(--text-primary)]">需要你处理</span>
              <span className="meta">{todos.length} 项</span>
            </div>
            {todos.length === 0 ? (
              <p className="mt-2 text-dense text-[var(--text-tertiary)]">暂无待办。</p>
            ) : (
              <ul className="mt-1.5 flex flex-col gap-1">
                {todos.slice(0, 4).map((todo, idx) => (
                  <li key={`${todo.kind}-${idx}`}>
                    <button
                      type="button"
                      onClick={() => {
                        if (todo.kind === 'data') setSpace('library');
                        else if (todo.run_id) openRun(todo.run_id);
                      }}
                      className="flex w-full items-center gap-2 rounded-md border border-transparent px-1.5 py-1 text-left transition-colors duration-[var(--dur-fast)] hover:border-[var(--border-default)] hover:bg-[var(--surface-inset)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                    >
                      <AlertTriangle
                        className={`size-3 shrink-0 ${
                          todo.kind === 'data' ? 'text-[var(--warn-ink)]' : 'text-[var(--danger-ink)]'
                        }`}
                        strokeWidth={1.7}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-dense text-[var(--text-primary)]">
                          {todo.title}
                        </span>
                        <span className="block truncate text-meta text-[var(--text-tertiary)]">
                          {todo.detail}
                        </span>
                      </span>
                      <ArrowRight className="size-3 shrink-0 text-[var(--text-tertiary)]" strokeWidth={1.6} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Surface>
        </section>

        {coverage && coverage.tier !== 'official' ? (
          <Alert
            tone="warn"
            icon={<Database className="size-4" strokeWidth={1.6} />}
            title={coverage.label}
            action={
              <Button variant="secondary" size="sm" onClick={() => setSpace('library')}>
                去补数据
              </Button>
            }
          >
            缺失维度：{missing.length > 0 ? missing.map((m) => DIM_LABEL[m] ?? m).join('、') : '未标注'}
            。补齐数据后恢复正式口径。
          </Alert>
        ) : null}

        <div className="grid grid-cols-1 gap-3 @4xl:grid-cols-[minmax(0,1.12fr)_minmax(0,0.88fr)]">
          <Surface data-tutorial="situation-dims">
            <SectionHead icon={<Activity className="size-3.5" strokeWidth={1.6} />} title="六维压力结构" />
            {isLoading ? (
              <Skeleton className="h-[280px] w-full" />
            ) : rankedDims.length === 0 ? (
              <EmptyState
                icon={<Database className="size-6" strokeWidth={1.5} />}
                title="当前时点没有可用维度"
                description="先在资料库补齐数据。"
                action={
                  <Button variant="secondary" size="sm" onClick={() => setSpace('library')}>
                    去资料库
                  </Button>
                }
              />
            ) : (
              <>
                <EChartBox
                  label={`六维压力雷达，主导维度为${dominant?.label ?? '无'}，压力值 ${dominant?.value.toFixed(1) ?? '—'}`}
                  className="h-[280px] w-full"
                  option={{
                    backgroundColor: 'transparent',
                    tooltip: { trigger: 'item' },
                    radar: {
                      center: ['50%', '52%'],
                      radius: '66%',
                      indicator: DIM_ORDER.map((key) => ({
                        name: DIM_LABEL[key] ?? key,
                        max: 100,
                      })),
                      axisName: { color: colors.label, fontSize: 11 },
                      axisLine: { lineStyle: { color: colors.grid } },
                      splitLine: { lineStyle: { color: colors.grid } },
                      splitArea: { show: false },
                    },
                    series: [
                      {
                        type: 'radar',
                        symbolSize: 4,
                        data: [
                          {
                            value: radarValues,
                            name: '当前压力',
                            lineStyle: { width: 2, color: colors.info },
                            itemStyle: { color: colors.info },
                            areaStyle: { color: colors.infoTint },
                          },
                        ],
                      },
                    ],
                  }}
                />
                <div className="mt-1 flex items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-2 text-meta text-[var(--text-tertiary)]">
                  <span>
                    主导维度
                    <span className="ml-1 font-medium text-[var(--text-primary)]">
                      {dominant?.label ?? '—'}
                    </span>
                  </span>
                  <span className="font-mono-code">
                    τ {typeof cfsi?.tau === 'number' ? cfsi.tau.toFixed(1) : '—'}，分位{' '}
                    {typeof cfsi?.cfsi === 'number' ? `${cfsi.cfsi.toFixed(1)}%` : '—'}
                  </span>
                </div>
              </>
            )}
          </Surface>

          <Surface>
            <SectionHead
              icon={<GitBranch className="size-3.5" strokeWidth={1.6} />}
              title="维度驱动与异常"
              meta={rankedDims.length > 0 ? '按压力值排序' : undefined}
            />
            {isLoading ? (
              <div className="space-y-2">
                {DIM_ORDER.map((key) => (
                  <Skeleton key={key} className="h-9 w-full" />
                ))}
              </div>
            ) : (
              <div className="space-y-2">
                {rankedDims.map((dim, index) => {
                  const tone = dim.value >= 75 ? 'danger' : dim.value >= 50 ? 'warn' : 'info';
                  return (
                    <div
                      key={dim.key}
                      className="rounded-md border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2.5 py-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span className="truncate text-dense text-[var(--text-primary)]">{dim.label}</span>
                          {index === 0 ? (
                            <Badge tone="warn" pill={false} className="shrink-0">
                              主导
                            </Badge>
                          ) : null}
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          {typeof dim.delta === 'number' && Math.abs(dim.delta) >= 0.05 ? (
                            <span
                              className={`font-mono-code text-meta tabular-nums ${
                                dim.delta > 0 ? 'text-[var(--danger-ink)]' : 'text-[var(--ok-ink)]'
                              }`}
                            >
                              {dim.delta > 0 ? '+' : '−'}
                              {Math.abs(dim.delta).toFixed(1)}
                            </span>
                          ) : (
                            <span className="meta">持平</span>
                          )}
                          <span className="w-9 text-right font-mono-code text-dense tabular-nums text-[var(--text-primary)]">
                            {dim.value.toFixed(1)}
                          </span>
                        </div>
                      </div>
                      <div className="mt-1.5">
                        <DimBar value={dim.value} tone={tone} />
                      </div>
                      <div className="mt-1 flex items-center justify-between gap-2 text-meta text-[var(--text-tertiary)]">
                        <span>权重 {typeof dim.weight === 'number' ? dim.weight.toFixed(3) : '—'}</span>
                      </div>
                    </div>
                  );
                })}
                {missing.length > 0 ? (
                  <div className="rounded-md border border-[var(--warn-border)] bg-[var(--warn-tint)] px-2.5 py-2 text-dense text-[var(--warn-ink)]">
                    缺失 {missing.length} 维：{missing.map((m) => DIM_LABEL[m] ?? m).join('、')}
                  </div>
                ) : null}

                {(deteriorating.length > 0 || easing.length > 0) && (
                  <div className="grid grid-cols-1 gap-2 border-t border-[var(--border-subtle)] pt-2 @lg:grid-cols-2">
                    <div>
                      <div className="text-meta text-[var(--text-tertiary)]">恶化</div>
                      <div className="mt-1 flex flex-wrap gap-1">
                        {deteriorating.length === 0 ? (
                          <span className="meta">无</span>
                        ) : (
                          deteriorating.map((d) => (
                            <Badge key={d.key} tone="danger" pill={false}>
                              {d.label} +{Math.abs(d.delta ?? 0).toFixed(1)}
                            </Badge>
                          ))
                        )}
                      </div>
                    </div>
                    <div>
                      <div className="text-meta text-[var(--text-tertiary)]">缓和</div>
                      <div className="mt-1 flex flex-wrap gap-1">
                        {easing.length === 0 ? (
                          <span className="meta">无</span>
                        ) : (
                          easing.map((d) => (
                            <Badge key={d.key} tone="ok" pill={false}>
                              {d.label} {Math.abs(d.delta ?? 0).toFixed(1)}
                            </Badge>
                          ))
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {cfsi?.limitations && cfsi.limitations.length > 0 ? (
                  <div className="border-t border-[var(--border-subtle)] pt-2">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setShowLimits((v) => !v)}
                      aria-expanded={showLimits}
                      className="h-auto px-0 py-0 text-meta text-[var(--text-tertiary)] hover:bg-transparent hover:text-[var(--text-secondary)]"
                    >
                      <AlertTriangle className="size-3" strokeWidth={1.6} />
                      口径局限 {cfsi.limitations.length} 条（{showLimits ? '收起' : '展开'}）
                    </Button>
                    {showLimits ? (
                      <ul className="mt-1.5 space-y-1">
                        {cfsi.limitations.map((l, i) => (
                          <li
                            key={i}
                            className="text-meta leading-relaxed text-pretty text-[var(--text-tertiary)]"
                          >
                            · {l}
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                ) : null}
              </div>
            )}
          </Surface>
        </div>

        <SituationDetails
          actorSnapshot={actorSnapshot}
          latest={latest}
          investigations={investigations}
          transmission={transmission}
          drivers={drivers}
          pendingTriage={pendingTriage}
          openRun={openRun}
          setSpace={(s) => setSpace(s)}
        />
      </div>
    </div>
  );
};
