import {
  Alert,
  Badge,
  Button,
  EmptyState,
  Metric,
  RiskBadge,
  Skeleton,
  StatusDot,
  Surface,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@cbr-maw/design-system';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { AlertTriangle, ChevronRight, History, RotateCcw } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { orpcClient } from '../../lib/orpc';
import type {
  CrisisRow,
  CrisisSeriesResponse,
  ResearchValidation,
  ValidationGroup,
  ValidationMetric,
} from '../../lib/types';
import { useAgentSessionStore } from '../../store/agentSession';
import { useCaseStore } from '../../store/case';

const fmtRatio = (v: number | null, digits = 1) => (v === null ? '—' : `${(v * 100).toFixed(digits)}%`);

const fmtScore = (v: number | null, digits = 3) => (v === null ? '—' : v.toFixed(digits));

const fmtValue = (m: ValidationMetric): string => {
  if (m.value === null) return '—';
  if (m.unit === 'ratio') return fmtRatio(m.value);
  if (m.unit === 'count') return String(m.value);
  if (m.unit === 'days') return `${m.value.toFixed(1)} 日`;
  return fmtScore(m.value);
};

const fmtCi = (m: ValidationMetric): string => {
  if (m.ci_low === null || m.ci_high === null) return '—';
  if (m.unit === 'ratio') return `[${fmtRatio(m.ci_low)}, ${fmtRatio(m.ci_high)}]`;
  if (m.unit === 'days') return `[${m.ci_low.toFixed(1)}, ${m.ci_high.toFixed(1)}]`;
  return `[${fmtScore(m.ci_low)}, ${fmtScore(m.ci_high)}]`;
};

const significanceLabel = (m: ValidationMetric): string => {
  if (m.significant === true) return '显著';
  if (m.significant === false) return '未观察到显著差异';
  if (m.p_value !== null) return m.p_value < 0.05 ? 'p < 0.05' : `p = ${m.p_value.toFixed(3)}`;
  return '—';
};

const MetricGroupTable: React.FC<{ group: ValidationGroup; emptyHint: string }> = ({ group, emptyHint }) => {
  if (group.metrics.length === 0) {
    return (
      <p className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 py-2 text-meta text-[var(--text-tertiary)]">
        {group.note ?? emptyHint}
      </p>
    );
  }
  return (
    <div className="space-y-2">
      <div className="surface-card overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>指标</TableHead>
              <TableHead align="right">值</TableHead>
              <TableHead align="right">95% 区间</TableHead>
              <TableHead align="right">样本量 n</TableHead>
              <TableHead>显著性</TableHead>
              <TableHead>说明</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {group.metrics.map((m) => (
              <TableRow key={m.key}>
                <TableCell>
                  <span className="text-dense text-[var(--text-primary)]">{m.label}</span>
                </TableCell>
                <TableCell mono align="right">
                  {fmtValue(m)}
                </TableCell>
                <TableCell mono align="right" muted>
                  {fmtCi(m)}
                </TableCell>
                <TableCell mono align="right">
                  {m.n}
                </TableCell>
                <TableCell>
                  <span className="text-meta text-[var(--text-tertiary)]">{significanceLabel(m)}</span>
                </TableCell>
                <TableCell>
                  <span className="text-meta text-[var(--text-tertiary)]">{m.note ?? '—'}</span>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {group.note ? <p className="meta px-1">{group.note}</p> : null}
    </div>
  );
};

const CrisisSparkline: React.FC<{ rows: Array<{ as_of?: string; cfsi?: number }>; marker?: string }> = ({
  rows,
  marker,
}) => {
  const points = rows
    .map((r, i) => ({ day: String(r.as_of ?? '').slice(0, 10), value: r.cfsi, i }))
    .filter((p): p is { day: string; value: number; i: number } => typeof p.value === 'number');
  if (points.length < 2) {
    return <p className="meta">曲线数据不足。</p>;
  }
  const w = 560;
  const h = 72;
  const min = Math.min(...points.map((p) => p.value));
  const max = Math.max(...points.map((p) => p.value));
  const span = max - min || 1;
  const path = points
    .map((p, idx) => {
      const x = (idx / (points.length - 1)) * w;
      const y = h - ((p.value - min) / span) * (h - 8) - 4;
      return `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  const markerPoint = marker ? points.find((p) => p.day === marker) : null;
  const markerX = markerPoint ? (points.indexOf(markerPoint) / (points.length - 1)) * w : null;
  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      role="img"
      aria-label="危机窗口 CFSI 逐日曲线"
      className="h-[72px] w-full"
      preserveAspectRatio="none"
    >
      {markerX !== null ? (
        <line
          x1={markerX}
          y1={0}
          x2={markerX}
          y2={h}
          stroke="var(--danger-solid, #c0392b)"
          strokeWidth={1}
          strokeDasharray="3 3"
        />
      ) : null}
      <path d={path} fill="none" stroke="var(--info-solid, #2d6cdf)" strokeWidth={1.5} />
    </svg>
  );
};

const CrisisReplayRow: React.FC<{ row: CrisisRow }> = ({ row }) => {
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
  const setActiveSessionId = useAgentSessionStore((s) => s.setActiveSessionId);
  const setAsOf = useCaseStore((s) => s.setAsOf);

  const { data: series } = useQuery({
    queryKey: ['crisis-series', row.campaign_id],
    queryFn: () =>
      orpcClient.research.crisisSeries({
        seriesId: row.campaign_id,
      }) as unknown as Promise<CrisisSeriesResponse>,
    enabled: expanded,
  });

  const openReplay = async () => {
    setBusy(true);
    try {
      const asOf = `${row.as_of}T18:00:00+08:00`;
      const session = await orpcClient.agent.sessionsCreate({ title: `回放 · ${row.title}` });
      await orpcClient.agent.researchUnitUpdate({ id: session.id, as_of: asOf, pit_strict: true });
      setActiveSessionId(session.id);
      setAsOf(asOf);
      void navigate({ to: '/$space', params: { space: 'investigation' } });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Surface padding="sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          className="flex min-w-0 items-center gap-1.5 text-left"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
        >
          <ChevronRight
            className={`size-3.5 shrink-0 transition-transform duration-[var(--dur-fast)] ease-[var(--ease-out)] ${
              expanded ? 'rotate-90' : ''
            }`}
            strokeWidth={1.8}
          />
          <span className="truncate text-dense font-medium text-[var(--text-primary)]">{row.title}</span>
          <span className="meta shrink-0">{row.as_of}</span>
        </button>
        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          {row.baseline ? <RiskBadge level={row.baseline.level} /> : null}
          {row.hit === null ? (
            <Badge tone="neutral">数据不足</Badge>
          ) : row.hit ? (
            <StatusDot tone="ok" label="命中" />
          ) : (
            <StatusDot tone="neutral" label="未命中" />
          )}
          <Button size="sm" variant="ghost" onClick={() => void openReplay()} loading={busy}>
            进入回放
          </Button>
        </div>
      </div>
      <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-meta text-[var(--text-tertiary)]">
        <span>首次预警 {row.first_warning_day ?? '—'}</span>
        <span>提前期 {row.lead_time_days === null ? '—' : `${row.lead_time_days} 日`}</span>
        <span>最大概率 {row.max_probability === null ? '未接入' : fmtRatio(row.max_probability)}</span>
        {row.baseline ? <span className="font-mono-code">CFSI {row.baseline.cfsi.toFixed(1)}</span> : null}
      </div>
      {row.unavailable_reason ? <p className="meta mt-1">{row.unavailable_reason}</p> : null}
      {/* 展开走行高过渡而不是直接挂载/卸载：内容始终在树里、只做 0fr↔1fr，
          入场不会有高度跳变，收起时也不会瞬间消失。 */}
      <div
        className={`grid transition-[grid-template-rows,opacity] duration-[var(--dur-base)] ease-[var(--ease-out)] ${
          expanded ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
        }`}
      >
        <div className="overflow-hidden" aria-hidden={!expanded}>
          <div className="mt-2 space-y-1">
            {series ? (
              <CrisisSparkline rows={series.rows} marker={row.first_warning_day ?? undefined} />
            ) : (
              <Skeleton className="h-[72px] w-full" />
            )}
            <div className="flex flex-wrap gap-1.5">
              {row.horizons.map((h) => (
                <span
                  key={h.h}
                  className="rounded bg-[var(--surface-inset)] px-1.5 py-0.5 font-mono-code text-meta tabular-nums text-[var(--text-secondary)]"
                >
                  +{h.h}日 {h.level ?? '—'}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>
    </Surface>
  );
};

export const StrategyValidation: React.FC<{ asOf: string }> = ({ asOf }) => {
  const { data, isLoading, isFetching, refetch, error } = useQuery({
    queryKey: ['research-validation', asOf],
    queryFn: () => orpcClient.research.validation({ asOf }) as unknown as Promise<ResearchValidation>,
    staleTime: 60_000,
    retry: 1,
  });

  if (isLoading) {
    return (
      <div className="space-y-2">
        <Skeleton className="h-20 w-full" />
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-32 w-full" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <Alert tone="danger" icon={<AlertTriangle className="size-4" strokeWidth={1.6} />}>
        策略验证失败：{error instanceof Error ? error.message : '未知错误'}。可重试。
      </Alert>
    );
  }

  const warning = data.warning_performance;
  const crisis = data.crisis_summary;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button size="sm" variant="ghost" onClick={() => void refetch()} loading={isFetching}>
          {!isFetching && <RotateCcw className="size-3" strokeWidth={1.8} />}
          重新计算
        </Button>
      </div>

      {/* A. 结论摘要：P1–P3 如实报告 */}
      <Surface padding="sm" data-tutorial="research-validation">
        <div className="text-dense font-semibold text-[var(--text-primary)]">结论摘要</div>
        <div className="mt-2 grid gap-2 @2xl:grid-cols-3">
          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 py-2">
            <div className="text-meta text-[var(--text-tertiary)]">P1 · 预警表现</div>
            <div className="mt-1 text-dense text-[var(--text-primary)]">
              {warning.status === 'ok' ? `已接入 · 评估 ${warning.eval_dates_used ?? 0} 个交易日` : '未接入'}
            </div>
            <div className="meta mt-0.5">
              {warning.status === 'ok' ? '分期限报告，见下方指标' : (warning.reason ?? '预警评估尚未接入')}
            </div>
            {warning.status !== 'ok' ? (
              <div className="meta mt-0.5">接入后这里显示命中率、误报率与分期限表现。</div>
            ) : null}
          </div>
          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 py-2">
            <div className="text-meta text-[var(--text-tertiary)]">P2 · 结果可信性</div>
            <div className="mt-1 text-dense text-[var(--text-primary)]">
              {data.credibility.metrics[0]?.n ? '已有逐 run 聚合' : '暂无决策卡样本'}
            </div>
            <div className="meta mt-0.5">样本量见下表</div>
          </div>
          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 py-2">
            <div className="text-meta text-[var(--text-tertiary)]">P3 · 决策价值</div>
            <div className="mt-1 text-dense text-[var(--text-primary)]">
              {crisis.predicted_high > 0
                ? `危机命中 ${crisis.hits}/${crisis.predicted_high}`
                : '暂无高压力情景'}
            </div>
            <div className="meta mt-0.5">{crisis.note}</div>
          </div>
        </div>
      </Surface>

      {/* B. 回测配置 */}
      <Surface padding="sm">
        <div className="text-dense font-semibold text-[var(--text-primary)]">回测配置</div>
        <div className="mt-2 grid grid-cols-2 gap-2 @lg:grid-cols-4">
          <Metric
            label="样本期"
            value={`${data.configuration.sample_start ?? '—'} → ${data.configuration.sample_end ?? '—'}`}
          />
          <Metric label="情景日" value={`${data.configuration.eval_date_count} 个`} />
          <Metric label="期限" value={data.configuration.horizons.map((h) => `${h}日`).join(' / ')} />
          <Metric label="模型版本" value={data.configuration.model_version} />
        </div>
        <div className="mt-2 space-y-1 text-meta text-[var(--text-tertiary)]">
          <div>标签口径：{data.configuration.label_rule}</div>
          <div>阈值口径：{data.configuration.threshold_rule}</div>
          <div className="font-mono-code">
            快照 {data.snapshot.snapshot_id} · hash {data.snapshot_hash}
          </div>
        </div>
      </Surface>

      {/* C. 三层指标 */}
      <Surface padding="sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-dense font-semibold text-[var(--text-primary)]">第一层 · 预警表现</div>
          {warning.status === 'ok' ? (
            <Badge tone="ok">{warning.model_version ?? 'eval.prediction'}</Badge>
          ) : (
            <Badge tone="warn">未接入</Badge>
          )}
        </div>
        {warning.status === 'ok' ? (
          <div className="mt-2">
            <MetricGroupTable
              group={{ metrics: warning.metrics, note: warning.limitations?.join('；') }}
              emptyHint="暂无指标"
            />
          </div>
        ) : (
          <Alert tone="warn" icon={<AlertTriangle className="size-3.5" strokeWidth={1.6} />}>
            {warning.reason ?? '预警表现层未接入'}
          </Alert>
        )}
      </Surface>

      <Surface padding="sm">
        <div className="text-dense font-semibold text-[var(--text-primary)]">第二层 · 结果可信性</div>
        <div className="mt-2">
          <MetricGroupTable group={data.credibility} emptyHint="暂无决策卡" />
        </div>
      </Surface>

      <Surface padding="sm">
        <div className="text-dense font-semibold text-[var(--text-primary)]">第三层 · 决策价值</div>
        <div className="mt-2">
          <MetricGroupTable group={data.decision_value} emptyHint="暂无决策卡" />
        </div>
      </Surface>

      {/* D. 历史危机回放 */}
      <Surface padding="sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-dense font-semibold text-[var(--text-primary)]">
            <History className="size-3.5" strokeWidth={1.6} />
            历史危机回放
          </div>
          <div className="flex flex-wrap items-center gap-3 text-meta text-[var(--text-tertiary)]">
            <span>
              可用 {crisis.available}/{crisis.total}
            </span>
            <span>
              命中率 {fmtRatio(crisis.hit_rate)}
              {crisis.hit_rate_ci
                ? ` [${fmtRatio(crisis.hit_rate_ci[0])}, ${fmtRatio(crisis.hit_rate_ci[1])}]`
                : ''}
            </span>
          </div>
        </div>
        <p className="meta mt-1">{crisis.note}</p>
        <div className="mt-2 space-y-2">
          {data.crises.map((row) => (
            <CrisisReplayRow key={row.campaign_id} row={row} />
          ))}
        </div>
      </Surface>

      {/* E. 基线对比 */}
      <Surface padding="sm">
        <div className="text-dense font-semibold text-[var(--text-primary)]">基线对比</div>
        {data.baselines.length === 0 ? (
          <EmptyState
            icon={<History className="size-6" strokeWidth={1.5} />}
            title="尚未运行论文实验"
            description="需先运行论文实验中的实验臂。"
          />
        ) : (
          <div className="mt-2 surface-card overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>组</TableHead>
                  <TableHead>实验臂</TableHead>
                  <TableHead align="right">L_action</TableHead>
                  <TableHead align="right">95% 区间</TableHead>
                  <TableHead align="right">p 值</TableHead>
                  <TableHead align="right">n</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.baselines.map((b) => (
                  <TableRow key={`${b.group}-${b.arm}`}>
                    <TableCell>{b.group}</TableCell>
                    <TableCell>{b.arm}</TableCell>
                    <TableCell mono align="right">
                      {fmtScore(b.value)}
                    </TableCell>
                    <TableCell mono align="right" muted>
                      {b.ci_low === null || b.ci_high === null
                        ? '—'
                        : `[${fmtScore(b.ci_low)}, ${fmtScore(b.ci_high)}]`}
                    </TableCell>
                    <TableCell mono align="right">
                      {b.p_value === null ? '—' : b.p_value.toFixed(3)}
                    </TableCell>
                    <TableCell mono align="right">
                      {b.n}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </Surface>

      {/* F. 口径与局限 */}
      <Surface padding="sm">
        <div className="text-dense font-semibold text-[var(--text-primary)]">口径与局限</div>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-meta leading-relaxed text-[var(--text-tertiary)]">
          {data.limitations.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </Surface>
    </div>
  );
};
