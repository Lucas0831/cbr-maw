import {
  Alert,
  Badge,
  Button,
  EmptyState,
  Metric,
  PageHeader,
  RiskBadge,
  riskMeta,
  Skeleton,
  StatusDot,
  Surface,
  Tooltip,
} from '@cbr-maw/design-system';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  ChevronRight,
  Clock,
  Database,
  GitBranch,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import React from 'react';
import { EChartBox } from '../../components/EChartBox';
import { fetchSituationOverview, type SituationDimension } from '../../lib/api';
import { useSetSpace } from '../../lib/nav';
import { useCssVars } from '../../lib/useCssVar';
import { useCaseStore } from '../../store/case';
import { useRegisterPageContext } from '../../store/pageContext';

const DIM_ORDER = ['equity', 'bond', 'credit', 'fx', 'crossborder', 'global'] as const;

const DIM_LABEL: Record<string, string> = {
  equity: '股票市场',
  bond: '债券与资金面',
  credit: '信用溢价',
  fx: '人民币汇率',
  crossborder: '跨境资金',
  global: '全球传导',
};

const MODE_LABEL: Record<string, string> = {
  collaborative: '三主体协同',
  independent: '三主体独立对照',
  single: '单智能体基准',
};

function fmtAgo(iso: string | null | undefined): string {
  if (!iso) return '尚未运行';
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (min < 1) return '刚刚';
  if (min < 60) return `${min} 分钟前`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} 小时前`;
  return `${Math.round(h / 24)} 天前`;
}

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
  <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-inset)]" aria-hidden="true">
    <div
      className={`h-full rounded-full transition-[width] duration-[var(--dur-base)] ease-[var(--ease-out)] ${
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
  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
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
    queryFn: () => fetchSituationOverview(asOf),
  });

  const cfsi = data?.cfsi ?? null;
  const coverage = data?.coverage ?? null;
  const latest = data?.latest ?? null;
  const investigations = data?.investigations ?? [];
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

  // 与上一观测点比较：取倒数第二个有效观测行做结构与综合压力差值。
  const { previousDims, previousCfsi } = React.useMemo(() => {
    if (rows.length < 2)
      return { previousDims: {} as Record<string, number>, previousCfsi: null as number | null };
    let prevDims: Record<string, number> = {};
    let prevScore: number | null = null;
    for (let i = rows.length - 2; i >= 0; i -= 1) {
      const row = rows[i];
      if (!row) continue;
      if (Object.keys(prevDims).length === 0) {
        const parsed = parseDimRecord(row.dims);
        if (Object.keys(parsed).length > 0) prevDims = parsed;
      }
      if (prevScore === null && typeof row.cfsi === 'number' && Number.isFinite(row.cfsi)) {
        prevScore = row.cfsi;
      }
      if (Object.keys(prevDims).length > 0 && prevScore !== null) break;
    }
    return { previousDims: prevDims, previousCfsi: prevScore };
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
  const cfsiDelta =
    typeof cfsi?.cfsi === 'number' && typeof previousCfsi === 'number' ? cfsi.cfsi - previousCfsi : null;
  const missing = cfsi?.missing_dims ?? [];

  const radarValues = DIM_ORDER.map((key) => {
    const hit = dims.find((d) => d.key === key);
    return hit && !hit.missing ? Number(hit.value.toFixed(1)) : 0;
  });

  const transmission = latest?.transmission_chain ?? [];
  const drivers = (latest?.drivers ?? []).filter((d) => typeof d.contribution === 'number').slice(0, 4);
  const pendingTriage =
    latest?.hitl_status === 'pending' || (latest ? latest.verification.unresolved_conflicts > 0 : false);
  const needsCoverageAlert = Boolean(coverage && coverage.tier !== 'official');
  const hasActionBanner = needsCoverageAlert || (pendingTriage && Boolean(latest));

  const numericContrib =
    typeof latest?.modality_contrib?.numeric === 'number' ? latest.modality_contrib.numeric : null;
  const textContrib =
    typeof latest?.modality_contrib?.text === 'number' ? latest.modality_contrib.text : null;
  const modalityTotal =
    numericContrib !== null && textContrib !== null && numericContrib + textContrib > 0
      ? numericContrib + textContrib
      : null;

  useRegisterPageContext('situation', '市场态势', [
    { label: 'CFSI', value: typeof cfsi?.cfsi === 'number' ? cfsi.cfsi.toFixed(1) : '—' },
    { label: '定级', value: cfsi?.level ? riskMeta(cfsi.level).short : '—' },
    { label: '覆盖', value: coverage ? `${coverage.dimsCovered}/${coverage.dimsTotal} 维` : '—' },
    { label: '最近研判', value: latest ? fmtAgo(latest.created_at) : '无' },
  ]);

  const openRun = (runId: string) => {
    void navigate({
      to: '/$space',
      params: { space: 'investigation' },
      search: { run: runId },
    });
  };

  return (
    <div className="h-full overflow-y-auto overscroll-y-contain [scrollbar-gutter:stable]">
      <div className="@container/situation mx-auto max-w-[1240px] space-y-4 px-6 py-5">
        <PageHeader
          title="市场态势"
          description={
            <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <Clock className="size-3" strokeWidth={1.6} aria-hidden="true" />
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
                <span className="text-[var(--text-tertiary)]">·</span>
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
              <Button variant="primary" size="md" onClick={() => setSpace('investigation')}>
                <Activity className="size-3.5" strokeWidth={1.8} />
                发起研判
              </Button>
            </>
          }
        />

        <section>
          <h2 className="sr-only">核心指标概览</h2>
          <div className="grid grid-cols-2 gap-3 @2xl/situation:grid-cols-4">
            <Metric
              label="CFSI 综合压力"
              value={typeof cfsi?.cfsi === 'number' ? cfsi.cfsi.toFixed(1) : '—'}
              delta={cfsiDelta !== null ? { value: cfsiDelta, convention: 'cn' } : null}
              subtext={
                dominant
                  ? `主导 ${dominant.label}${typeof cfsi?.tau === 'number' ? ` · τ ${cfsi.tau.toFixed(1)}` : ''}`
                  : '暂无数据'
              }
            />
            <Metric
              label="压力定级"
              value={cfsi?.level ? riskMeta(cfsi.level).short : '—'}
              subtext={
                cfsi?.level
                  ? `${riskMeta(cfsi.level).label}${coverage ? (coverage.alertEligible ? ' · 已达预警口径' : ' · 暂不触发预警') : ''}`
                  : '暂无数据'
              }
            />
            <Metric
              label="数据覆盖"
              value={coverage ? `${coverage.dimsCovered}/${coverage.dimsTotal}` : '—'}
              subtext={
                missing.length > 0
                  ? `缺 ${missing.map((m) => DIM_LABEL[m] ?? m).join('、')}`
                  : (coverage?.label ?? '暂无数据')
              }
            />
            <Metric
              label="最近研判"
              value={latest ? fmtAgo(latest.created_at) : '暂无'}
              subtext={
                latest
                  ? `${pendingTriage ? '待裁决 · ' : ''}置信度 ${latest.confidence.toFixed(2)} · ${MODE_LABEL[latest.mode] ?? latest.mode}`
                  : '尚未运行'
              }
            />
          </div>
        </section>

        {hasActionBanner ? (
          <section>
            <h2 className="sr-only">待处理提醒</h2>
            <div
              className={`grid grid-cols-1 gap-3 ${
                needsCoverageAlert && pendingTriage && latest ? '@3xl/situation:grid-cols-2' : ''
              }`}
            >
              {needsCoverageAlert && coverage ? (
                <Alert
                  tone="warn"
                  icon={<Database className="size-4" strokeWidth={1.6} />}
                  title={coverage.label}
                  action={
                    <Button variant="secondary" size="sm" onClick={() => setSpace('library')}>
                      补齐数据
                    </Button>
                  }
                >
                  缺失：{missing.length > 0 ? missing.map((m) => DIM_LABEL[m] ?? m).join('、') : '未标注'}
                  ，补齐后恢复正式口径。
                </Alert>
              ) : null}

              {pendingTriage && latest ? (
                <Alert
                  tone="warn"
                  icon={<AlertTriangle className="size-4" strokeWidth={1.6} />}
                  title="最近研判待裁决"
                  action={
                    <Button variant="secondary" size="sm" onClick={() => openRun(latest.run_id)}>
                      去裁决
                    </Button>
                  }
                >
                  {latest.hitl_status === 'pending'
                    ? latest.hitl_reasons.slice(0, 2).join('；') || '存在未决冲突或核验未通过'
                    : `${latest.verification.unresolved_conflicts} 项冲突未解决`}
                </Alert>
              ) : null}
            </div>
          </section>
        ) : null}

        <section className="grid grid-cols-1 items-stretch gap-4 @4xl/situation:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)]">
          <Surface className="flex flex-col">
            <SectionHead
              icon={<Activity className="size-3.5" strokeWidth={1.6} aria-hidden="true" />}
              title="六维压力结构"
              meta={dominant ? `主导 ${dominant.label}` : '当前时点'}
            />
            {isLoading ? (
              <Skeleton className="h-[260px] w-full" />
            ) : rankedDims.length === 0 ? (
              <EmptyState
                className="flex-1"
                icon={<Database className="size-6" strokeWidth={1.5} />}
                title="当前时点无可用维度"
                description="缺失维度不作填充，请先在资料库补齐序列。"
                action={
                  <Button variant="secondary" size="sm" onClick={() => setSpace('library')}>
                    前往资料库
                  </Button>
                }
              />
            ) : (
              <figure className="flex flex-1 flex-col justify-between gap-2">
                <EChartBox
                  label={`六维压力雷达，主导维度为${dominant?.label ?? '无'}，压力值 ${dominant?.value.toFixed(1) ?? '—'}`}
                  className="h-[260px] w-full"
                  option={{
                    backgroundColor: 'transparent',
                    tooltip: { trigger: 'item' },
                    radar: {
                      center: ['50%', '52%'],
                      radius: '64%',
                      indicator: DIM_ORDER.map((key) => ({
                        name: DIM_LABEL[key] ?? key,
                        max: 100,
                      })),
                      axisName: { color: colors.label, fontSize: 12 },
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
                <figcaption className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-2.5 text-meta text-[var(--text-tertiary)]">
                  <span>
                    主导维度
                    <span className="ml-1.5 font-medium text-[var(--text-primary)]">
                      {dominant?.label ?? '—'}
                    </span>
                  </span>
                  <span className="font-mono-code tabular-nums">
                    τ {typeof cfsi?.tau === 'number' ? cfsi.tau.toFixed(1) : '—'} · 分位{' '}
                    {typeof cfsi?.cfsi === 'number' ? `${cfsi.cfsi.toFixed(1)}%` : '—'}
                  </span>
                </figcaption>
              </figure>
            )}
          </Surface>

          <Surface className="flex flex-col">
            <SectionHead
              icon={<GitBranch className="size-3.5" strokeWidth={1.6} aria-hidden="true" />}
              title="维度明细"
              meta={rankedDims.length > 0 ? '按压力排序' : undefined}
            />
            {isLoading ? (
              <div className="space-y-2.5">
                {DIM_ORDER.map((key) => (
                  <Skeleton key={key} className="h-9 w-full" />
                ))}
              </div>
            ) : rankedDims.length === 0 ? (
              <EmptyState
                className="flex-1"
                icon={<GitBranch className="size-6" strokeWidth={1.5} />}
                title="暂无维度数据"
                description="补充序列数据后显示各维度压力与变化。"
              />
            ) : (
              <div className="flex flex-1 flex-col justify-between gap-3">
                <ol className="divide-y divide-[var(--border-subtle)]">
                  {rankedDims.map((dim, index) => {
                    const tone = dim.value >= 75 ? 'danger' : dim.value >= 50 ? 'warn' : 'info';
                    return (
                      <li key={dim.key} className="py-2 first:pt-0 last:pb-0">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span className="truncate text-dense font-medium text-[var(--text-primary)]">
                              {dim.label}
                            </span>
                            {index === 0 ? (
                              <Badge tone="warn" pill={false} className="shrink-0">
                                主导
                              </Badge>
                            ) : null}
                            <span className="meta hidden shrink-0 @sm/situation:inline">
                              权重 {typeof dim.weight === 'number' ? dim.weight.toFixed(3) : '—'}
                            </span>
                          </div>
                          <div className="flex shrink-0 items-center gap-2.5">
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
                            <span className="w-10 text-right font-mono-code text-dense font-medium tabular-nums text-[var(--text-primary)]">
                              {dim.value.toFixed(1)}
                            </span>
                          </div>
                        </div>
                        <div className="mt-1.5">
                          <DimBar value={dim.value} tone={tone} />
                        </div>
                      </li>
                    );
                  })}
                </ol>

                {missing.length > 0 || (cfsi?.limitations && cfsi.limitations.length > 0) ? (
                  <div className="space-y-2 border-t border-[var(--border-subtle)] pt-2.5">
                    {missing.length > 0 ? (
                      <div className="rounded-md border border-[var(--warn-border)] bg-[var(--warn-tint)] px-2.5 py-1.5 text-meta text-[var(--warn-ink)]">
                        缺失 {missing.length} 维：{missing.map((m) => DIM_LABEL[m] ?? m).join('、')}
                      </div>
                    ) : null}

                    {cfsi?.limitations && cfsi.limitations.length > 0 ? (
                      <details className="group">
                        <summary className="inline-flex cursor-default list-none items-center gap-1 rounded-sm text-meta text-[var(--text-tertiary)] transition-colors duration-[var(--dur-fast)] hover:text-[var(--text-secondary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] [&::-webkit-details-marker]:hidden">
                          <ChevronRight
                            className="size-3 transition-transform duration-[var(--dur-fast)] group-open:rotate-90"
                            strokeWidth={1.6}
                            aria-hidden="true"
                          />
                          <span>口径局限 {cfsi.limitations.length} 条</span>
                        </summary>
                        <ul className="mt-1.5 space-y-1 pl-4">
                          {cfsi.limitations.map((l, i) => (
                            <li
                              key={i}
                              className="text-meta leading-relaxed text-pretty text-[var(--text-tertiary)]"
                            >
                              · {l}
                            </li>
                          ))}
                        </ul>
                      </details>
                    ) : null}
                  </div>
                ) : null}
              </div>
            )}
          </Surface>
        </section>

        <section className="grid grid-cols-1 items-stretch gap-4 @4xl/situation:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)]">
          <Surface className="flex flex-col">
            <SectionHead
              icon={<GitBranch className="size-3.5" strokeWidth={1.6} aria-hidden="true" />}
              title="跨市场传导"
              meta={latest ? `${latest.as_of.slice(0, 10)} 研判` : undefined}
              action={
                latest ? (
                  <Button variant="ghost" size="sm" onClick={() => openRun(latest.run_id)}>
                    查看决策卡
                    <ArrowUpRight className="size-3" strokeWidth={1.6} />
                  </Button>
                ) : undefined
              }
            />
            {transmission.length === 0 ? (
              <EmptyState
                className="flex-1"
                icon={<GitBranch className="size-6" strokeWidth={1.5} />}
                title="暂无传导链"
                description="完成一次研判后显示市场间传导路径与驱动分解。"
                action={
                  <Button variant="secondary" size="sm" onClick={() => setSpace('investigation')}>
                    发起研判
                  </Button>
                }
              />
            ) : (
              <div className="flex flex-1 flex-col justify-between gap-4">
                <ol className="flex flex-wrap items-center gap-1.5" aria-label="跨市场传导链条">
                  {transmission.map((node, index) => (
                    <li key={`${node}-${index}`} className="inline-flex items-center gap-1.5">
                      <span className="rounded-md border border-[var(--border-default)] bg-[var(--surface-inset)] px-2.5 py-1 text-dense font-medium text-[var(--text-primary)]">
                        {node}
                      </span>
                      {index < transmission.length - 1 ? (
                        <ArrowRight
                          className="size-3.5 shrink-0 text-[var(--text-tertiary)]"
                          strokeWidth={1.6}
                          aria-hidden="true"
                        />
                      ) : null}
                    </li>
                  ))}
                </ol>

                <div className="grid grid-cols-1 gap-4 border-t border-[var(--border-subtle)] pt-3 @lg/situation:grid-cols-2">
                  <div>
                    <h3 className="text-meta font-medium text-[var(--text-tertiary)]">主导驱动</h3>
                    {drivers.length === 0 ? (
                      <p className="mt-1.5 text-dense leading-relaxed text-[var(--text-tertiary)]">
                        暂无驱动分解
                      </p>
                    ) : (
                      <ul className="mt-2 space-y-1.5">
                        {drivers.map((d, i) => (
                          <li key={i} className="flex items-center justify-between gap-2 text-dense">
                            <span className="truncate text-[var(--text-secondary)]">
                              {d.name ?? `驱动 ${i + 1}`}
                            </span>
                            <span className="shrink-0 font-mono-code text-meta tabular-nums text-[var(--text-primary)]">
                              {(d.contribution ?? 0).toFixed(3)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <div className="flex flex-col justify-between gap-2">
                    <div>
                      <h3 className="text-meta font-medium text-[var(--text-tertiary)]">模态贡献</h3>
                      <div className="mt-2 flex items-center justify-between gap-3 text-dense text-[var(--text-secondary)]">
                        <span className="font-mono-code tabular-nums">
                          数值 {numericContrib !== null ? numericContrib.toFixed(2) : '—'}
                        </span>
                        <span className="font-mono-code tabular-nums">
                          文本 {textContrib !== null ? textContrib.toFixed(2) : '—'}
                        </span>
                      </div>
                      {modalityTotal !== null && numericContrib !== null ? (
                        <div
                          className="mt-1.5 flex h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-inset)]"
                          aria-hidden="true"
                        >
                          <div
                            className="h-full bg-[var(--info-solid)]"
                            style={{ width: `${(numericContrib / modalityTotal) * 100}%` }}
                          />
                          <div
                            className="h-full bg-[var(--warn-solid)]"
                            style={{ width: `${((textContrib ?? 0) / modalityTotal) * 100}%` }}
                          />
                        </div>
                      ) : null}
                    </div>
                    <div className="flex items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-2 text-meta text-[var(--text-tertiary)]">
                      <span>定量校验</span>
                      <StatusDot
                        tone={latest?.quantitative_verified ? 'ok' : 'warn'}
                        label={latest?.quantitative_verified ? '通过' : '未通过'}
                      />
                    </div>
                  </div>
                </div>
              </div>
            )}
          </Surface>

          <Surface className="flex flex-col">
            <SectionHead
              icon={<ShieldAlert className="size-3.5" strokeWidth={1.6} aria-hidden="true" />}
              title="研判时间线"
              meta={`${investigations.length} 条`}
            />
            {investigations.length === 0 ? (
              <EmptyState
                className="flex-1"
                icon={<Clock className="size-6" strokeWidth={1.5} />}
                title="暂无研判记录"
                description="运行研判后将在此保留记录。"
                action={
                  <Button variant="secondary" size="sm" onClick={() => setSpace('investigation')}>
                    发起研判
                  </Button>
                }
              />
            ) : (
              <ol className="divide-y divide-[var(--border-subtle)]">
                {investigations.slice(0, 6).map((run) => (
                  <li key={run.run_id}>
                    <button
                      type="button"
                      onClick={() => openRun(run.run_id)}
                      className="flex w-full flex-col gap-1 rounded-md px-2 py-2 text-left transition-colors duration-[var(--dur-fast)] ease-[var(--ease-out)] hover:bg-[var(--surface-inset)] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--focus-ring)] active:scale-[0.995]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="meta">{run.as_of.slice(0, 10)}</span>
                          <span className="truncate text-meta text-[var(--text-tertiary)]">
                            {MODE_LABEL[run.mode] ?? run.mode}
                          </span>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <span className="meta">{fmtAgo(run.created_at)}</span>
                          <RiskBadge level={run.risk_level} />
                        </div>
                      </div>
                      <span className="line-clamp-2 text-dense leading-snug text-pretty text-[var(--text-secondary)]">
                        {run.headline}
                      </span>
                    </button>
                  </li>
                ))}
              </ol>
            )}
          </Surface>
        </section>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-[var(--border-subtle)] pt-2.5 text-meta text-[var(--text-tertiary)]">
          <Tooltip content="训练期经验 CDF 映射的压力分位，非绝对风险度量" side="top">
            <span className="font-mono-code">cfsi-v1 · stress_pca_q90</span>
          </Tooltip>
          <span>缺维不填充</span>
          <span>τ 按可用维度估计</span>
          {latest ? (
            <span className="ml-auto font-mono-code">最近结论 {latest.run_id.slice(0, 16)}</span>
          ) : null}
        </div>
      </div>
    </div>
  );
};
