import type { DecisionCard } from '@cbr-maw/contracts';
import { Badge, Button, Field, RiskBadge, Spinner } from '@cbr-maw/design-system';
import { Download } from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { orpcClient } from '../../lib/orpc';
import { downloadTextFile } from '../../lib/streams';
import type { Annotation } from '../../lib/types';

export const AnnotationPanel: React.FC<{
  annotations: Annotation[];
  annBusy: boolean;
  onAdd: (text: string) => Promise<boolean>;
}> = ({ annotations, annBusy, onAdd }) => {
  const [text, setText] = useState('');
  const submit = () => {
    if (!text.trim()) return;
    void onAdd(text.trim()).then((ok) => {
      if (ok) setText('');
    });
  };
  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-1.5">
        <Field
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          }}
          aria-label="添加研判标注"
          placeholder="记录判断与理由"
        />
        <Button size="sm" variant="secondary" disabled={annBusy || !text.trim()} onClick={submit}>
          记录
        </Button>
      </div>
      {annotations.length > 0 ? (
        <ul className="space-y-1 border-t border-[var(--border-subtle)] pt-1.5">
          {annotations
            .slice(-6)
            .reverse()
            .map((a) => (
              <li key={a.id} className="text-dense leading-relaxed text-pretty text-[var(--text-secondary)]">
                <span className="meta mr-1">{a.created_at.slice(5, 16).replace('T', ' ')}</span>
                {a.text}
              </li>
            ))}
        </ul>
      ) : (
        <p className="text-dense leading-relaxed text-pretty text-[var(--text-tertiary)]">还没有标注。</p>
      )}
    </div>
  );
};

export const ReviewPanel: React.FC<{
  card: DecisionCard;
  reviewComment: string;
  setReviewComment: (v: string) => void;
  hitlBusy: boolean;
  hitlMsg: string | null;
  onHitl: (status: 'approved' | 'rejected' | 'overridden') => void;
  onRerun: () => void;
}> = ({ card, reviewComment, setReviewComment, hitlBusy, hitlMsg, onHitl, onRerun }) => (
  <div className="space-y-2">
    <div className="flex flex-wrap items-center justify-between gap-1.5">
      <RiskBadge level={card.risk_level} />
      <Badge
        tone={
          card.hitl_status === 'pending'
            ? 'warn'
            : card.hitl_status === 'rejected'
              ? 'danger'
              : card.hitl_status === 'approved'
                ? 'ok'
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
    </div>
    <p className="text-dense font-medium leading-snug text-pretty text-[var(--text-primary)]">
      {card.headline}
    </p>
    {card.hitl_status === 'pending' ? (
      <>
        <ul className="space-y-0.5 rounded-md border border-[var(--warn-border)] bg-[var(--warn-tint)] px-2 py-1.5">
          {card.hitl_reasons.map((r, i) => (
            <li key={i} className="text-meta leading-relaxed text-pretty text-[var(--warn-ink)]">
              · {r}
            </li>
          ))}
        </ul>
        <Field
          value={reviewComment}
          onChange={(e) => setReviewComment(e.target.value)}
          placeholder="复核意见（可选）"
          aria-label="复核意见"
        />
        <div className="flex flex-wrap items-center gap-1.5">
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
            onClick={onRerun}
          >
            要求补证
          </Button>
        </div>
        {!reviewComment.trim() ? <span className="meta">驳回或要求补证需填理由</span> : null}
      </>
    ) : card.hitl_status !== 'none' ? (
      <div className="flex items-center justify-between gap-2 rounded-md border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2 py-1.5 text-dense text-[var(--text-secondary)]">
        裁决状态
        <Badge tone={card.hitl_status === 'rejected' ? 'danger' : 'ok'} pill={false}>
          {card.hitl_status}
        </Badge>
      </div>
    ) : (
      <p className="text-dense leading-relaxed text-pretty text-[var(--text-tertiary)]">
        本次结论未触发人工裁决。
      </p>
    )}
    {hitlMsg ? <p className="text-meta text-[var(--text-tertiary)]">{hitlMsg}</p> : null}
    <div className="flex flex-wrap items-center gap-1 border-t border-[var(--border-subtle)] pt-2">
      <span className="mr-1 inline-flex items-center gap-1 text-meta text-[var(--text-tertiary)]">
        <Download className="size-3" strokeWidth={1.6} />
        导出
      </span>
      {(['md', 'json', 'jsonl'] as const).map((fmt) => (
        <Button
          key={fmt}
          variant="secondary"
          size="sm"
          className="h-6 px-2 font-mono-code text-meta"
          onClick={() => {
            void orpcClient.investigations.brief({ runId: card.run_id, format: fmt }).then((res) => {
              downloadTextFile(res.filename, res.content, res.contentType);
            });
          }}
        >
          {fmt}
        </Button>
      ))}
      <Button
        variant="secondary"
        size="sm"
        className="h-6 px-2 font-mono-code text-meta"
        onClick={() => {
          void orpcClient.investigations.caseFile({ id: card.run_id }).then((res) => {
            if (res.ok) downloadTextFile(res.filename, res.content, 'application/json;charset=utf-8');
          });
        }}
      >
        案卷
      </Button>
    </div>
  </div>
);

export const EvidencePanel: React.FC<{ card: DecisionCard }> = ({ card }) => {
  const tools = card.evidence.filter((e) => e.kind === 'tool').length;
  const kb = card.evidence.filter((e) => e.kind === 'kb').length;
  const signal = card.evidence.filter((e) => e.kind === 'signal').length;
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-meta text-[var(--text-tertiary)]">
        <span className="font-mono-code">共 {card.evidence.length} 条</span>
        <span className="font-mono-code">工具 {tools}</span>
        <span className="font-mono-code">知识 {kb}</span>
        <span className="font-mono-code">信号 {signal}</span>
      </div>
      <ul className="space-y-1">
        {card.evidence.slice(0, 40).map((e) => (
          <li key={e.evidence_id} className="rounded border border-[var(--border-subtle)] px-1.5 py-1">
            <div className="flex items-start justify-between gap-2">
              <span className="min-w-0 truncate text-meta text-[var(--text-secondary)]">
                {e.title ?? e.excerpt ?? e.evidence_id}
              </span>
              <span className="shrink-0 font-mono-code text-meta tabular-nums text-[var(--text-primary)]">
                {typeof e.value === 'number' ? `${e.value}${e.unit ?? ''}` : e.kind}
              </span>
            </div>
            <div className="mt-0.5 flex items-center gap-2 font-mono-code text-meta text-[var(--text-tertiary)]">
              <span>{e.tool ?? e.source ?? e.kind}</span>
              <span>{e.as_of.slice(0, 10)}</span>
            </div>
          </li>
        ))}
      </ul>
      {card.evidence.length === 0 ? (
        <p className="text-dense leading-relaxed text-pretty text-[var(--text-tertiary)]">
          本次结论没有绑定证据。
        </p>
      ) : null}
    </div>
  );
};
