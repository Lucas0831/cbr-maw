import type { DecisionCard, EvidenceItem, RoleId } from '@cbr-maw/contracts';
import {
  Badge,
  Button,
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
  RiskBadge,
} from '@cbr-maw/design-system';
import { AlertTriangle, CheckCircle2, XCircle } from 'lucide-react';
import type React from 'react';

export { AnnotationPanel, EvidencePanel, ReviewPanel } from './ReviewExportPanels';

/**
 * 研判模块浮层内容。
 * 原决策档案的全部功能拆到这些面板里：主体结论、分歧、置信度、核验、
 * 损失与覆盖、人工裁决、标注、复现指纹与导出。
 */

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

export const EvidenceChip: React.FC<{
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

const PanelNote: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <p className="text-dense leading-relaxed text-[var(--text-tertiary)]">{children}</p>
);

export const ActorPanel: React.FC<{
  card: DecisionCard;
  role: RoleId;
  onInspectEvidence: (item: EvidenceItem) => void;
}> = ({ card, role, onInspectEvidence }) => {
  const rc = card.role_cards.find((item) => item.role === role);
  if (!rc) return <PanelNote>本次研判未包含该主体。</PanelNote>;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <span className="text-dense font-semibold" style={{ color: ROLE_INK[role] ?? 'var(--text-primary)' }}>
          {rc.display_name}
        </span>
        <Badge tone="neutral" pill={false} className="font-mono-code">
          {rc.action_label_zh} · {rc.recommended_action}
        </Badge>
      </div>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-meta text-[var(--text-tertiary)]">
        <RiskBadge level={rc.risk_level} />
        <span className="font-mono-code">视野 {rc.horizon_days} 日</span>
        <span className="font-mono-code">工具 {rc.tool_calls_count}</span>
        <span className="font-mono-code">{rc.claims.length} 条主张</span>
        {rc.draft_claims_rejected > 0 ? (
          <span className="text-[var(--warn-ink)]">拒收 {rc.draft_claims_rejected}</span>
        ) : null}
      </div>
      <p className="text-dense leading-relaxed text-pretty text-[var(--text-secondary)]">
        {rc.action_rationale}
      </p>
      {rc.action_revised ? (
        <div className="rounded bg-[var(--surface-inset)] px-1.5 py-1 text-meta text-[var(--text-tertiary)]">
          行动修正 {rc.action_revised.from} → {rc.action_revised.to}：{rc.action_revised.reason}
        </div>
      ) : null}
      <ul className="space-y-1.5 border-t border-[var(--border-subtle)] pt-1.5">
        {rc.claims.map((cl) => (
          <li key={cl.claim_id} className="space-y-0.5">
            <div className="flex items-start justify-between gap-2 text-dense">
              <span className="text-pretty text-[var(--text-secondary)]">{cl.text}</span>
              <span className="shrink-0 font-mono-code text-meta tabular-nums text-[var(--text-tertiary)]">
                {cl.confidence.toFixed(2)}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {cl.evidence_ids.map((id) => (
                <EvidenceChip key={id} id={id} evidence={card.evidence} onInspect={onInspectEvidence} />
              ))}
              <span className="text-meta text-[var(--text-tertiary)]">
                {cl.status === 'conflicted' ? '有分歧' : cl.claim_type}
              </span>
            </div>
          </li>
        ))}
        {rc.claims.length === 0 ? <PanelNote>该主体无通过核验的主张。</PanelNote> : null}
      </ul>
    </div>
  );
};

export const ConflictPanel: React.FC<{ card: DecisionCard }> = ({ card }) => {
  if (card.conflicts.length === 0) return <PanelNote>本次运行未识别到跨主体分歧。</PanelNote>;
  return (
    <div className="space-y-2">
      {card.conflicts.map((c) => (
        <div key={c.conflict_id} className="rounded-md border border-[var(--border-subtle)] p-2">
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
                <dt className="w-10 shrink-0 text-[var(--text-tertiary)]">{ROLE_LABEL[role] ?? role}</dt>
                <dd className="text-pretty text-[var(--text-secondary)]">{position}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-1.5 flex items-start gap-1.5 border-t border-[var(--border-subtle)] pt-1.5 text-meta text-[var(--text-tertiary)]">
            {c.resolved ? (
              <CheckCircle2 className="mt-px size-3 shrink-0 text-[var(--ok-ink)]" strokeWidth={1.7} />
            ) : (
              <AlertTriangle className="mt-px size-3 shrink-0 text-[var(--warn-ink)]" strokeWidth={1.7} />
            )}
            <span>
              {RESOLVED_BY[c.resolved_by] ?? c.resolved_by}
              {c.resolution_note ? ` · ${c.resolution_note}` : ''}
            </span>
          </div>
        </div>
      ))}
    </div>
  );
};

export const ConfidencePanel: React.FC<{ card: DecisionCard }> = ({ card }) => {
  const factors = card.confidence_breakdown?.factors;
  const weights = card.confidence_breakdown?.weights;
  if (!factors || !weights) return <PanelNote>本次未返回结构化分解。</PanelNote>;
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between text-meta">
        <span className="text-[var(--text-tertiary)]">综合置信度</span>
        <span className="font-mono-code text-dense font-semibold tabular-nums text-[var(--text-primary)]">
          {card.confidence.toFixed(2)}
        </span>
      </div>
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
      {card.confidence_breakdown?.limiting?.length ? (
        <div className="border-t border-[var(--border-subtle)] pt-1.5">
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
  );
};

export const VerificationPanel: React.FC<{
  card: DecisionCard;
  onRerun: () => void;
  onGoSettings: () => void;
}> = ({ card, onRerun, onGoSettings }) => {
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
  const failed = checks.filter((c) => !c.ok);
  return (
    <div className="space-y-2">
      <ul className="space-y-1.5">
        {checks.map((check) => (
          <li key={check.key} className="flex items-start gap-1.5">
            {check.ok ? (
              <CheckCircle2 className="mt-px size-3.5 shrink-0 text-[var(--ok-ink)]" strokeWidth={1.7} />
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
      {failed.length > 0 ? (
        <div className="flex flex-wrap gap-1.5 border-t border-[var(--border-subtle)] pt-2">
          {failed.some((c) => c.key === 'citation' || c.key === 'numeric' || c.key === 'pit') ? (
            <Button variant="secondary" size="sm" onClick={onRerun}>
              重跑定量核验
            </Button>
          ) : null}
          {failed.some((c) => c.key === 'permission') ? (
            <Button variant="secondary" size="sm" onClick={onGoSettings}>
              检查权限设置
            </Button>
          ) : null}
        </div>
      ) : null}
      {card.semantic_checks.length > 0 ? (
        <div className="border-t border-[var(--border-subtle)] pt-2">
          <div className="flex items-center justify-between text-meta text-[var(--text-tertiary)]">
            <span>语义核验</span>
            <span className="font-mono-code">
              {card.semantic_checks.filter((s) => s.verdict === 'confirmed').length} 确认 /{' '}
              {card.semantic_checks.filter((s) => s.verdict === 'refuted').length} 反驳
            </span>
          </div>
          <ul className="mt-1 space-y-1">
            {card.semantic_checks.slice(0, 8).map((s) => {
              const meta = VERDICT_META[s.verdict] ?? VERDICT_META.uncertain;
              return (
                <li key={s.claim_id} className="flex items-start gap-1.5 text-meta">
                  <Badge tone={meta.tone} pill={false} className="mt-px shrink-0">
                    {meta.label}
                  </Badge>
                  <span className="text-pretty text-[var(--text-secondary)]">
                    {s.rationale || s.claim_id}
                    {!s.judge_available ? (
                      <span className="ml-1 text-[var(--text-tertiary)]">（规则回退）</span>
                    ) : null}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </div>
  );
};

export const CoveragePanel: React.FC<{
  card: DecisionCard;
  onGoLibrary: () => void;
  onOpenResearch: () => void;
}> = ({ card, onGoLibrary, onOpenResearch }) => (
  <div className="space-y-2">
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
      <div className="border-t border-[var(--border-subtle)] pt-2">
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
      <ul className="space-y-0.5 border-t border-[var(--border-subtle)] pt-2">
        {card.limitations.map((l, i) => (
          <li
            key={i}
            className="flex items-start gap-1 text-meta leading-relaxed text-[var(--text-tertiary)]"
          >
            <AlertTriangle className="mt-px size-2.5 shrink-0 text-[var(--warn-ink)]" strokeWidth={1.8} />
            <span className="text-pretty">{l}</span>
          </li>
        ))}
      </ul>
    ) : null}
    <div className="border-t border-[var(--border-subtle)] pt-2">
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
        </dl>
      ) : (
        <PanelNote>本次运行未记录复现指纹。</PanelNote>
      )}
      <Button variant="secondary" size="sm" className="mt-1.5 w-full" onClick={onOpenResearch}>
        在研究页重放此研判
      </Button>
    </div>
  </div>
);
