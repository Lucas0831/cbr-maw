import type { CampaignMeta } from '@cbr-maw/contracts';
import {
  Alert,
  Badge,
  Button,
  EmptyState,
  Metric,
  riskMeta,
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
import { AlertTriangle, ArrowUpRight, History } from 'lucide-react';
import type React from 'react';
import { useId } from 'react';
import type { BacktestHorizon, BacktestResponse } from '../../lib/api';
import { useSetSpace } from '../../lib/nav';
import { useCaseStore } from '../../store/case';

export interface BacktestPanelProps {
  data: BacktestResponse | undefined;
  isLoading: boolean;
  isFetching: boolean;
  error: Error | null;
  campaigns: CampaignMeta[];
  onRun: () => void;
}

const HORIZON_DAYS = [5, 10, 20] as const;

function findHorizon(horizons: BacktestHorizon[] | undefined, h: number): BacktestHorizon | undefined {
  return horizons?.find((item) => item.h === h);
}

const HorizonCell: React.FC<{ horizon: BacktestHorizon | undefined }> = ({ horizon }) => {
  if (!horizon?.level) {
    return <span className="meta">—</span>;
  }
  const meta = riskMeta(horizon.level);
  return (
    <span className="inline-flex items-center justify-end gap-1.5">
      <Badge tone={meta.tone} pill={false}>
        {meta.short}
      </Badge>
      {horizon.reachedHigh ? (
        <span className="text-meta text-[var(--ok-ink)]" title="进入高压力区">
          ✓
        </span>
      ) : null}
    </span>
  );
};

/**
 * 历史回测：仅用确定性 CFSI 定级，不调用 LLM（零 token）。
 * 检验压力指数在 5 场已知历史危机当日是否已达到预警门槛，及后续 5/10/20 个交易日演化。
 */
export const BacktestPanel: React.FC<BacktestPanelProps> = ({
  data,
  isLoading,
  isFetching,
  error,
  campaigns,
  onRun,
}) => {
  const setSpace = useSetSpace();
  const setAsOf = useCaseStore((s) => s.setAsOf);
  const captionId = useId();
  const previewCaptionId = useId();

  const openInInvestigation = (asOfIso: string) => {
    setAsOf(asOfIso);
    setSpace('investigation');
  };

  const errorMessage = error?.message ?? data?.error ?? null;

  return (
    <div className="space-y-4">
      {errorMessage ? (
        <Alert
          tone="danger"
          icon={<AlertTriangle className="size-4" strokeWidth={1.6} aria-hidden="true" />}
          title="回测失败"
          action={
            <Button variant="secondary" size="sm" onClick={onRun}>
              重试
            </Button>
          }
        >
          {errorMessage}
        </Alert>
      ) : null}

      {isLoading || isFetching ? (
        <Surface className="space-y-2.5">
          <div className="grid grid-cols-2 gap-3 @2xl/experiments:grid-cols-4">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
          </div>
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </Surface>
      ) : !data ? (
        <>
          <Surface>
            <EmptyState
              icon={<History className="size-6" strokeWidth={1.5} />}
              title="暂无回测结果"
              description="按 5 场危机时点计算确定性 CFSI，核对后续 5 / 10 / 20 日高压演化。"
              action={
                <Button size="sm" variant="secondary" onClick={onRun}>
                  运行回测
                </Button>
              }
            />
          </Surface>

          {campaigns.length > 0 ? (
            <section
              aria-labelledby={previewCaptionId}
              className="surface-card overflow-auto overscroll-contain"
            >
              <Table>
                <caption id={previewCaptionId} className="sr-only">
                  内置历史危机档案清单与时点观测规模
                </caption>
                <TableHeader sticky>
                  <TableRow>
                    <TableHead>危机档案</TableHead>
                    <TableHead>情景特征</TableHead>
                    <TableHead align="right">观测 / 文本</TableHead>
                    <TableHead align="right">操作</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {campaigns.map((camp) => (
                    <TableRow key={camp.id} interactive>
                      <TableCell rowHeader>
                        <div className="text-dense font-medium text-[var(--text-primary)]">{camp.title}</div>
                        <div className="meta mt-0.5">{camp.date || camp.as_of.slice(0, 10)}</div>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge tone="neutral" pill={false}>
                            {camp.tag}
                          </Badge>
                          <span className="text-dense text-[var(--text-secondary)]">{camp.subtitle}</span>
                        </div>
                      </TableCell>
                      <TableCell mono align="right" className="whitespace-nowrap">
                        {camp.obs_count} · {camp.docs_count}
                      </TableCell>
                      <TableCell align="right" className="whitespace-nowrap">
                        <Button size="sm" variant="ghost" onClick={() => openInInvestigation(camp.as_of)}>
                          去研判
                          <ArrowUpRight className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </section>
          ) : null}
        </>
      ) : (
        <>
          {data.summary ? (
            <section aria-label="回测统计摘要">
              <div className="grid grid-cols-2 gap-3 @2xl/experiments:grid-cols-4">
                <Metric
                  label="可用样本"
                  value={`${data.summary.available}/${data.summary.total}`}
                  subtext="危机档案"
                />
                <Metric label="当日高压力" value={data.summary.predicted_high} subtext="high 及以上" />
                <Metric label="20 日命中" value={data.summary.hits} subtext="预警且期内兑现" />
                <Metric
                  label="命中率"
                  value={
                    data.summary.hit_rate === null ? '—' : `${(data.summary.hit_rate * 100).toFixed(0)}%`
                  }
                  subtext="确定性 CFSI"
                />
              </div>
            </section>
          ) : null}

          <section aria-labelledby={captionId} className="surface-card overflow-auto overscroll-contain">
            <Table>
              <caption id={captionId} className="sr-only">
                历史危机档案确定性 CFSI 基准定级与未来 5/10/20 日压力演化轨迹表
              </caption>
              <TableHeader sticky>
                <TableRow>
                  <TableHead>危机档案</TableHead>
                  <TableHead align="right">当日 CFSI</TableHead>
                  <TableHead align="right">当日定级</TableHead>
                  <TableHead align="right">+5 日</TableHead>
                  <TableHead align="right">+10 日</TableHead>
                  <TableHead align="right">+20 日</TableHead>
                  <TableHead>兑现判定</TableHead>
                  <TableHead align="right">操作</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.cases.map((c) => {
                  const baseMeta = riskMeta(c.baseline?.level);
                  return (
                    <TableRow key={c.campaign_id} interactive>
                      <TableCell rowHeader className="min-w-[200px]">
                        <div className="text-dense font-medium text-[var(--text-primary)]">{c.title}</div>
                        <div className="meta mt-0.5">{c.as_of.slice(0, 10)}</div>
                      </TableCell>

                      <TableCell mono align="right" className="whitespace-nowrap">
                        {c.available && c.baseline ? c.baseline.cfsi.toFixed(1) : '—'}
                      </TableCell>

                      <TableCell align="right" className="whitespace-nowrap">
                        {!c.available ? (
                          <Badge tone="neutral" pill={false}>
                            数据不足
                          </Badge>
                        ) : (
                          <Badge tone={baseMeta.tone} pill={false}>
                            {baseMeta.short}
                          </Badge>
                        )}
                      </TableCell>

                      {HORIZON_DAYS.map((h) => (
                        <TableCell key={h} align="right" className="whitespace-nowrap">
                          <HorizonCell horizon={findHorizon(c.horizons, h)} />
                        </TableCell>
                      ))}

                      <TableCell className="whitespace-nowrap">
                        {!c.available ? (
                          <StatusDot tone="neutral" label="数据不足" />
                        ) : c.hit ? (
                          <StatusDot tone="ok" label="命中" />
                        ) : c.baseline && ['high', 'critical'].includes(c.baseline.level) ? (
                          <StatusDot tone="danger" label="未兑现" />
                        ) : (
                          <StatusDot tone="neutral" label="未预警" />
                        )}
                      </TableCell>

                      <TableCell align="right" className="whitespace-nowrap">
                        <Button size="sm" variant="ghost" onClick={() => openInInvestigation(c.as_of)}>
                          去研判
                          <ArrowUpRight className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </section>

          {data.summary?.note ? (
            <p className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 py-2 text-meta leading-relaxed text-pretty text-[var(--text-tertiary)]">
              {data.summary.note}
            </p>
          ) : null}
        </>
      )}
    </div>
  );
};
