import type { DecisionCard } from '@cbr-maw/contracts';
import { cn } from '@cbr-maw/design-system';
import { AlertTriangle, CheckCircle2, ChevronDown, XCircle } from 'lucide-react';
import type React from 'react';

export const VerificationGatesChips: React.FC<{ card: DecisionCard }> = ({ card }) => (
  <span className="inline-flex flex-wrap gap-1">
    {(
      [
        ['PIT 泄漏', card.verification.pit_leakage_count === 0, String(card.verification.pit_leakage_count)],
        [
          'LLM 自产数值',
          card.verification.numeric_consistency_ok,
          card.verification.numeric_consistency_ok ? '0' : '见核验',
        ],
        ['证据绑定', card.verification.citation_ok, card.verification.citation_ok ? '100%' : '未达标'],
        [
          '越权',
          card.verification.permission_violations === 0,
          String(card.verification.permission_violations),
        ],
      ] as const
    ).map(([label, ok, value]) => (
      <span
        key={label}
        className={cn(
          'inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-meta',
          ok
            ? 'border-[var(--ok-border)] bg-[var(--ok-tint)] text-[var(--ok-ink)]'
            : 'border-[var(--danger-border)] bg-[var(--danger-tint)] text-[var(--danger-ink)]',
        )}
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
  </span>
);

export const MODE_OPTIONS = [
  { value: 'collaborative', label: '三主体协同', hint: '各自分析，再对证据出联合结论' },
  { value: 'independent', label: '三主体独立对照', hint: '各自出卡，不做冲突仲裁' },
  { value: 'single', label: '单智能体基准', hint: '实验对照，不做协同' },
] as const;

export type PanelKey =
  | 'actor'
  | 'conflict'
  | 'confidence'
  | 'verification'
  | 'coverage'
  | 'annotation'
  | 'review'
  | 'evidence';

export const PANEL_TITLE: Record<PanelKey, string> = {
  actor: '主体结论',
  conflict: '跨主体分歧',
  confidence: '置信度分解',
  verification: '核验清单',
  coverage: '损失与覆盖',
  annotation: '研判标注',
  review: '复核签批',
  evidence: '证据清单',
};

export const Chip: React.FC<{
  label: string;
  value?: string;
  tone?: 'neutral' | 'ok' | 'warn' | 'danger' | 'info';
  onClick?: () => void;
  active?: boolean;
}> = ({ label, value, tone = 'neutral', onClick, active }) => (
  <button
    type="button"
    onClick={onClick}
    className={cn(
      'inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-meta transition-colors duration-[var(--dur-fast)]',
      tone === 'ok'
        ? 'border-[var(--ok-border)] bg-[var(--ok-tint)] text-[var(--ok-ink)]'
        : tone === 'warn'
          ? 'border-[var(--warn-border)] bg-[var(--warn-tint)] text-[var(--warn-ink)]'
          : tone === 'danger'
            ? 'border-[var(--danger-border)] bg-[var(--danger-tint)] text-[var(--danger-ink)]'
            : tone === 'info'
              ? 'border-[var(--info-border)] bg-[var(--info-tint)] text-[var(--info-ink)]'
              : 'border-[var(--border-default)] bg-[var(--surface-inset)] text-[var(--text-secondary)]',
      active
        ? 'border-[var(--border-strong)] ring-1 ring-[var(--focus-ring)]'
        : 'hover:border-[var(--border-strong)]',
    )}
  >
    <span>{label}</span>
    {value ? <span className="font-mono-code tabular-nums">{value}</span> : null}
  </button>
);

export const PendingStatusChip: React.FC<{
  pending: Array<{ panel: PanelKey; label: string }>;
  onSelectPanel: (panel: PanelKey | null) => void;
}> = ({ pending, onSelectPanel }) =>
  pending.length > 0 ? (
    <button
      type="button"
      onClick={() => onSelectPanel(pending[0]?.panel ?? null)}
      className="inline-flex items-center gap-1 rounded-md border border-[var(--warn-border)] bg-[var(--warn-tint)] px-1.5 py-0.5 text-meta text-[var(--warn-ink)] transition-colors duration-[var(--dur-fast)] hover:border-[var(--border-strong)]"
      title={pending.map((item) => item.label).join('；')}
    >
      <AlertTriangle className="size-2.5" strokeWidth={2} />
      待处理 {pending.length}
      <ChevronDown className="size-2.5" strokeWidth={2} />
    </button>
  ) : (
    <span className="inline-flex items-center gap-1 rounded-md border border-[var(--ok-border)] bg-[var(--ok-tint)] px-1.5 py-0.5 text-meta text-[var(--ok-ink)]">
      <CheckCircle2 className="size-2.5" strokeWidth={2} />
      无待处理项
    </span>
  );
