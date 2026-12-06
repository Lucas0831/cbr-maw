import { IconButton, StatusDot } from '@cbr-maw/design-system';
import { Activity, FlaskConical, RefreshCw, ShieldAlert } from 'lucide-react';
import type React from 'react';

interface InitStatusSnapshot {
  kernel_ready?: boolean;
  collector_ready?: boolean;
  llm_configured?: boolean;
  llm_provider?: string;
  llm_model?: string;
  workspace_obs_count?: number;
  workspace_series_count?: number;
}

interface WelcomeStepOverviewProps {
  status?: InitStatusSnapshot;
  isFetching: boolean;
  onRefreshStatus: () => void;
}

const WORKFLOWS = [
  {
    icon: Activity,
    title: '态势监控',
    desc: '按日跟踪跨境压力指数（CFSI）与六维结构，缺数据直接标出。',
  },
  {
    icon: ShieldAlert,
    title: '协同研判',
    desc: '监管、机构、投资者独立分析再交叉核验，列出分歧与处置建议。',
  },
  {
    icon: FlaskConical,
    title: '策略验证',
    desc: '用历史样本核验命中率与误报率，记录各期限表现。',
  },
] as const;

const STAGES = ['独立分析', '证据共享', '交叉核验', '分歧识别', '协调处置', '交付核验'] as const;

export const WelcomeStepOverview: React.FC<WelcomeStepOverviewProps> = ({
  status,
  isFetching,
  onRefreshStatus,
}) => {
  const obsCount = status?.workspace_obs_count ?? 0;
  const seriesCount = status?.workspace_series_count ?? 0;

  return (
    <div className="grid w-full grid-cols-1 gap-8 text-left lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)] lg:items-center">
      <div>
        <h1 className="text-display font-semibold leading-[1.16] tracking-[-0.025em] text-balance text-[var(--text-primary)]">
          跨境金融风险
          <br />
          <span className="text-[var(--text-tertiary)]">每天看清变化</span>
        </h1>
        <p className="mt-3 max-w-[44ch] text-body leading-relaxed text-pretty text-[var(--text-secondary)]">
          在本地完成每日压力测算与多主体研判，每条结论都附原始证据。
        </p>

        <div className="mt-7 space-y-4">
          {WORKFLOWS.map((wf) => {
            const Icon = wf.icon;
            return (
              <div key={wf.title} className="flex items-start gap-3">
                <span className="mt-0.5 inline-flex size-8 shrink-0 items-center justify-center rounded-md border border-[var(--border-default)] bg-[var(--surface-base)] text-[var(--text-primary)]">
                  <Icon className="size-4" strokeWidth={1.6} />
                </span>
                <div className="min-w-0">
                  <div className="text-dense font-semibold text-[var(--text-primary)]">{wf.title}</div>
                  <p className="mt-0.5 text-dense leading-relaxed text-[var(--text-tertiary)]">{wf.desc}</p>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="space-y-3.5">
        {/* Geist 1px 精密工作台结构微缩预览（纯结构示意，不含编造数值） */}
        <div
          aria-hidden
          className="overflow-hidden rounded-xl border border-[var(--border-default)] bg-[var(--surface-base)] shadow-[var(--shadow-e2)]"
        >
          <div className="flex h-8 items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3">
            <div className="flex items-center gap-1.5">
              <span className="size-2 rounded-full bg-[var(--border-strong)]" />
              <span className="size-2 rounded-full bg-[var(--border-default)]" />
              <span className="size-2 rounded-full bg-[var(--border-default)]" />
            </div>
            <span className="font-mono-code text-meta text-[var(--text-tertiary)]">CBR-MAW</span>
          </div>

          <div className="grid grid-cols-[108px_minmax(0,1fr)]">
            <div className="space-y-2 border-r border-[var(--border-subtle)] bg-[var(--surface-inset)] p-3">
              <div className="h-2.5 w-14 rounded-sm bg-[var(--border-strong)]" />
              <div className="h-2 w-16 rounded-sm bg-[var(--border-default)]" />
              <div className="h-2 w-12 rounded-sm bg-[var(--border-subtle)]" />
              <div className="pt-3">
                <div className="h-2 w-10 rounded-sm bg-[var(--border-subtle)]" />
              </div>
            </div>

            <div className="space-y-3 p-3.5">
              <div className="flex items-center justify-between">
                <span className="text-meta font-medium text-[var(--text-secondary)]">三主体协同过程板</span>
                <div className="flex items-center gap-2 text-meta">
                  <span className="inline-flex items-center gap-1 text-[var(--role-regulator-ink)]">
                    <span className="size-1.5 rounded-full bg-current" />
                    监管
                  </span>
                  <span className="inline-flex items-center gap-1 text-[var(--role-institution-ink)]">
                    <span className="size-1.5 rounded-full bg-current" />
                    机构
                  </span>
                  <span className="inline-flex items-center gap-1 text-[var(--role-investor-ink)]">
                    <span className="size-1.5 rounded-full bg-current" />
                    投资者
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-6 gap-1.5">
                {STAGES.map((stage) => (
                  <div
                    key={stage}
                    className="rounded-md border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-1.5 py-2 text-center"
                  >
                    <div className="truncate text-meta text-[var(--text-tertiary)]">{stage}</div>
                    <div className="mt-2 space-y-1">
                      <div className="h-1 w-full rounded-full bg-[var(--border-default)]" />
                      <div className="h-1 w-3/4 rounded-full bg-[var(--border-subtle)]" />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* 实时本地环境自检卡 */}
        <div className="rounded-xl border border-[var(--border-default)] bg-[var(--surface-base)] p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-dense font-semibold text-[var(--text-primary)]">运行环境</span>
            <IconButton label="刷新环境状态" onClick={onRefreshStatus}>
              <RefreshCw className={`size-3.5 ${isFetching ? 'animate-spin' : ''}`} strokeWidth={1.6} />
            </IconButton>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2.5">
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 py-2">
              <div className="text-meta text-[var(--text-tertiary)]">量化内核</div>
              <div className="mt-1">
                <StatusDot
                  tone={status?.kernel_ready ? 'ok' : 'warn'}
                  label={status?.kernel_ready ? '就绪' : '启动中'}
                />
              </div>
            </div>
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 py-2">
              <div className="text-meta text-[var(--text-tertiary)]">数据采集</div>
              <div className="mt-1">
                <StatusDot
                  tone={status?.collector_ready ? 'ok' : 'warn'}
                  label={status?.collector_ready ? '就绪' : '待命'}
                />
              </div>
            </div>
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 py-2">
              <div className="text-meta text-[var(--text-tertiary)]">本地数据</div>
              <div className="mt-1 font-mono-code text-dense text-[var(--text-primary)]">
                {obsCount > 0 ? `${obsCount} 条观测 · ${seriesCount} 序列` : '暂未导入'}
              </div>
            </div>
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 py-2">
              <div className="text-meta text-[var(--text-tertiary)]">模型连接</div>
              <div className="mt-1 truncate text-dense text-[var(--text-primary)]">
                {status?.llm_configured ? (
                  <StatusDot tone="ok" label={`${status.llm_provider} · ${status.llm_model}`} />
                ) : (
                  <StatusDot tone="neutral" label="待配置" />
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
