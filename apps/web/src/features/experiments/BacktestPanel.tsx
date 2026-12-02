import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, History, XCircle } from 'lucide-react';
import { Badge, Button, EmptyState, Skeleton, Surface } from '@cbr-maw/design-system';

interface BacktestCase {
  campaign_id: string;
  title: string;
  as_of: string;
  available: boolean;
  baseline?: { level: string; cfsi: number };
  horizons?: Array<{ h: number; dayOffset: number; level: string | null; reachedHigh: boolean | null }>;
  hit?: boolean;
}

interface BacktestResponse {
  cases: BacktestCase[];
  summary: {
    total: number;
    available: number;
    predicted_high: number;
    hits: number;
    hit_rate: number | null;
    note: string;
  };
  error?: string;
}

const LEVEL_TONE: Record<string, 'ok' | 'warn' | 'danger' | 'info'> = {
  low: 'info',
  medium: 'warn',
  high: 'danger',
  critical: 'danger',
};

const LEVEL_ZH: Record<string, string> = {
  low: '低',
  medium: '中',
  high: '高',
  critical: '极高',
};

/**
 * 历史回测：只用确定性 CFSI 定级，不调用 LLM。
 * 目的是回答"这套压力指数在已知危机上是否提前给出了高等级"，
 * 与在线命中台账互补（一个是历史复核，一个是前瞻累积）。
 */
export const BacktestPanel: React.FC = () => {
  const { data, isLoading, refetch, isFetching } = useQuery<BacktestResponse>({
    queryKey: ['backtest'],
    queryFn: async () => (await fetch('/api/backtest')).json(),
    enabled: false,
  });

  return (
    <div className="space-y-3">
      <Surface>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
              <History className="h-3.5 w-3.5" strokeWidth={1.5} />
              历史危机回测
            </div>
            <p className="mt-1 max-w-[62ch] text-[11px] leading-relaxed text-[var(--text-tertiary)]">
              对 5 份历史危机档案，在危机当日计算压力定级，再看 5/10/20 日后是否真的进入高压力。
              全程确定性计算、零 token，可随时重跑。
            </p>
          </div>
          <Button size="sm" variant="secondary" onClick={() => void refetch()} disabled={isFetching}>
            {isFetching ? '计算中…' : data ? '重新回测' : '开始回测'}
          </Button>
        </div>

        {data?.summary ? (
          <div className="mt-3 grid grid-cols-3 gap-2">
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] p-2.5">
              <div className="text-[10px] text-[var(--text-tertiary)]">样本</div>
              <div className="mt-0.5 text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                {data.summary.available}/{data.summary.total}
              </div>
            </div>
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] p-2.5">
              <div className="text-[10px] text-[var(--text-tertiary)]">判定高压力</div>
              <div className="mt-0.5 text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                {data.summary.predicted_high}
              </div>
            </div>
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] p-2.5">
              <div className="text-[10px] text-[var(--text-tertiary)]">命中率</div>
              <div className="mt-0.5 text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                {data.summary.hit_rate === null ? '—' : `${(data.summary.hit_rate * 100).toFixed(0)}%`}
              </div>
            </div>
          </div>
        ) : null}
      </Surface>

      {isLoading || isFetching ? (
        <div className="space-y-2">
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
        </div>
      ) : !data ? (
        <EmptyState
          icon={<History className="h-6 w-6" strokeWidth={1.5} />}
          title="尚未运行回测"
          description="点击上方「开始回测」，系统会对每份历史危机档案计算压力定级与后续实际演化。"
        />
      ) : (
        <div className="space-y-2">
          {data.cases.map((c) => (
            <Surface key={c.campaign_id} padding="sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-[11px] font-medium text-[var(--text-primary)]">{c.title}</div>
                  <div className="mt-0.5 font-mono-code text-[10px] text-[var(--text-tertiary)]">
                    {c.as_of.slice(0, 10)}
                    {c.baseline ? ` · CFSI ${c.baseline.cfsi.toFixed(1)}` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  {!c.available ? (
                    <Badge tone="neutral">数据不足</Badge>
                  ) : (
                    <>
                      <Badge tone={LEVEL_TONE[c.baseline?.level ?? 'medium'] ?? 'neutral'}>
                        当日 {LEVEL_ZH[c.baseline?.level ?? ''] ?? c.baseline?.level}
                      </Badge>
                      {c.hit ? (
                        <span className="inline-flex items-center gap-1 text-[10px] text-[var(--ok-ink)]">
                          <CheckCircle2 className="h-3 w-3" strokeWidth={1.8} />
                          命中
                        </span>
                      ) : (c.baseline && ['high', 'critical'].includes(c.baseline.level)) ? (
                        <span className="inline-flex items-center gap-1 text-[10px] text-[var(--danger-ink)]">
                          <XCircle className="h-3 w-3" strokeWidth={1.8} />
                          未兑现
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[10px] text-[var(--text-tertiary)]">
                          <AlertTriangle className="h-3 w-3" strokeWidth={1.8} />
                          未预警
                        </span>
                      )}
                    </>
                  )}
                </div>
              </div>
              {c.horizons ? (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {c.horizons.map((h) => (
                    <span
                      key={h.h}
                      className={`rounded px-1.5 py-0.5 font-mono-code text-[10px] ${
                        h.level
                          ? 'bg-[var(--surface-inset)] text-[var(--text-secondary)]'
                          : 'bg-[var(--surface-inset)] text-[var(--text-tertiary)]'
                      }`}
                    >
                      +{h.h}日 {h.level ? LEVEL_ZH[h.level] ?? h.level : '—'}
                    </span>
                  ))}
                </div>
              ) : null}
            </Surface>
          ))}
          {data.summary?.note ? (
            <p className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 py-2 text-[10px] leading-relaxed text-[var(--text-tertiary)]">
              {data.summary.note}
            </p>
          ) : null}
        </div>
      )}
    </div>
  );
};
