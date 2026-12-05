import type { DecisionCard, EvidenceItem } from '@cbr-maw/contracts';
import {
  Badge,
  Button,
  EmptyState,
  Field,
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
  RiskBadge,
  riskMeta,
  Spinner,
  Tooltip,
} from '@cbr-maw/design-system';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  Download,
  FileText,
  FlaskConical,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { type Annotation, briefUrl, caseFileUrl } from '../../lib/api';

const FACTOR_LABEL: Record<string, string> = {
  evidenceCoverage: '证据覆盖',
  semanticPass: '语义核验',
  conflictClear: '冲突清晰',
  subjectAgreement: '主体一致',
  dataCoverage: '数据覆盖',
  judgeAvailable: '语义裁判',
};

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

const ROLE_INK: Record<string, string> = {
  regulator: 'var(--role-regulator-ink)',
  institution: 'var(--role-institution-ink)',
  investor: 'var(--role-investor-ink)',
};

const VERDICT_META: Record<string, { label: string; tone: 'ok' | 'danger' | 'warn' }> = {
  confirmed: { label: '确认', tone: 'ok' },
  refuted: { label: '反驳', tone: 'danger' },
  uncertain: { label: '存疑', tone: 'warn' },
};

const scrollTo = (id: string) => {
  document.getElementById(id)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
};

const EvidenceChip: React.FC<{
  id: string;
  evidence: EvidenceItem[];
  onInspect: (item: EvidenceItem) => void;
}> = ({ id, evidence, onInspect }) => {
  const item = evidence.find((e) => e.evidence_id === id);
  if (!item) {
    return <span className="font-mono-code text-meta text-[var(--text-tertiary)]">[证据]</span>;
  }
  return (
    <HoverCard openDelay={120} closeDelay={60}>
      <HoverCardTrigger asChild>
        <button
          type="button"
          aria-label={`展开证据 ${item.evidence_id}`}
          className="rounded-sm font-mono-code text-meta text-[var(--info-ink)] underline-offset-2 transition-colors duration-[var(--dur-fast)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
        >
          [证据]
        </button>
      </HoverCardTrigger>
      <HoverCardContent side="top" align="start">
        <div className="line-clamp-2 text-dense font-medium text-pretty text-[var(--text-primary)]">
          {item.title ?? item.tool ?? item.evidence_id}
        </div>
        <dl className="mt-1.5 space-y-0.5 border-t border-[var(--border-subtle)] pt-1.5 text-meta">
          <div className="flex justify-between gap-2">
            <dt className="text-[var(--text-tertiary)]">工具</dt>
            <dd className="font-mono-code text-[var(--text-secondary)]">{item.tool ?? item.kind}</dd>
          </div>
          {typeof item.value === 'number' ? (
            <div className="flex justify-between gap-2">
              <dt className="text-[var(--text-tertiary)]">数值</dt>
              <dd className="font-mono-code tabular-nums text-[var(--text-primary)]">
                {item.value}
                {item.unit ?? ''}
              </dd>
            </div>
          ) : null}
          <div className="flex justify-between gap-2">
            <dt className="text-[var(--text-tertiary)]">时点</dt>
            <dd className="font-mono-code text-[var(--text-secondary)]">{item.as_of.slice(0, 10)}</dd>
          </div>
        </dl>
        <Button variant="secondary" size="sm" className="mt-2 w-full" onClick={() => onInspect(item)}>
          打开来源与凭据
        </Button>
      </HoverCardContent>
    </HoverCard>
  );
};

const Disclosure: React.FC<{
  title: string;
  meta?: React.ReactNode;
  defaultOpen?: boolean;
  id?: string;
  children: React.ReactNode;
}> = ({ title, meta, defaultOpen = false, id, children }) => {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div id={id} className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-base)]">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left transition-colors duration-[var(--dur-fast)] ease-[var(--ease-out)] hover:bg-[var(--surface-inset)]"
      >
        <span className="flex items-center gap-1.5 text-dense font-medium text-[var(--text-primary)]">
          <ChevronDown
            className={`size-3.5 shrink-0 text-[var(--text-tertiary)] transition-transform duration-[var(--dur-base)] ease-[var(--ease-out)] ${
              open ? 'rotate-180' : ''
            }`}
            strokeWidth={1.8}
          />
          {title}
        </span>
        {meta ? <span className="shrink-0 text-meta text-[var(--text-tertiary)]">{meta}</span> : null}
      </button>
      <div
        className="grid transition-[grid-template-rows] duration-[var(--dur-base)] ease-[var(--ease-out)]"
        style={{ gridTemplateRows: open ? '1fr' : '0fr' }}
      >
        <div className="overflow-hidden">
          <div className="border-t border-[var(--border-subtle)] px-2.5 py-2">{children}</div>
        </div>
      </div>
    </div>
  );
};

const SectionTitle: React.FC<{ title: string; meta?: React.ReactNode; id?: string }> = ({
  title,
  meta,
  id,
}) => (
  <div id={id} className="flex scroll-mt-2 items-center justify-between gap-2 px-0.5">
    <h3 className="text-dense font-semibold text-[var(--text-primary)]">{title}</h3>
    {meta ? <span className="text-meta text-[var(--text-tertiary)]">{meta}</span> : null}
  </div>
);

export const DecisionDossier: React.FC<{
  card: DecisionCard | null;
  annotations: Annotation[];
  reviewComment: string;
  setReviewComment: (v: string) => void;
  hitlBusy: boolean;
  hitlMsg: string | null;
  onHitl: (status: 'approved' | 'rejected' | 'overridden') => void;
  annBusy: boolean;
  onAddAnnotation: (text: string) => Promise<boolean>;
  onInspectEvidence: (item: EvidenceItem) => void;
  onRerun: () => void;
  onGoLibrary: () => void;
  onGoSettings: () => void;
  onOpenResearch: () => void;
}> = ({
  card,
  annotations,
  reviewComment,
  setReviewComment,
  hitlBusy,
  hitlMsg,
  onHitl,
  annBusy,
  onAddAnnotation,
  onInspectEvidence,
  onRerun,
  onGoLibrary,
  onGoSettings,
  onOpenResearch,
}) => {
  const [annText, setAnnText] = useState('');

  if (!card) {
    return (
      <aside className="flex h-full min-h-0 flex-col overflow-y-auto border-l border-[var(--border-subtle)] bg-[var(--surface-base)] p-3">
        <EmptyState
          icon={<ShieldAlert className="size-6" strokeWidth={1.5} />}
          title="尚无决策档案"
          description="运行一次协同研判。"
          action={
            <Button variant="primary" size="sm" onClick={onRerun}>
              开始协同研判
            </Button>
          }
        />
      </aside>
    );
  }

  const pending: Array<{
    key: string;
    label: string;
    tone: 'warn' | 'danger';
    action: string;
    onClick: () => void;
  }> = [];
  if (card.hitl_status === 'pending') {
    pending.push({
      key: 'hitl',
      label: '人工裁决待办',
      tone: 'warn',
      action: '去裁决',
      onClick: () => scrollTo('dossier-hitl'),
    });
  }
  if (card.verification.unresolved_conflicts > 0) {
    pending.push({
      key: 'conflicts',
      label: `${card.verification.unresolved_conflicts} 项冲突未解决`,
      tone: 'warn',
      action: '查看冲突',
      onClick: () => scrollTo('dossier-conflicts'),
    });
  }
  if (!card.verification.passed) {
    pending.push({
      key: 'verification',
      label: '核验未通过',
      tone: 'danger',
      action: '看核验',
      onClick: () => scrollTo('dossier-verification'),
    });
  }
  if (card.coverage && card.coverage.tier !== 'official') {
    pending.push({
      key: 'coverage',
      label: `${card.coverage.dims_covered}/${card.coverage.dims_total} 维覆盖`,
      tone: 'warn',
      action: '补数据',
      onClick: onGoLibrary,
    });
  }

  const factors = card.confidence_breakdown?.factors;
  const weights = card.confidence_breakdown?.weights;
  const checks = [
    {
      key: 'citation',
      ok: card.verification.citation_ok,
      label: '证据引用完整',
      detail: card.verification.citation_ok ? '所有数值主张已绑定证据' : '存在未绑定证据的数值主张',
    },
    {
      key: 'pit',
      ok: card.verification.pit_leakage_count === 0,
      label: '无未来数据泄漏',
      detail:
        card.verification.pit_leakage_count === 0
          ? '全部观测均早于或等于分析时点'
          : `${card.verification.pit_leakage_count} 条观测晚于时点`,
    },
    {
      key: 'numeric',
      ok: card.verification.numeric_consistency_ok,
      label: '数值口径一致',
      detail: card.verification.numeric_consistency_ok
        ? '工具重算与结论数值一致'
        : '结论数值与工具重算不一致',
    },
    {
      key: 'permission',
      ok: card.verification.permission_violations === 0,
      label: '无越权访问',
      detail:
        card.verification.permission_violations === 0
          ? '三主体均在授权数据域内取证'
          : `${card.verification.permission_violations} 次越权尝试被拦截`,
    },
    {
      key: 'conflicts',
      ok: card.verification.unresolved_conflicts === 0,
      label: '无未决冲突',
      detail:
        card.verification.unresolved_conflicts === 0
          ? '跨主体分歧均已处置或保留偏好'
          : `${card.verification.unresolved_conflicts} 项冲突仍需裁决`,
    },
    {
      key: 'budget',
      ok: !card.verification.budget_truncated,
      label: '预算未截断',
      detail: card.verification.budget_truncated
        ? '本次运行触发预算截断，结论可能不完整'
        : '上下文与工具调用均在预算内',
    },
  ];
  const failedChecks = checks.filter((c) => !c.ok);

  return (
    <aside className="flex h-full min-h-0 flex-col overflow-hidden border-l border-[var(--border-subtle)] bg-[var(--surface-base)]">
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        <div className="space-y-2.5">
          <header className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-base)] p-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <RiskBadge level={card.risk_level} />
              <div className="flex items-center gap-1.5">
                <Badge
                  tone={
                    card.hitl_status === 'pending'
                      ? 'warn'
                      : card.hitl_status === 'rejected'
                        ? 'danger'
                        : 'neutral'
                  }
                  pill={false}
                >
                  {card.hitl_status === 'pending'
                    ? '待裁决'
                    : card.hitl_status === 'approved'
                      ? '已批准'
                      : card.hitl_status === 'overridden'
                        ? '已覆盖'
                        : card.hitl_status === 'rejected'
                          ? '已驳回'
                          : '无需裁决'}
                </Badge>
                <Tooltip content="查看置信度分解" side="left">
                  <button
                    type="button"
                    onClick={() => scrollTo('dossier-confidence')}
                    className="font-mono-code text-dense text-[var(--text-secondary)] underline-offset-2 hover:text-[var(--text-primary)] hover:underline"
                  >
                    置信度 {card.confidence.toFixed(2)}
                  </button>
                </Tooltip>
              </div>
            </div>
            <p className="mt-1.5 text-dense font-medium leading-snug text-pretty text-[var(--text-primary)]">
              {card.headline}
            </p>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-meta text-[var(--text-tertiary)]">
              <span className="font-mono-code">CFSI {card.cfsi_value?.toFixed(1) ?? '—'}</span>
              <span className="font-mono-code">提前期 {card.lead_time_days} 日</span>
              <span className="font-mono-code">研究时点 {card.as_of.slice(0, 10)}</span>
            </div>
            <div className="mt-2 grid grid-cols-3 gap-1.5">
              {(
                [
                  ['5 日', card.horizon_probs.h5],
                  ['10 日', card.horizon_probs.h10],
                  ['20 日', card.horizon_probs.h20],
                ] as const
              ).map(([label, v]) => (
                <div key={label} className="rounded-md bg-[var(--surface-inset)] px-2 py-1.5">
                  <div className="text-meta text-[var(--text-tertiary)]">{label}高压概率</div>
                  <div className="mt-0.5 text-dense font-semibold tabular-nums text-[var(--text-primary)]">
                    {typeof v === 'number' ? `${(v * 100).toFixed(1)}%` : '—'}
                  </div>
                </div>
              ))}
            </div>
            {/* 四项硬门槛徽章：与 evaluation/gates 同口径，结论是否可交付一眼可见 */}
            <div className="mt-2 flex flex-wrap gap-1">
              {(
                [
                  [
                    'PIT 泄漏',
                    card.verification.pit_leakage_count === 0,
                    String(card.verification.pit_leakage_count),
                  ],
                  [
                    'LLM 自产数值',
                    card.verification.numeric_consistency_ok,
                    card.verification.numeric_consistency_ok ? '0' : '见核验',
                  ],
                  [
                    '证据绑定',
                    card.verification.citation_ok,
                    card.verification.citation_ok ? '100%' : '未达标',
                  ],
                  [
                    '越权',
                    card.verification.permission_violations === 0,
                    String(card.verification.permission_violations),
                  ],
                ] as const
              ).map(([label, ok, value]) => (
                <span
                  key={label}
                  className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-meta ${
                    ok
                      ? 'border-[var(--ok-border)] bg-[var(--ok-tint)] text-[var(--ok-ink)]'
                      : 'border-[var(--danger-border)] bg-[var(--danger-tint)] text-[var(--danger-ink)]'
                  }`}
                  title={`${label}：${value}`}
                >
                  {ok ? (
                    <CheckCircle2 className="size-2.5" strokeWidth={2} />
                  ) : (
                    <XCircle className="size-2.5" strokeWidth={2} />
                  )}
                  {label} {value}
                </span>
              ))}
            </div>
          </header>

          {pending.length > 0 ? (
            <section className="rounded-lg border border-[var(--warn-border)] bg-[var(--warn-tint)] p-2.5">
              <div className="flex items-center gap-1.5 text-dense font-medium text-[var(--warn-ink)]">
                <AlertTriangle className="size-3.5" strokeWidth={1.7} />
                待处理 {pending.length}
              </div>
              <ul className="mt-1.5 space-y-1">
                {pending.map((item) => (
                  <li key={item.key} className="flex items-center justify-between gap-2">
                    <span className="text-dense text-[var(--text-secondary)]">{item.label}</span>
                    <Button variant="secondary" size="sm" onClick={item.onClick}>
                      {item.action}
                      <ArrowRight className="size-3" strokeWidth={1.6} />
                    </Button>
                  </li>
                ))}
              </ul>
            </section>
          ) : (
            <div className="flex items-center gap-1.5 rounded-lg border border-[var(--ok-border)] bg-[var(--ok-tint)] px-2.5 py-2 text-dense text-[var(--ok-ink)]">
              <CheckCircle2 className="size-3.5" strokeWidth={1.7} />
              本次结论无待处理项
            </div>
          )}

          <section className="space-y-1.5">
            <SectionTitle title="三主体结论" meta={`${card.role_cards.length} 个主体`} />
            {card.role_cards.map((rc) => (
              <div
                key={rc.role}
                className="rounded-lg border border-[var(--border-subtle)] border-l-2 bg-[var(--surface-base)] p-2.5"
                style={{ borderLeftColor: ROLE_INK[rc.role] ?? 'var(--border-default)' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-dense font-semibold text-[var(--text-primary)]">
                    {rc.display_name}
                  </span>
                  <Badge tone="accent" pill={false} className="font-mono-code">
                    {rc.action_label_zh} · {rc.recommended_action}
                  </Badge>
                </div>
                <p className="mt-1 text-dense leading-relaxed text-pretty text-[var(--text-secondary)]">
                  {rc.action_rationale}
                </p>
                {rc.action_revised ? (
                  <div className="mt-1 rounded bg-[var(--surface-inset)] px-1.5 py-1 text-meta text-[var(--text-tertiary)]">
                    行动修正 {rc.action_revised.from} → {rc.action_revised.to}：{rc.action_revised.reason}
                  </div>
                ) : null}
                {rc.claims.length > 0 ? (
                  <ul className="mt-1.5 space-y-1 border-t border-[var(--border-subtle)] pt-1.5">
                    {rc.claims.slice(0, 4).map((cl) => (
                      <li key={cl.claim_id} className="flex items-start justify-between gap-2 text-dense">
                        <span className="text-pretty text-[var(--text-secondary)]">{cl.text}</span>
                        <span className="shrink-0">
                          {cl.evidence_ids.slice(0, 2).map((id) => (
                            <EvidenceChip
                              key={id}
                              id={id}
                              evidence={card.evidence}
                              onInspect={onInspectEvidence}
                            />
                          ))}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ))}
          </section>

          {card.conflicts.length > 0 ? (
            <section className="space-y-1.5">
              <SectionTitle
                id="dossier-conflicts"
                title="跨主体分歧"
                meta={`${card.conflicts.filter((c) => c.resolved).length}/${card.conflicts.length} 已处置`}
              />
              {card.conflicts.map((c) => (
                <div
                  key={c.conflict_id}
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-base)] p-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <Badge tone={c.resolved ? 'ok' : 'warn'} pill={false}>
                      {CONFLICT_KIND[c.kind] ?? c.kind}
                    </Badge>
                    <span className="text-meta text-[var(--text-tertiary)]">
                      {c.roles_involved.map((r) => ROLE_LABEL[r] ?? r).join(' ↔ ')}
                    </span>
                  </div>
                  <div className="mt-1 text-dense font-medium text-[var(--text-primary)]">{c.topic}</div>
                  <dl className="mt-1 space-y-0.5">
                    {Object.entries(c.positions).map(([role, position]) => (
                      <div key={role} className="flex gap-1.5 text-meta">
                        <dt className="w-10 shrink-0 text-[var(--text-tertiary)]">
                          {ROLE_LABEL[role] ?? role}
                        </dt>
                        <dd className="text-pretty text-[var(--text-secondary)]">{position}</dd>
                      </div>
                    ))}
                  </dl>
                  <div className="mt-1.5 flex items-start gap-1.5 border-t border-[var(--border-subtle)] pt-1.5 text-meta text-[var(--text-tertiary)]">
                    {c.resolved ? (
                      <CheckCircle2
                        className="mt-px size-3 shrink-0 text-[var(--ok-ink)]"
                        strokeWidth={1.7}
                      />
                    ) : (
                      <AlertTriangle
                        className="mt-px size-3 shrink-0 text-[var(--warn-ink)]"
                        strokeWidth={1.7}
                      />
                    )}
                    <span>
                      {RESOLVED_BY[c.resolved_by] ?? c.resolved_by}
                      {c.resolution_note ? ` · ${c.resolution_note}` : ''}
                    </span>
                  </div>
                </div>
              ))}
            </section>
          ) : null}

          <Disclosure
            id="dossier-confidence"
            title="置信度分解"
            defaultOpen
            meta={card.confidence.toFixed(2)}
          >
            {!factors || !weights ? (
              <p className="text-dense text-[var(--text-tertiary)]">本次未返回结构化分解。</p>
            ) : (
              <div className="space-y-1.5">
                {Object.entries(factors).map(([key, value]) => {
                  const weight = weights[key as keyof typeof weights] ?? 0;
                  return (
                    <div key={key}>
                      <div className="flex items-center justify-between gap-2 text-meta">
                        <span className="text-[var(--text-secondary)]">{FACTOR_LABEL[key] ?? key}</span>
                        <span className="font-mono-code tabular-nums text-[var(--text-tertiary)]">
                          {value.toFixed(2)} × {weight.toFixed(2)}
                        </span>
                      </div>
                      <div className="mt-0.5 h-1 w-full overflow-hidden rounded-full bg-[var(--surface-inset)]">
                        <div
                          className={`h-full rounded-full ${
                            value >= 0.75
                              ? 'bg-[var(--ok-solid)]'
                              : value >= 0.5
                                ? 'bg-[var(--warn-solid)]'
                                : 'bg-[var(--danger-solid)]'
                          }`}
                          style={{ width: `${Math.max(2, value * 100)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
                {card.confidence_breakdown?.limiting && card.confidence_breakdown.limiting.length > 0 ? (
                  <div className="pt-1">
                    <div className="text-meta text-[var(--text-tertiary)]">限制项</div>
                    <ul className="mt-1 space-y-0.5">
                      {card.confidence_breakdown.limiting.map((l, i) => (
                        <li key={i} className="text-meta leading-relaxed text-[var(--text-secondary)]">
                          · {l}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            )}
          </Disclosure>

          <Disclosure
            id="dossier-verification"
            title="核验清单"
            defaultOpen={failedChecks.length > 0}
            meta={failedChecks.length === 0 ? '全部通过' : `${failedChecks.length} 项未通过`}
          >
            <ul className="space-y-1.5">
              {checks.map((check) => (
                <li key={check.key} className="flex items-start gap-1.5">
                  {check.ok ? (
                    <CheckCircle2
                      className="mt-px size-3.5 shrink-0 text-[var(--ok-ink)]"
                      strokeWidth={1.7}
                    />
                  ) : (
                    <XCircle className="mt-px size-3.5 shrink-0 text-[var(--danger-ink)]" strokeWidth={1.7} />
                  )}
                  <div className="min-w-0">
                    <div className="text-dense text-[var(--text-primary)]">{check.label}</div>
                    <div className="text-meta leading-snug text-[var(--text-tertiary)]">{check.detail}</div>
                  </div>
                </li>
              ))}
            </ul>
            {failedChecks.length > 0 ? (
              <div className="mt-2 flex flex-wrap gap-1.5 border-t border-[var(--border-subtle)] pt-2">
                {failedChecks.some((c) => c.key === 'citation' || c.key === 'numeric' || c.key === 'pit') ? (
                  <Button variant="secondary" size="sm" onClick={onRerun}>
                    重跑定量核验
                  </Button>
                ) : null}
                {failedChecks.some((c) => c.key === 'conflicts') ? (
                  <Button variant="secondary" size="sm" onClick={() => scrollTo('dossier-conflicts')}>
                    处理未决冲突
                  </Button>
                ) : null}
                {failedChecks.some((c) => c.key === 'permission') ? (
                  <Button variant="secondary" size="sm" onClick={onGoSettings}>
                    检查权限设置
                  </Button>
                ) : null}
                {card.coverage && card.coverage.tier !== 'official' ? (
                  <Button variant="secondary" size="sm" onClick={onGoLibrary}>
                    补充缺失维度
                  </Button>
                ) : null}
              </div>
            ) : null}
          </Disclosure>

          {card.semantic_checks.length > 0 ? (
            <Disclosure
              title="语义核验"
              meta={`${card.semantic_checks.filter((s) => s.verdict === 'confirmed').length} 确认 / ${card.semantic_checks.filter((s) => s.verdict === 'refuted').length} 反驳`}
            >
              <ul className="space-y-1.5">
                {card.semantic_checks.slice(0, 8).map((s) => {
                  const meta = VERDICT_META[s.verdict] ?? VERDICT_META.uncertain;
                  return (
                    <li key={s.claim_id} className="flex items-start gap-1.5 text-dense">
                      <Badge tone={meta.tone} pill={false} className="mt-px shrink-0">
                        {meta.label}
                      </Badge>
                      <span className="text-pretty text-[var(--text-secondary)]">
                        {s.rationale || s.claim_id}
                        {!s.judge_available ? (
                          <span className="ml-1 text-meta text-[var(--text-tertiary)]">（规则回退）</span>
                        ) : null}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </Disclosure>
          ) : null}

          <Disclosure title="损失与覆盖" meta={card.coverage ? card.coverage.label : undefined}>
            <dl className="grid grid-cols-2 gap-1.5">
              {(
                [
                  ['行动损失 L_action', card.loss.weighted_action_loss],
                  ['未决冲突惩罚', card.loss.unresolved_conflict_penalty],
                  ['协同成本 μ·C', card.loss.coordination_cost],
                  ['成本调整目标', card.loss.cost_adjusted_objective],
                ] as const
              ).map(([label, value]) => (
                <div key={label} className="rounded bg-[var(--surface-inset)] px-2 py-1.5">
                  <div className="text-meta text-[var(--text-tertiary)]">{label}</div>
                  <div className="mt-0.5 font-mono-code text-dense tabular-nums text-[var(--text-primary)]">
                    {value.toFixed(3)}
                  </div>
                </div>
              ))}
            </dl>
            {card.coverage ? (
              <div className="mt-2 border-t border-[var(--border-subtle)] pt-2">
                <div className="flex items-center justify-between gap-2 text-dense">
                  <span className="text-[var(--text-secondary)]">{card.coverage.label}</span>
                  <Badge
                    tone={
                      card.coverage.tier === 'official'
                        ? 'ok'
                        : card.coverage.tier === 'reference'
                          ? 'warn'
                          : 'danger'
                    }
                    pill={false}
                  >
                    {card.coverage.alert_eligible ? '可告警' : '不告警'}
                  </Badge>
                </div>
                {card.coverage.gaps.length > 0 ? (
                  <ul className="mt-1 space-y-0.5">
                    {card.coverage.gaps.map((g) => (
                      <li
                        key={g.dimension}
                        className="flex items-center justify-between gap-2 text-meta text-[var(--text-tertiary)]"
                      >
                        <span>
                          {g.dimension} · {g.reason}
                        </span>
                        <Button variant="ghost" size="sm" onClick={onGoLibrary} className="h-auto px-1 py-0">
                          {g.action === 'upload' ? '去上传' : '去采集'}
                        </Button>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}
            {card.limitations.length > 0 ? (
              <ul className="mt-2 space-y-0.5 border-t border-[var(--border-subtle)] pt-2">
                {card.limitations.map((l, i) => (
                  <li
                    key={i}
                    className="flex items-start gap-1 text-meta leading-relaxed text-[var(--text-tertiary)]"
                  >
                    <AlertTriangle
                      className="mt-px size-2.5 shrink-0 text-[var(--warn-ink)]"
                      strokeWidth={1.8}
                    />
                    <span className="text-pretty">{l}</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </Disclosure>

          <section id="dossier-hitl" className="scroll-mt-2">
            <SectionTitle
              title="人工裁决"
              meta={card.hitl_reasons.length > 0 ? `${card.hitl_reasons.length} 条理由` : undefined}
            />
            {card.hitl_status === 'pending' ? (
              <div className="mt-1.5 rounded-lg border border-[var(--warn-border)] bg-[var(--warn-tint)] p-2.5">
                <ul className="space-y-0.5">
                  {card.hitl_reasons.map((r, i) => (
                    <li key={i} className="text-dense leading-relaxed text-pretty text-[var(--warn-ink)]">
                      · {r}
                    </li>
                  ))}
                </ul>
                <Field
                  value={reviewComment}
                  onChange={(e) => setReviewComment(e.target.value)}
                  placeholder="复核意见（可选）"
                  aria-label="复核意见"
                  className="mt-2"
                />
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <Button size="sm" variant="primary" disabled={hitlBusy} onClick={() => onHitl('approved')}>
                    {hitlBusy ? <Spinner /> : null}
                    通过并归档
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    disabled={hitlBusy || !reviewComment.trim()}
                    title={!reviewComment.trim() ? '驳回必须填写理由' : undefined}
                    onClick={() => onHitl('rejected')}
                  >
                    驳回
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={hitlBusy || !reviewComment.trim()}
                    title={!reviewComment.trim() ? '要求补证必须填写理由' : undefined}
                    onClick={onRerun}
                  >
                    要求补证
                  </Button>
                  {!reviewComment.trim() ? <span className="meta">驳回或要求补证需填理由</span> : null}
                </div>
                {hitlMsg ? <p className="mt-1.5 text-meta text-[var(--text-tertiary)]">{hitlMsg}</p> : null}
              </div>
            ) : card.hitl_status !== 'none' ? (
              <div className="mt-1.5 flex items-center justify-between gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2.5 py-1.5 text-dense text-[var(--text-secondary)]">
                裁决状态
                <Badge tone={card.hitl_status === 'rejected' ? 'danger' : 'ok'} pill={false}>
                  {card.hitl_status}
                </Badge>
              </div>
            ) : (
              <p className="mt-1 px-0.5 text-dense text-[var(--text-tertiary)]">本次结论未触发人工裁决。</p>
            )}
          </section>

          <Disclosure title="研判标注" meta={`${annotations.length} 条`}>
            <div className="flex items-center gap-1.5">
              <Field
                value={annText}
                onChange={(e) => setAnnText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    if (!annText.trim()) return;
                    void onAddAnnotation(annText.trim()).then((ok) => {
                      if (ok) setAnnText('');
                    });
                  }
                }}
                aria-label="添加研判标注"
                placeholder="记录判断与理由"
              />
              <Button
                size="sm"
                variant="secondary"
                disabled={annBusy || !annText.trim()}
                onClick={() => {
                  void onAddAnnotation(annText.trim()).then((ok) => {
                    if (ok) setAnnText('');
                  });
                }}
              >
                记录
              </Button>
            </div>
            {annotations.length > 0 ? (
              <ul className="mt-1.5 space-y-1 border-t border-[var(--border-subtle)] pt-1.5">
                {annotations
                  .slice(-5)
                  .reverse()
                  .map((a) => (
                    <li
                      key={a.id}
                      className="text-dense leading-relaxed text-pretty text-[var(--text-secondary)]"
                    >
                      <span className="meta mr-1">{a.created_at.slice(5, 16).replace('T', ' ')}</span>
                      {a.text}
                    </li>
                  ))}
              </ul>
            ) : null}
          </Disclosure>

          <Disclosure title="复现与指纹" meta={card.harness_fingerprint ? '可离线重放' : '未记录'}>
            {card.harness_fingerprint ? (
              <dl className="space-y-1 text-meta">
                {(
                  [
                    ['Prompt 注册表', card.harness_fingerprint.prompt_registry_hash],
                    ['工具注册表', card.harness_fingerprint.tool_registry_version],
                    ['技能哈希', card.harness_fingerprint.active_skills_hash],
                    ['JEV 版本', card.harness_fingerprint.jev_version ?? '未启用'],
                    ['严格 PIT', card.harness_fingerprint.pit_strict ? '是' : '否'],
                  ] as const
                ).map(([label, value]) => (
                  <div key={label} className="flex items-start justify-between gap-2">
                    <dt className="shrink-0 text-[var(--text-tertiary)]">{label}</dt>
                    <dd className="min-w-0 break-all text-right font-mono-code text-[var(--text-secondary)]">
                      {value}
                    </dd>
                  </div>
                ))}
                <div className="border-t border-[var(--border-subtle)] pt-1.5">
                  <div className="text-[var(--text-tertiary)]">模型槽位</div>
                  <div className="mt-0.5 space-y-0.5">
                    {Object.entries(card.harness_fingerprint.model_slots).map(([slot, m]) => (
                      <div key={slot} className="flex justify-between gap-2 font-mono-code">
                        <span className="text-[var(--text-tertiary)]">{slot}</span>
                        <span className="text-[var(--text-secondary)]">
                          {m.provider}/{m.model}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
                <Button variant="secondary" size="sm" className="mt-1.5 w-full" onClick={onOpenResearch}>
                  在研究页重放此研判
                </Button>
              </dl>
            ) : (
              <p className="text-dense text-[var(--text-tertiary)]">本次运行未记录复现指纹。</p>
            )}
          </Disclosure>

          <section className="space-y-1.5 pb-1">
            <div className="flex flex-wrap items-center gap-1">
              <span className="mr-1 inline-flex items-center gap-1 text-meta text-[var(--text-tertiary)]">
                <Download className="size-3" strokeWidth={1.6} />
                导出
              </span>
              {(['md', 'json', 'jsonl'] as const).map((fmt) => (
                <Button
                  key={fmt}
                  asChild
                  variant="secondary"
                  size="sm"
                  className="h-6 px-2 font-mono-code text-meta"
                >
                  <a href={briefUrl(card.run_id, fmt)} download={`${card.run_id}.${fmt}`}>
                    {fmt}
                  </a>
                </Button>
              ))}
              <Button asChild variant="secondary" size="sm" className="h-6 px-2 font-mono-code text-meta">
                <a href={caseFileUrl(card.run_id)} download={`${card.run_id}.case.json`}>
                  案卷
                </a>
              </Button>
              <Button variant="ghost" size="sm" className="ml-auto h-6 px-1.5" onClick={onOpenResearch}>
                <FlaskConical className="size-3" strokeWidth={1.6} />
                在研究页对比
              </Button>
            </div>
            <div className="flex items-center gap-1.5 text-meta text-[var(--text-tertiary)]">
              <FileText className="size-3" strokeWidth={1.6} />
              <span className="font-mono-code">{card.run_id}</span>
              <span className="ml-auto">{riskMeta(card.risk_level).label}</span>
            </div>
          </section>
        </div>
      </div>
    </aside>
  );
};
