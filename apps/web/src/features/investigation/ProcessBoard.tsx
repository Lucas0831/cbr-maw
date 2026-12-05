import type { DecisionCard, RunEvent } from '@cbr-maw/contracts';
import { Badge, Button, EmptyState, formatTokenCount, StatusDot } from '@cbr-maw/design-system';
import { AlertTriangle, CheckCircle2, GitBranch, Loader2, Users } from 'lucide-react';
import React from 'react';

/**
 * 过程板：泳道（监管 / 机构 / 投资者）× 阶段（R0–R5）。
 *
 * 左侧 R0 是三主体并行独立分析；右侧协同带承载 R1–R5 的共享步骤。
 * 实时运行时显示真实 RunEvent；打开历史档案且事件未持久化时，
 * 退化为「结论态摘要」，明确标注来源，绝不伪造过程。
 */

const STAGES = ['R1', 'R2', 'R3', 'R4', 'R5'] as const;

const STAGE_META: Record<(typeof STAGES)[number], { title: string; sub: string }> = {
  R1: { title: '证据共享', sub: '统一证据池' },
  R2: { title: '交叉核验', sub: '语义 + 工具' },
  R3: { title: '分歧识别', sub: '事实 / 方向 / 偏好' },
  R4: { title: '协调处置', sub: '重算 / 裁决' },
  R5: { title: '交付核验', sub: '引用与定量' },
};

const LANES = [
  { id: 'regulator', label: '监管', ink: 'var(--role-regulator-ink)', tint: 'var(--role-regulator-tint)' },
  {
    id: 'institution',
    label: '机构',
    ink: 'var(--role-institution-ink)',
    tint: 'var(--role-institution-tint)',
  },
  { id: 'investor', label: '投资者', ink: 'var(--role-investor-ink)', tint: 'var(--role-investor-tint)' },
] as const;

const CONFLICT_KIND: Record<string, string> = {
  fact: '事实分歧',
  directional: '方向分歧',
  preference: '偏好分歧',
  modality_conflict: '模态冲突',
};

const RESOLVED_BY: Record<string, string> = {
  tool_recompute: '工具重算',
  evidence_grade: '证据分级',
  hitl: '人工裁决',
  preserved_preference: '保留偏好',
  unresolved: '未解决',
};

const ROLE_LABEL: Record<string, string> = {
  regulator: '监管',
  institution: '机构',
  investor: '投资者',
  financing: '融资方',
  single: '单智能体',
  crossValidator: '交叉核验',
};

const KIND_DOT: Record<string, string> = {
  tool_call: 'bg-[var(--info-solid)]',
  tool_result: 'bg-[var(--ok-solid)]',
  claim_rejected: 'bg-[var(--warn-solid)]',
  permission_denied: 'bg-[var(--danger-solid)]',
  conflict: 'bg-[var(--warn-solid)]',
  verdict: 'bg-[var(--ok-solid)]',
  stage_start: 'bg-[var(--text-tertiary)]',
  stage_end: 'bg-[var(--ok-solid)]',
  done: 'bg-[var(--ok-solid)]',
  error: 'bg-[var(--danger-solid)]',
};

const EventChip: React.FC<{ event: RunEvent }> = ({ event }) => {
  const tool = typeof event.detail?.tool === 'string' ? event.detail.tool : null;
  return (
    <div className="rounded border border-[var(--border-subtle)] bg-[var(--surface-base)] px-1.5 py-1">
      <div className="flex items-start gap-1">
        <span
          aria-hidden
          className={`mt-[5px] size-1 shrink-0 rounded-full ${KIND_DOT[event.kind] ?? 'bg-[var(--idle-solid)]'}`}
        />
        <span className="line-clamp-3 text-meta leading-snug text-pretty text-[var(--text-secondary)]">
          {event.message}
        </span>
      </div>
      {tool ? (
        <div className="mt-0.5 pl-2 font-mono-code text-meta text-[var(--text-tertiary)]">{tool}</div>
      ) : null}
    </div>
  );
};

const StageHead: React.FC<{ stage: string; count: number; active: boolean; completed: boolean }> = ({
  stage,
  count,
  active,
  completed,
}) => {
  const meta = STAGE_META[stage as (typeof STAGES)[number]];
  return (
    <div className="border-l border-[var(--border-subtle)] px-2 py-1.5 first:border-l-0">
      <div className="flex items-center justify-between gap-1">
        <span className="font-mono-code text-meta font-medium text-[var(--text-primary)]">{stage}</span>
        {active ? (
          <Loader2
            className="size-3 animate-spin text-[var(--info-ink)]"
            strokeWidth={1.8}
            aria-label="进行中"
          />
        ) : completed ? (
          <CheckCircle2 className="size-3 text-[var(--ok-ink)]" strokeWidth={1.8} aria-label="已完成" />
        ) : (
          <StatusDot tone={count > 0 ? 'info' : 'neutral'} />
        )}
      </div>
      <div className="mt-0.5 truncate text-meta text-[var(--text-secondary)]">{meta?.title ?? stage}</div>
      <div className="truncate text-meta text-[var(--text-tertiary)]">{meta?.sub ?? ''}</div>
    </div>
  );
};

export const ProcessBoard: React.FC<{
  events: RunEvent[];
  card: DecisionCard | null;
  isRunning: boolean;
  /** 失败后可从最近检查点续跑的阶段名。 */
  resumeStage?: string | null;
  onResume?: () => void;
}> = ({ events, card, isRunning, resumeStage, onResume }) => {
  const lastEvent = events[events.length - 1];
  const activeStage = isRunning ? lastEvent?.stage : undefined;
  const completedStages = new Set(
    events.filter((e) => e.kind === 'stage_end' || e.kind === 'done').map((e) => e.stage),
  );

  const shared = (stage: string) => events.filter((e) => e.stage === stage && !e.role);
  const laneEvents = (role: string) => events.filter((e) => e.stage === 'R0' && e.role === role);
  const prelude = events.filter((e) => e.stage === 'MI' || e.stage === 'MEMORY');

  const hasLiveEvents = events.length > 0;
  const roleCards = card?.role_cards ?? [];

  const fallbackShared = (stage: (typeof STAGES)[number]): string[] => {
    if (!card) return [];
    if (stage === 'R1') return [`汇总 ${card.evidence.length} 条证据`];
    if (stage === 'R2') return [`${card.semantic_checks.length} 条主张完成核验`];
    if (stage === 'R3') return [`识别 ${card.conflicts.length} 项跨主体分歧`];
    if (stage === 'R4')
      return [`已处置 ${card.conflicts.filter((c) => c.resolved).length} / ${card.conflicts.length} 项`];
    return [`核验${card.verification.passed ? '通过' : '未通过'}`];
  };

  return (
    <div className="surface-card flex h-full min-h-[360px] flex-col overflow-hidden">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-3 py-2">
        <div className="flex items-center gap-2">
          <GitBranch className="size-3.5 text-[var(--text-tertiary)]" strokeWidth={1.6} />
          <span className="text-dense font-medium text-[var(--text-primary)]">研判过程</span>
          {hasLiveEvents ? (
            <Badge tone="neutral" pill={false}>
              {events.length} 条事件
            </Badge>
          ) : card ? (
            <Badge tone="neutral" pill={false}>
              档案摘要
            </Badge>
          ) : null}
          {card ? (
            <span className="hidden text-meta text-[var(--text-tertiary)] sm:inline">
              {card.total_latency_ms > 0 ? `${(card.total_latency_ms / 1000).toFixed(1)}s · ` : ''}
              {card.total_tokens ? `${formatTokenCount(card.total_tokens)} tokens` : '—'}
            </span>
          ) : null}
        </div>
        <div className="flex items-center gap-3 text-meta text-[var(--text-tertiary)]">
          {onResume && !isRunning ? (
            <Button variant="secondary" size="sm" onClick={onResume}>
              从 {resumeStage ?? '断点'} 续跑
            </Button>
          ) : null}
          {LANES.map((lane) => (
            <span key={lane.id} className="inline-flex items-center gap-1">
              <span aria-hidden className="size-1.5 rounded-full" style={{ background: lane.ink }} />
              {lane.label}
            </span>
          ))}
        </div>
      </div>

      {prelude.length > 0 ? (
        <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 py-1.5">
          <span className="text-meta font-medium text-[var(--text-tertiary)]">准备</span>
          {prelude.slice(-4).map((ev, i) => (
            <span
              key={i}
              className="rounded bg-[var(--surface-base)] px-1.5 py-0.5 text-meta text-[var(--text-secondary)]"
            >
              {ev.message}
            </span>
          ))}
        </div>
      ) : null}

      {!hasLiveEvents && !card ? (
        <div className="flex flex-1 items-center justify-center">
          <EmptyState
            icon={<Users className="size-6" strokeWidth={1.5} />}
            title="还没有过程事件"
            description="点击上方「开始协同研判」。"
          />
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto">
          <div className="grid min-w-[860px] grid-cols-[52px_minmax(180px,0.95fr)_minmax(0,2.7fr)] grid-rows-[auto_repeat(3,minmax(96px,1fr))]">
            <div className="border-b border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2 py-1.5 text-meta text-[var(--text-tertiary)]">
              阶段
            </div>
            <div className="border-b border-l border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2 py-1.5">
              <div className="flex items-center justify-between gap-1">
                <span className="font-mono-code text-meta font-medium text-[var(--text-primary)]">R0</span>
                {isRunning && activeStage === 'R0' ? (
                  <Loader2 className="size-3 animate-spin text-[var(--info-ink)]" strokeWidth={1.8} />
                ) : completedStages.has('R0') ? (
                  <CheckCircle2 className="size-3 text-[var(--ok-ink)]" strokeWidth={1.8} />
                ) : (
                  <StatusDot tone={events.some((e) => e.stage === 'R0') ? 'info' : 'neutral'} />
                )}
              </div>
              <div className="mt-0.5 text-meta text-[var(--text-secondary)]">独立分析</div>
              <div className="text-meta text-[var(--text-tertiary)]">三主体并行</div>
            </div>
            <div className="border-b border-l border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2 py-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-meta font-medium text-[var(--text-primary)]">协同决策带</span>
                <span className="text-meta text-[var(--text-tertiary)]">五步</span>
              </div>
            </div>

            {LANES.map((lane, laneIndex) => (
              <React.Fragment key={lane.id}>
                <div
                  className="flex items-center justify-center border-b border-[var(--border-subtle)] px-1 py-2"
                  style={{ background: lane.tint }}
                >
                  <span
                    className="text-meta font-medium tracking-[0.08em]"
                    style={{ color: lane.ink, writingMode: 'vertical-rl' }}
                  >
                    {lane.label}
                  </span>
                </div>
                <div className="min-h-0 overflow-y-auto border-b border-l border-[var(--border-subtle)] p-1.5">
                  {hasLiveEvents ? (
                    <div className="space-y-1">
                      {laneEvents(lane.id).map((ev, i) => (
                        <EventChip key={i} event={ev} />
                      ))}
                      {laneEvents(lane.id).length === 0 ? (
                        <span className="text-meta text-[var(--text-tertiary)]">
                          {isRunning ? '等待中…' : '暂无事件'}
                        </span>
                      ) : null}
                    </div>
                  ) : (
                    (() => {
                      const rc = roleCards.find((r) => r.role === lane.id);
                      if (!rc) {
                        return (
                          <span className="text-meta text-[var(--text-tertiary)]">档案未包含该主体</span>
                        );
                      }
                      return (
                        <div className="space-y-1">
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-meta font-medium text-[var(--text-primary)]">
                              {rc.action_label_zh}
                            </span>
                            <Badge tone="neutral" pill={false}>
                              {rc.recommended_action}
                            </Badge>
                          </div>
                          <p className="line-clamp-3 text-meta leading-relaxed text-pretty text-[var(--text-secondary)]">
                            {rc.action_rationale}
                          </p>
                          <div className="text-meta text-[var(--text-tertiary)]">
                            {rc.claims.length} 条主张
                          </div>
                        </div>
                      );
                    })()
                  )}
                </div>
                {laneIndex === 0 ? (
                  <div className="row-span-3 min-h-0 border-b border-l border-[var(--border-subtle)]">
                    <div className="grid h-full grid-cols-5">
                      {STAGES.map((stage) => {
                        const stageEvents = shared(stage);
                        const fallback = fallbackShared(stage);
                        return (
                          <div
                            key={stage}
                            className="flex min-h-0 flex-col border-l border-[var(--border-subtle)] first:border-l-0"
                          >
                            <StageHead
                              stage={stage}
                              count={stageEvents.length}
                              active={activeStage === stage}
                              completed={completedStages.has(stage)}
                            />
                            <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-1.5">
                              {hasLiveEvents ? (
                                <div className="space-y-1">
                                  {stageEvents.map((ev, i) => (
                                    <EventChip key={i} event={ev} />
                                  ))}
                                  {stageEvents.length === 0 ? (
                                    <span className="text-meta text-[var(--text-tertiary)]">—</span>
                                  ) : null}
                                </div>
                              ) : (
                                <ul className="space-y-1">
                                  {fallback.map((text, i) => (
                                    <li
                                      key={i}
                                      className="rounded border border-dashed border-[var(--border-subtle)] px-1.5 py-1 text-meta leading-snug text-[var(--text-tertiary)]"
                                    >
                                      {text}
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : null}
              </React.Fragment>
            ))}
          </div>
        </div>
      )}

      {card && card.conflicts.length > 0 ? (
        <div className="shrink-0 border-t border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 py-2">
          <div className="mb-1.5 flex items-center gap-1.5 text-meta font-medium text-[var(--text-secondary)]">
            <Users className="size-3" strokeWidth={1.6} />
            分歧处置 {card.conflicts.filter((c) => c.resolved).length}/{card.conflicts.length}
          </div>
          <div className="flex gap-1.5 overflow-x-auto pb-0.5">
            {card.conflicts.slice(0, 4).map((c) => (
              <div
                key={c.conflict_id}
                className="min-w-[220px] max-w-[320px] shrink-0 rounded-md border border-[var(--border-subtle)] bg-[var(--surface-base)] px-2 py-1.5"
              >
                <div className="flex items-center justify-between gap-1">
                  <Badge tone={c.resolved ? 'ok' : 'warn'} pill={false}>
                    {CONFLICT_KIND[c.kind] ?? c.kind}
                  </Badge>
                  <span className="text-meta text-[var(--text-tertiary)]">
                    {c.roles_involved.map((r) => ROLE_LABEL[r] ?? r).join(' ↔ ')}
                  </span>
                </div>
                <div className="mt-0.5 line-clamp-1 text-meta text-[var(--text-secondary)]">{c.topic}</div>
                <div className="mt-0.5 flex items-center gap-1 text-meta text-[var(--text-tertiary)]">
                  {c.resolved ? (
                    <CheckCircle2 className="size-2.5 text-[var(--ok-ink)]" strokeWidth={2} />
                  ) : (
                    <AlertTriangle className="size-2.5 text-[var(--warn-ink)]" strokeWidth={2} />
                  )}
                  {RESOLVED_BY[c.resolved_by] ?? c.resolved_by}
                  {c.resolution_note ? `，${c.resolution_note}` : ''}
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
};
