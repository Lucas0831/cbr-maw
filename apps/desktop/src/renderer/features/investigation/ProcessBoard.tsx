import type { DecisionCard, RoleId, RoleStreamEvent, RunEvent, StageSnapshot } from '@cbr-maw/contracts';
import { Badge, Button, cn, EmptyState, formatTokenCount, StatusDot } from '@cbr-maw/design-system';
import { AlertTriangle, CheckCircle2, GitBranch, Loader2, Users, XCircle } from 'lucide-react';
import React from 'react';

/**
 * 研判过程画布：全宽「角色泳道 × R0–R5」矩阵。
 *
 * - 运行中由阶段快照驱动：每个阶段一旦完成就点亮并显示该阶段产物；
 * - R0 三泳道显示角色自然语言思考增量，与右侧对话研判块同源；
 * - 每个模块可点开锚定浮层，不离开画布就能看到完整明细；
 * - 打开历史档案且无快照时，退化为结论态摘要，绝不伪造过程。
 */

const STAGES = ['R1', 'R2', 'R3', 'R4', 'R5'] as const;

const STAGE_META: Record<(typeof STAGES)[number], { title: string; sub: string; panel: string }> = {
  R1: { title: '证据共享', sub: '统一证据池', panel: 'evidence' },
  R2: { title: '交叉核验', sub: '语义 + 工具', panel: 'verification' },
  R3: { title: '分歧识别', sub: '事实 / 方向 / 偏好', panel: 'conflict' },
  R4: { title: '协调处置', sub: '重算 / 裁决', panel: 'conflict' },
  R5: { title: '交付核验', sub: '引用与定量', panel: 'review' },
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

function tail(text: string, max = 96): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `…${flat.slice(-max)}` : flat;
}

const EventChip: React.FC<{ event: RunEvent }> = ({ event }) => {
  const tool = typeof event.detail?.tool === 'string' ? event.detail.tool : null;
  return (
    <div className="rounded border border-[var(--border-subtle)] bg-[var(--surface-base)] px-1.5 py-1">
      <div className="flex items-start gap-1">
        <span
          aria-hidden
          className={cn(
            'mt-[5px] size-1 shrink-0 rounded-full',
            KIND_DOT[event.kind] ?? 'bg-[var(--idle-solid)]',
          )}
        />
        <span className="line-clamp-2 text-meta leading-snug text-pretty text-[var(--text-secondary)]">
          {event.message}
        </span>
      </div>
      {tool ? (
        <div className="mt-0.5 pl-2 font-mono-code text-meta text-[var(--text-tertiary)]">{tool}</div>
      ) : null}
    </div>
  );
};

/** 阶段产物摘要：每个阶段都有自己的计数与结论，避免只看进度不看内容。 */
function stageFacts(
  stage: (typeof STAGES)[number],
  snap: StageSnapshot | undefined,
  card: DecisionCard | null,
): string[] {
  if (snap) {
    if (stage === 'R1') return [`共享证据 ${snap.shared_evidence?.length ?? 0} 条`];
    if (stage === 'R2') {
      const checks = snap.semantic_checks ?? [];
      return [`核验 ${checks.length} 条`, `${checks.filter((c) => c.verdict === 'confirmed').length} 确认`];
    }
    if (stage === 'R3') return [`分歧 ${snap.conflicts?.length ?? 0} 项`];
    if (stage === 'R4') {
      const list = snap.conflicts ?? [];
      return [`已处置 ${list.filter((c) => c.resolved).length}/${list.length}`];
    }
    if (stage === 'R5') return [snap.confidence ? `置信度 ${snap.confidence.value.toFixed(2)}` : '已核验'];
  }
  if (!card) return [];
  if (stage === 'R1') return [`汇总 ${card.evidence.length} 条证据`];
  if (stage === 'R2') return [`${card.semantic_checks.length} 条主张完成核验`];
  if (stage === 'R3') return [`识别 ${card.conflicts.length} 项跨主体分歧`];
  if (stage === 'R4') {
    return [`已处置 ${card.conflicts.filter((c) => c.resolved).length} / ${card.conflicts.length} 项`];
  }
  return [`核验${card.verification.passed ? '通过' : '未通过'}`, `置信度 ${card.confidence.toFixed(2)}`];
}

const StageCell: React.FC<{
  stage: (typeof STAGES)[number];
  snap?: StageSnapshot;
  events: RunEvent[];
  card: DecisionCard | null;
  active: boolean;
  completed: boolean;
  onOpen?: () => void;
}> = ({ stage, snap, events, card, active, completed, onOpen }) => {
  const meta = STAGE_META[stage];
  const facts = stageFacts(stage, snap, card);
  const failed = stage === 'R5' && card ? !card.verification.passed : false;
  return (
    <div className="flex min-h-0 flex-col border-l border-[var(--border-subtle)] first:border-l-0">
      <button
        type="button"
        onClick={onOpen}
        className="group flex w-full items-center justify-between gap-1 px-2 py-1.5 text-left transition-colors duration-[var(--dur-fast)] hover:bg-[var(--surface-inset)]"
      >
        <span className="flex items-center gap-1">
          <span className="font-mono-code text-meta font-medium text-[var(--text-primary)]">{stage}</span>
          <span className="text-meta text-[var(--text-secondary)]">{meta.title}</span>
        </span>
        {active ? (
          <Loader2 className="size-3 shrink-0 animate-spin text-[var(--info-ink)]" strokeWidth={1.8} />
        ) : completed ? (
          failed ? (
            <XCircle className="size-3 shrink-0 text-[var(--danger-ink)]" strokeWidth={1.9} />
          ) : (
            <CheckCircle2 className="size-3 shrink-0 text-[var(--ok-ink)]" strokeWidth={1.9} />
          )
        ) : (
          <StatusDot tone={snap ? 'info' : 'neutral'} />
        )}
      </button>
      <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-1.5">
        <div className="flex flex-wrap gap-1">
          {facts.map((fact) => (
            <span
              key={fact}
              className="rounded bg-[var(--surface-inset)] px-1 py-0.5 font-mono-code text-meta text-[var(--text-secondary)]"
            >
              {fact}
            </span>
          ))}
        </div>
        {snap?.summary ? (
          <p className="mt-1 line-clamp-2 text-meta leading-relaxed text-pretty text-[var(--text-tertiary)]">
            {snap.summary}
          </p>
        ) : null}
        <div className="mt-1 space-y-1">
          {events.slice(-3).map((ev, i) => (
            <EventChip key={i} event={ev} />
          ))}
          {events.length === 0 && !snap && !card ? (
            <span className="text-meta text-[var(--text-tertiary)]">—</span>
          ) : null}
        </div>
      </div>
    </div>
  );
};

export const ProcessBoard: React.FC<{
  events: RunEvent[];
  card: DecisionCard | null;
  isRunning: boolean;
  snapshots: StageSnapshot[];
  roleStreams: Array<{ role: RoleId; field: RoleStreamEvent['field']; text: string }>;
  hoverRole: RoleId | null;
  focusRole: RoleId | null;
  onHoverRole: (role: RoleId | null) => void;
  onSelectActor: (role: RoleId) => void;
  onSelectStage: (panel: string) => void;
  onSelectConflict: () => void;
  resumeStage?: string | null;
  onResume?: () => void;
}> = ({
  events,
  card,
  isRunning,
  snapshots,
  roleStreams,
  hoverRole,
  focusRole,
  onHoverRole,
  onSelectActor,
  onSelectStage,
  onSelectConflict,
  resumeStage,
  onResume,
}) => {
  const lastEvent = events[events.length - 1];
  const activeStage = isRunning ? lastEvent?.stage : undefined;
  const completedStages = new Set([
    ...snapshots.map((snap) => snap.stage),
    ...events.filter((e) => e.kind === 'stage_end' || e.kind === 'done').map((e) => e.stage),
  ]);
  const snapshotOf = (stage: string) => snapshots.find((snap) => snap.stage === stage);

  const shared = (stage: string) => events.filter((e) => e.stage === stage && !e.role);
  const laneEvents = (role: string) => events.filter((e) => e.stage === 'R0' && e.role === role);
  const prelude = events.filter((e) => e.stage === 'MI' || e.stage === 'MEMORY');
  const roleCards = card?.role_cards ?? [];
  const hasLive = events.length > 0 || snapshots.length > 0;

  const streamOf = (role: string): string => {
    const roleStream = roleStreams.filter((item) => item.role === role);
    const preferred = ['rationale', 'headline', 'claim'] as const;
    for (const field of preferred) {
      const hit = roleStream.find((item) => item.field === field && item.text.trim());
      if (hit) return hit.text;
    }
    return '';
  };

  const renderLaneBody = (
    lane: (typeof LANES)[number],
    rc: ReturnType<typeof roleCards.find>,
    stream: string | undefined,
  ) =>
    rc ? (
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-1">
          <span className="text-meta font-medium text-[var(--text-primary)]">{rc.action_label_zh}</span>
          <Badge tone="neutral" pill={false} className="font-mono-code">
            {rc.recommended_action}
          </Badge>
        </div>
        <p className="line-clamp-3 text-meta leading-relaxed text-pretty text-[var(--text-secondary)]">
          {rc.action_rationale}
        </p>
        <div className="flex flex-wrap gap-x-2 text-meta text-[var(--text-tertiary)]">
          <span>{rc.claims.length} 条主张</span>
          <span className="font-mono-code">工具 {rc.tool_calls_count}</span>
          {rc.draft_claims_rejected > 0 ? (
            <span className="text-[var(--warn-ink)]">拒收 {rc.draft_claims_rejected}</span>
          ) : null}
        </div>
      </div>
    ) : stream ? (
      <div className="space-y-1">
        <div className="flex items-center gap-1 text-meta text-[var(--info-ink)]">
          <Loader2 className="size-2.5 animate-spin" strokeWidth={2} />
          思考中
        </div>
        <p className="line-clamp-5 text-meta leading-relaxed text-pretty text-[var(--text-secondary)]">
          {tail(stream, 220)}
        </p>
      </div>
    ) : (
      <div className="space-y-1">
        {laneEvents(lane.id)
          .slice(-2)
          .map((ev, i) => (
            <EventChip key={i} event={ev} />
          ))}
        {laneEvents(lane.id).length === 0 ? (
          <span className="text-meta text-[var(--text-tertiary)]">
            {isRunning ? '等待取证…' : '暂无事件'}
          </span>
        ) : null}
      </div>
    );

  return (
    <div className="@container surface-card flex h-full min-h-[360px] flex-col overflow-hidden">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-3 py-2">
        <div className="flex items-center gap-2">
          <GitBranch className="size-3.5 text-[var(--text-tertiary)]" strokeWidth={1.6} />
          <span className="text-dense font-medium text-[var(--text-primary)]">研判过程</span>
          {isRunning ? (
            <Badge tone="info" pill={false}>
              {activeStage ?? '准备'} · 运行中
            </Badge>
          ) : hasLive ? (
            <Badge tone="neutral" pill={false}>
              {snapshots.length} 个阶段快照
            </Badge>
          ) : card ? (
            <Badge tone="neutral" pill={false}>
              档案摘要
            </Badge>
          ) : null}
          {card ? (
            <span className="hidden text-meta text-[var(--text-tertiary)] @lg:inline">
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

      {prelude.length > 0 || snapshots.some((s) => s.stage === 'MI' || s.stage === 'MEMORY') ? (
        <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 py-1.5">
          <span className="text-meta font-medium text-[var(--text-tertiary)]">准备</span>
          {(['MI', 'MEMORY'] as const).map((stage) => {
            const snap = snapshotOf(stage);
            if (!snap) return null;
            return (
              <span
                key={stage}
                className="rounded bg-[var(--surface-base)] px-1.5 py-0.5 font-mono-code text-meta text-[var(--text-secondary)]"
                title={snap.summary}
              >
                {stage} {snap.summary ?? ''}
              </span>
            );
          })}
          {(['MI', 'MEMORY'] as const).map((stage) =>
            prelude
              .filter((ev) => ev.stage === stage)
              .slice(-1)
              .map((ev, i) => (
                <span
                  key={`${stage}-${i}`}
                  className="rounded bg-[var(--surface-base)] px-1.5 py-0.5 text-meta text-[var(--text-secondary)]"
                >
                  {ev.message}
                </span>
              )),
          )}
        </div>
      ) : null}

      {!hasLive && !card ? (
        <div className="flex flex-1 items-center justify-center">
          <EmptyState
            icon={<Users className="size-6" strokeWidth={1.5} />}
            title="还没有过程事件"
            description="在右侧对话框发起研判，或点击上方「开始协同研判」。"
          />
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
          <div className="flex flex-col gap-3 p-2.5 @4xl:hidden">
            <section className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 px-0.5 text-meta">
                <span className="font-mono-code font-medium text-[var(--text-primary)]">R0 · 独立分析</span>
                <span className="text-[var(--text-tertiary)]">三主体并行</span>
              </div>
              <div className="grid grid-cols-1 gap-2 @xl:grid-cols-3">
                {LANES.map((lane) => {
                  const rc = roleCards.find((item) => item.role === lane.id);
                  const stream = streamOf(lane.id);
                  const focused = focusRole === lane.id;
                  const hovered = hoverRole === lane.id;
                  return (
                    <button
                      key={lane.id}
                      type="button"
                      onMouseEnter={() => onHoverRole(lane.id)}
                      onMouseLeave={() => onHoverRole(null)}
                      onClick={() => onSelectActor(lane.id)}
                      className={cn(
                        'rounded-md border border-[var(--border-subtle)] p-2 text-left transition-colors duration-[var(--dur-fast)]',
                        hovered || focused
                          ? 'bg-[var(--surface-elevated)]'
                          : 'bg-[var(--surface-base)] hover:bg-[var(--surface-inset)]',
                      )}
                      style={{ boxShadow: `inset 2px 0 0 ${lane.ink}` }}
                    >
                      <div
                        className="mb-1 flex items-center gap-1.5 text-meta font-medium"
                        style={{ color: lane.ink }}
                      >
                        <span
                          aria-hidden
                          className="size-1.5 rounded-full"
                          style={{ background: lane.ink }}
                        />
                        {lane.label}
                      </div>
                      {renderLaneBody(lane, rc, stream)}
                    </button>
                  );
                })}
              </div>
            </section>
            <section className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 px-0.5 text-meta">
                <span className="font-medium text-[var(--text-primary)]">协同决策带</span>
                <span className="text-[var(--text-tertiary)]">R1–R5 · 点开查看明细</span>
              </div>
              <div className="grid grid-cols-1 gap-2 @md:grid-cols-2 @2xl:grid-cols-3">
                {STAGES.map((stage) => (
                  <div
                    key={stage}
                    className="overflow-hidden rounded-md border border-[var(--border-subtle)] bg-[var(--surface-base)]"
                  >
                    <StageCell
                      stage={stage}
                      snap={snapshotOf(stage)}
                      events={shared(stage)}
                      card={card}
                      active={activeStage === stage}
                      completed={completedStages.has(stage)}
                      onOpen={() => onSelectStage(STAGE_META[stage].panel)}
                    />
                  </div>
                ))}
              </div>
            </section>
          </div>

          <div className="hidden h-full min-h-[300px] @4xl:grid @4xl:grid-cols-[56px_minmax(190px,1fr)_minmax(0,2.5fr)] @4xl:grid-rows-[auto_repeat(3,minmax(110px,1fr))]">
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
                  <StatusDot tone={snapshots.some((s) => s.stage === 'R0') ? 'info' : 'neutral'} />
                )}
              </div>
              <div className="mt-0.5 text-meta text-[var(--text-secondary)]">独立分析</div>
              <div className="text-meta text-[var(--text-tertiary)]">三主体并行</div>
            </div>
            <div className="border-b border-l border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2 py-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-meta font-medium text-[var(--text-primary)]">协同决策带</span>
                <span className="text-meta text-[var(--text-tertiary)]">五步 · 点开模块看明细</span>
              </div>
            </div>

            {LANES.map((lane, laneIndex) => {
              const rc = roleCards.find((item) => item.role === lane.id);
              const stream = streamOf(lane.id);
              const focused = focusRole === lane.id;
              const hovered = hoverRole === lane.id;
              return (
                <React.Fragment key={lane.id}>
                  <button
                    type="button"
                    onMouseEnter={() => onHoverRole(lane.id)}
                    onMouseLeave={() => onHoverRole(null)}
                    onClick={() => onSelectActor(lane.id)}
                    className={cn(
                      'flex items-center justify-center border-b border-[var(--border-subtle)] px-1 py-2 transition-shadow duration-[var(--dur-fast)]',
                      (hovered || focused) && 'ring-2 ring-inset ring-[var(--focus-ring)]',
                    )}
                    style={{ background: lane.tint }}
                    title={`查看${lane.label}结论`}
                  >
                    <span
                      className="text-meta font-medium tracking-[0.08em]"
                      style={{ color: lane.ink, writingMode: 'vertical-rl' }}
                    >
                      {lane.label}
                    </span>
                  </button>
                  <button
                    type="button"
                    onMouseEnter={() => onHoverRole(lane.id)}
                    onMouseLeave={() => onHoverRole(null)}
                    onClick={() => onSelectActor(lane.id)}
                    className={cn(
                      'min-h-0 overflow-y-auto border-b border-l border-[var(--border-subtle)] p-1.5 text-left transition-colors duration-[var(--dur-fast)]',
                      hovered || focused ? 'bg-[var(--surface-elevated)]' : 'hover:bg-[var(--surface-inset)]',
                    )}
                    style={{ boxShadow: `inset 2px 0 0 ${lane.ink}` }}
                  >
                    {renderLaneBody(lane, rc, stream)}
                  </button>
                  {laneIndex === 0 ? (
                    <div className="row-span-3 min-h-0 border-b border-l border-[var(--border-subtle)]">
                      <div className="grid h-full grid-cols-5">
                        {STAGES.map((stage) => (
                          <StageCell
                            key={stage}
                            stage={stage}
                            snap={snapshotOf(stage)}
                            events={shared(stage)}
                            card={card}
                            active={activeStage === stage}
                            completed={completedStages.has(stage)}
                            onOpen={() => onSelectStage(STAGE_META[stage].panel)}
                          />
                        ))}
                      </div>
                    </div>
                  ) : null}
                </React.Fragment>
              );
            })}
          </div>
        </div>
      )}

      {card && card.conflicts.length > 0 ? (
        <button
          type="button"
          onClick={onSelectConflict}
          className="shrink-0 border-t border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 py-2 text-left transition-colors duration-[var(--dur-fast)] hover:bg-[var(--surface-elevated)]"
        >
          <div className="mb-1.5 flex items-center gap-1.5 text-meta font-medium text-[var(--text-secondary)]">
            <Users className="size-3" strokeWidth={1.6} />
            分歧处置 {card.conflicts.filter((c) => c.resolved).length}/{card.conflicts.length}
            <span className="ml-auto text-[var(--text-tertiary)]">点开查看全部</span>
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
        </button>
      ) : null}
    </div>
  );
};
