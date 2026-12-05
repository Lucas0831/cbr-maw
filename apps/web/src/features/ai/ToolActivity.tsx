import type { AgentToolTrace } from '@cbr-maw/contracts';
import { Button, cn, Spinner, StatusDot } from '@cbr-maw/design-system';
import { ChevronRight, PanelRightOpen } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import type { ChatRetryProgress } from '../../lib/api';
import { useResourceDetail } from './ResourceDetail';

function toneFor(status: AgentToolTrace['status']) {
  if (status === 'ok') return 'ok' as const;
  if (status === 'error') return 'danger' as const;
  if (status === 'running') return 'accent' as const;
  return 'neutral' as const;
}

/** 同一 toolCallId 的 running → ok/error 原地替换，避免轨迹行重复堆积。 */
export function upsertToolTrace(traces: AgentToolTrace[], trace: AgentToolTrace): AgentToolTrace[] {
  const index = traces.findIndex((item) => item.id === trace.id);
  if (index < 0) return [...traces, trace];
  const next = [...traces];
  next[index] = { ...next[index], ...trace };
  return next;
}

function formatMs(ms: number): string {
  return ms >= 1_000 ? `${(ms / 1_000).toFixed(1)}s` : `${ms}ms`;
}

/**
 * 对话内的工具活动。
 *
 * 流式过程中自动展开，让用户看到 Agent 正在做什么；结束后收起为一行摘要，
 * 需要核对时再展开。同一 toolCallId 的 running → ok/error 原地替换。
 */
export const ToolActivity: React.FC<{
  traces: AgentToolTrace[];
  streaming: boolean;
  className?: string;
}> = ({ traces, streaming, className }) => {
  const openDetail = useResourceDetail().open;
  const [open, setOpen] = useState(false);
  if (traces.length === 0) return null;

  const running = traces.some((trace) => trace.status === 'running');
  const expanded = streaming || open;
  const totalMs = traces.reduce((sum, trace) => sum + (trace.status === 'running' ? 0 : trace.latency_ms), 0);
  const headline = running
    ? `执行中 · ${traces.length} 步`
    : `执行过程 · ${traces.length} 步 · ${formatMs(totalMs)}`;

  return (
    <div
      className={cn(
        'mt-2 overflow-hidden rounded-md border border-[var(--border-subtle)] bg-[var(--surface-inset)]',
        className,
      )}
    >
      <Button
        variant="ghost"
        size="sm"
        aria-expanded={expanded}
        onClick={() => setOpen((value) => !value)}
        className="h-6 w-full justify-start gap-1.5 px-2 text-meta"
      >
        <ChevronRight
          className={cn(
            'size-3 shrink-0 transition-transform duration-[var(--dur-fast)] ease-[var(--ease-out)]',
            expanded ? 'rotate-90' : '',
          )}
          strokeWidth={1.8}
        />
        <span className="truncate text-[var(--text-secondary)]">{headline}</span>
        {running ? <Spinner className="ml-auto size-3" /> : null}
      </Button>
      <div
        className={cn(
          'grid transition-[grid-template-rows] duration-[var(--dur-base)] ease-[var(--ease-out)]',
          expanded ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]',
        )}
      >
        <div className="overflow-hidden">
          <ul className="px-1.5 pb-1.5">
            {traces.map((trace) => {
              const input = (trace.detail as { input?: unknown } | undefined)?.input;
              const output = (trace.detail as { output?: unknown } | undefined)?.output;
              return (
                <li key={trace.id} className="border-t border-[var(--border-subtle)] first:border-t-0">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      openDetail({
                        title: trace.label,
                        subtitle: trace.status === 'error' ? '失败' : '工具调用',
                        detail: trace.summary,
                        input,
                        output,
                      })
                    }
                    className="h-auto w-full justify-start gap-1.5 rounded px-1 py-1 text-left hover:bg-[var(--surface-elevated)]"
                    title="点击查看完整入参与结果"
                  >
                    <StatusDot
                      tone={toneFor(trace.status)}
                      pulse={trace.status === 'running'}
                      className="mt-0.5"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-2">
                        <span className="truncate text-meta font-medium text-[var(--text-primary)]">
                          {trace.label}
                        </span>
                        {trace.status === 'running' ? null : (
                          <span className="shrink-0 font-mono-code text-meta text-[var(--text-tertiary)]">
                            {formatMs(trace.latency_ms)}
                          </span>
                        )}
                      </span>
                      <span className="mt-0.5 flex items-center gap-1">
                        <span
                          className="min-w-0 truncate text-meta text-[var(--text-tertiary)]"
                          title={trace.summary}
                        >
                          {trace.status === 'running' ? '正在执行…' : trace.summary}
                        </span>
                        <PanelRightOpen
                          className="size-2.5 shrink-0 text-[var(--text-tertiary)] opacity-0 transition-opacity group-hover:opacity-100"
                          strokeWidth={1.8}
                        />
                      </span>
                    </span>
                  </Button>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </div>
  );
};

/** 渐进式重试提示：告诉用户连接正在自动恢复，而不是让界面无故停住。 */
export const RetryNotice: React.FC<{ progress: ChatRetryProgress | null; className?: string }> = ({
  progress,
  className,
}) => {
  if (!progress) return null;
  const wait = progress.delay_ms > 0 ? `${(progress.delay_ms / 1000).toFixed(1)}s 后` : '正在';
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        'flex items-center gap-2 rounded-md border border-[var(--warn-border)] bg-[var(--warn-tint)] px-2.5 py-1.5 text-meta text-[var(--warn-ink)]',
        className,
      )}
    >
      <Spinner className="size-3 shrink-0" />
      <span className="shrink-0 font-medium">
        网关波动 · {wait}自动重试（{progress.attempt}/{progress.max_attempts}）
      </span>
      <span className="min-w-0 truncate text-[var(--text-tertiary)]">{progress.reason}</span>
    </div>
  );
};
