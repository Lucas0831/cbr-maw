import type { CatalogComponentType } from '@cbr-maw/a2ui-catalog';
import { checkNumericRef, REF_NUMERIC_FIELDS, validateCatalogComponent } from '@cbr-maw/a2ui-catalog';
import type { A2uiMessage } from '@cbr-maw/contracts';
import { Alert, Badge, Button, Divider, Metric, riskMeta, Surface } from '@cbr-maw/design-system';
import { AlertTriangle, ArrowRight, CheckCircle2, ShieldAlert } from 'lucide-react';
import React from 'react';
import { create } from 'zustand';

/**
 * `renderNode` 实际实现渲染分支的组件集合。
 * 必须与 `ALLOWED_CATALOG_COMPONENTS` 完全一致：白名单放行但无渲染器会让组件静默消失。
 * 由 `coverage.test.ts` 锁死。
 */
export const RENDERED_COMPONENTS: readonly CatalogComponentType[] = [
  'Column',
  'Row',
  'Grid',
  'Card',
  'Divider',
  'MetricCard',
  'RiskBadge',
  'EvidenceCard',
  'ConflictCard',
  'TransmissionChain',
  'ConfirmActionCard',
  'MarkdownProse',
  'ProbabilityLadder',
  'ActorCard',
  'ConflictMatrix',
  'MetricWithCI',
];

export interface A2uiComponentNode {
  id: string;
  component: string;
  props: Record<string, unknown>;
  children?: string[];
}

export interface A2uiSurfaceState {
  surfaceId: string;
  rootComponentId: string;
  components: Record<string, A2uiComponentNode>;
  dataModel: Record<string, unknown>;
  interrupted?: boolean;
}

interface A2uiStore {
  surfaces: Record<string, A2uiSurfaceState>;
  applyMessage: (msg: A2uiMessage) => void;
  markInterrupted: (surfaceId: string) => void;
  clearSurfaces: () => void;
}

export const useA2uiStore = create<A2uiStore>((set) => ({
  surfaces: {},
  applyMessage: (msg) =>
    set((state) => {
      if (msg.type === 'createSurface') {
        return {
          surfaces: {
            ...state.surfaces,
            [msg.surfaceId]: {
              surfaceId: msg.surfaceId,
              rootComponentId: msg.rootComponentId,
              components: {},
              dataModel: {},
            },
          },
        };
      }
      if (msg.type === 'updateComponents') {
        const cur = state.surfaces[msg.surfaceId];
        if (!cur) return state;
        const nextComps = { ...cur.components };
        for (const c of msg.components) {
          nextComps[c.id] = c;
        }
        return {
          surfaces: {
            ...state.surfaces,
            [msg.surfaceId]: { ...cur, components: nextComps },
          },
        };
      }
      if (msg.type === 'updateDataModel') {
        const cur = state.surfaces[msg.surfaceId];
        if (!cur) return state;
        return {
          surfaces: {
            ...state.surfaces,
            [msg.surfaceId]: {
              ...cur,
              dataModel: { ...cur.dataModel, [msg.path]: msg.value },
            },
          },
        };
      }
      if (msg.type === 'deleteSurface') {
        const copy = { ...state.surfaces };
        delete copy[msg.surfaceId];
        return { surfaces: copy };
      }
      return state;
    }),
  markInterrupted: (surfaceId) =>
    set((state) => {
      const cur = state.surfaces[surfaceId];
      if (!cur) return state;
      return { surfaces: { ...state.surfaces, [surfaceId]: { ...cur, interrupted: true } } };
    }),
  clearSurfaces: () => set({ surfaces: {} }),
}));

const str = (v: unknown): string => (v === undefined || v === null ? '' : String(v));

/** 把结构化数值字段解析为展示文本；非 ref 或缺失时给出降级标注。 */
function resolveNumericField(
  raw: unknown,
  resolveEvidence: ((id: string) => { value: number; unit?: string } | null) | undefined,
): { text: string; unverified: boolean; pending: boolean } {
  const check = checkNumericRef(raw, false);
  if (check.status === 'streaming_pending') {
    return { text: '…', unverified: false, pending: true };
  }
  if (check.status === 'literal_violation') {
    // 明确字面数字或未核验文本：降级为灰色「未核验」，绝不当作确定性数值。
    return { text: typeof raw === 'string' ? raw : '未核验', unverified: true, pending: false };
  }
  const resolved = resolveEvidence?.(check.evidenceId);
  if (!resolved) {
    return { text: `未核验（${check.evidenceId}）`, unverified: true, pending: false };
  }
  return {
    text: `${resolved.value}${resolved.unit ? ` ${resolved.unit}` : ''}`,
    unverified: false,
    pending: false,
  };
}

export const A2uiSurfaceRenderer: React.FC<{
  surfaceId: string;
  onAction?: (actionId: string, idempotencyKey: string) => void;
  /** 证据解析器：把 ref("ev_xxx") 解析为确定性工具数值。 */
  resolveEvidence?: (evidenceId: string) => { value: number; unit?: string } | null;
}> = ({ surfaceId, onAction, resolveEvidence }) => {
  const surface = useA2uiStore((s) => s.surfaces[surfaceId]);
  if (!surface) return null;

  const renderNode = (nodeId: string): React.ReactNode => {
    const node = surface.components[nodeId];
    if (!node) return null;

    const check = validateCatalogComponent(node.component, node.props);
    if (!check.ok) {
      return (
        <Alert key={node.id} tone="danger" icon={<ShieldAlert className="size-3.5" strokeWidth={1.6} />}>
          {check.reason}
        </Alert>
      );
    }

    const children = node.children?.map((cid) => renderNode(cid));
    const p = node.props;

    switch (check.type) {
      case 'Column':
        return (
          <div key={node.id} className="flex flex-col gap-2.5">
            {children}
          </div>
        );
      case 'Row':
        return (
          <div key={node.id} className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            {children}
          </div>
        );
      case 'Grid':
        return (
          <div key={node.id} className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {children}
          </div>
        );
      case 'Card':
        return (
          <Surface key={node.id} padding="sm">
            {p.title ? (
              <div className="mb-2 flex items-baseline justify-between gap-2 border-b border-[var(--border-subtle)] pb-1.5">
                <span className="text-body font-semibold text-[var(--text-primary)]">{str(p.title)}</span>
                {p.subtitle ? <span className="meta shrink-0">{str(p.subtitle)}</span> : null}
              </div>
            ) : null}
            <div className="flex flex-col gap-2">{children}</div>
          </Surface>
        );
      case 'Divider':
        return <Divider key={node.id} />;
      case 'MetricCard': {
        const numeric = REF_NUMERIC_FIELDS.MetricCard ?? ['value'];
        const resolved = resolveNumericField(p[numeric[0]], resolveEvidence);
        return (
          <Metric
            key={node.id}
            label={str(p.label)}
            value={resolved.unverified ? `${resolved.text} · 未核验` : resolved.text}
            subtext={p.subtext ? str(p.subtext) : undefined}
          />
        );
      }
      case 'TransmissionChain': {
        const nodes = Array.isArray(p.nodes) ? (p.nodes as string[]) : [];
        return (
          <div
            key={node.id}
            className="flex flex-wrap items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2.5 py-2"
          >
            {nodes.map((n, idx) => (
              <React.Fragment key={`${n}-${idx}`}>
                <Badge tone="neutral" pill={false} className="font-mono-code">
                  {n}
                </Badge>
                {idx < nodes.length - 1 ? (
                  <ArrowRight className="size-3 text-[var(--text-tertiary)]" strokeWidth={1.6} aria-hidden />
                ) : null}
              </React.Fragment>
            ))}
          </div>
        );
      }
      case 'ConfirmActionCard':
        return (
          <Alert
            key={node.id}
            tone="warn"
            icon={<AlertTriangle className="size-3.5" strokeWidth={1.6} />}
            title={str(p.title)}
            action={
              <Button
                size="sm"
                variant="primary"
                onClick={() => onAction?.(str(p.action_id), str(p.idempotency_key))}
              >
                <CheckCircle2 className="size-3" strokeWidth={1.7} />
                确认执行
              </Button>
            }
          >
            {str(p.description)}
          </Alert>
        );
      case 'MarkdownProse':
        return (
          <p key={node.id} className="text-body leading-relaxed text-pretty text-[var(--text-secondary)]">
            {str(p.content)}
          </p>
        );
      case 'RiskBadge': {
        // 白名单校验通过但无渲染器会静默渲染为空白——比 fail-closed 更危险。
        const meta = riskMeta(str(p.level) || 'medium');
        return (
          <span key={node.id} className="inline-flex">
            <Badge tone={meta.tone}>{p.label ? str(p.label) : meta.label}</Badge>
          </span>
        );
      }
      case 'EvidenceCard':
        return (
          <Surface key={node.id} padding="sm">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-dense font-medium text-[var(--text-primary)]">{str(p.title)}</span>
              <span className="meta shrink-0">{str(p.evidence_id)}</span>
            </div>
            {p.as_of ? <div className="meta mt-0.5">as_of {str(p.as_of)}</div> : null}
            {p.excerpt ? (
              <p className="mt-1.5 text-dense leading-relaxed text-pretty text-[var(--text-secondary)]">
                {str(p.excerpt)}
              </p>
            ) : null}
          </Surface>
        );
      case 'ConflictCard':
        return (
          <Alert
            key={node.id}
            tone="warn"
            icon={<AlertTriangle className="size-3" strokeWidth={1.6} />}
            title={
              <span className="flex items-center gap-1.5">
                {str(p.topic)}
                <Badge tone="neutral" pill={false}>
                  {str(p.kind)}
                </Badge>
              </span>
            }
          >
            {str(p.resolution_note)}
          </Alert>
        );
      case 'ProbabilityLadder': {
        const horizons = Array.isArray(p.horizons)
          ? (p.horizons as Array<{ label: string; value: string | null; note?: string }>)
          : [];
        return (
          <Surface key={node.id} padding="sm">
            <div className="mb-2 flex items-baseline justify-between gap-2 border-b border-[var(--border-subtle)] pb-1.5">
              <span className="text-body font-semibold text-[var(--text-primary)]">
                {p.title ? str(p.title) : '分期限预警概率'}
              </span>
              {p.as_of ? <span className="meta shrink-0">as_of {str(p.as_of)}</span> : null}
            </div>
            <div className="flex flex-col gap-2">
              {horizons.map((h, idx) => {
                let text = '未接入';
                let unverified = false;
                let pct = 0;
                if (h.value !== null) {
                  const check = checkNumericRef(h.value, false);
                  if (check.status === 'ok') {
                    const resolved = resolveEvidence?.(check.evidenceId);
                    if (resolved) {
                      pct = resolved.value <= 1 ? resolved.value * 100 : resolved.value;
                      pct = Math.max(0, Math.min(100, pct));
                      text = `${pct.toFixed(1)}%`;
                    } else {
                      text = '未核验';
                      unverified = true;
                    }
                  } else {
                    text = '未核验';
                    unverified = true;
                  }
                }
                const missing = h.value === null;
                return (
                  <div key={`${h.label}-${idx}`} className="flex items-center gap-2.5">
                    <span className="w-14 shrink-0 text-dense text-[var(--text-secondary)]">
                      {str(h.label)}
                    </span>
                    <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-[var(--surface-inset)]">
                      <div
                        className={`h-full rounded-full ${
                          missing
                            ? 'bg-[var(--border-default)]'
                            : pct >= 50
                              ? 'bg-[var(--danger-solid)]'
                              : pct >= 25
                                ? 'bg-[var(--warn-solid)]'
                                : 'bg-[var(--info-solid)]'
                        }`}
                        style={{ width: `${missing ? 0 : Math.max(2, pct)}%` }}
                      />
                    </div>
                    <span
                      className={`w-16 shrink-0 text-right font-mono-code text-dense ${
                        missing || unverified ? 'text-[var(--text-tertiary)]' : 'text-[var(--text-primary)]'
                      }`}
                    >
                      {text}
                    </span>
                  </div>
                );
              })}
            </div>
          </Surface>
        );
      }
      case 'ActorCard': {
        const meta = p.level ? riskMeta(str(p.level)) : null;
        return (
          <Surface key={node.id} padding="sm">
            <div className="flex items-center justify-between gap-2">
              <span className="text-dense font-semibold text-[var(--text-primary)]">{str(p.role_label)}</span>
              {meta ? <Badge tone={meta.tone}>{meta.label}</Badge> : null}
            </div>
            <div className="mt-1.5 text-dense text-[var(--text-primary)]">
              建议动作：<span className="font-medium">{str(p.action)}</span>
            </div>
            {p.reason ? (
              <p className="mt-1 text-dense leading-relaxed text-pretty text-[var(--text-secondary)]">
                {str(p.reason)}
              </p>
            ) : null}
            {p.loss_basis ? <div className="meta mt-1.5">口径：{str(p.loss_basis)}</div> : null}
            {p.stale ? (
              <div className="meta mt-1 text-[var(--warn-ink)]">快照时点早于研判时点，结论可能过时</div>
            ) : null}
          </Surface>
        );
      }
      case 'ConflictMatrix': {
        const conflicts = Array.isArray(p.conflicts)
          ? (p.conflicts as Array<{
              kind: string;
              topic: string;
              roles_involved: string[];
              positions: Record<string, string>;
              resolved: boolean;
              resolution_note: string;
            }>)
          : [];
        const kindLabel: Record<string, string> = {
          fact: '事实分歧',
          directional: '方向分歧',
          preference: '偏好分歧',
          modality_conflict: '模态冲突',
        };
        return (
          <Surface key={node.id} padding="sm">
            <div className="mb-2 text-body font-semibold text-[var(--text-primary)]">
              {p.title ? str(p.title) : '核验与分歧'}
            </div>
            <div className="flex flex-col gap-2">
              {conflicts.length === 0 ? (
                <span className="text-dense text-[var(--text-tertiary)]">未检出分歧</span>
              ) : (
                conflicts.map((c, idx) => (
                  <div
                    key={`${c.topic}-${idx}`}
                    className="rounded-md border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2.5 py-2"
                  >
                    <div className="flex items-center gap-1.5">
                      <Badge tone={c.kind === 'preference' ? 'neutral' : 'warn'} pill={false}>
                        {kindLabel[c.kind] ?? c.kind}
                      </Badge>
                      <span className="min-w-0 flex-1 truncate text-dense font-medium text-[var(--text-primary)]">
                        {str(c.topic)}
                      </span>
                      <Badge tone={c.resolved ? 'ok' : 'danger'} pill={false}>
                        {c.resolved ? '已解决' : '未解决'}
                      </Badge>
                    </div>
                    <div className="mt-1 flex flex-col gap-0.5">
                      {Object.entries(c.positions ?? {}).map(([role, pos]) => (
                        <div key={role} className="text-meta text-[var(--text-secondary)]">
                          <span className="text-[var(--text-tertiary)]">{role}：</span>
                          {str(pos)}
                        </div>
                      ))}
                    </div>
                    {c.resolution_note ? <div className="meta mt-1">{str(c.resolution_note)}</div> : null}
                  </div>
                ))
              )}
            </div>
          </Surface>
        );
      }
      case 'MetricWithCI': {
        const fields = REF_NUMERIC_FIELDS.MetricWithCI ?? ['value'];
        const resolved = fields.map((f) => resolveNumericField(p[f], resolveEvidence));
        const [valueText] = resolved;
        const ciLow = resolved[1];
        const ciHigh = resolved[2];
        const pText = resolved[3];
        const hasCI = ciLow && ciHigh && !ciLow.unverified && !ciHigh.unverified;
        return (
          <Surface key={node.id} padding="sm">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-dense font-medium text-[var(--text-secondary)]">{str(p.label)}</span>
              {typeof p.n === 'number' ? <span className="meta shrink-0">n={p.n}</span> : null}
            </div>
            <div className="mt-1 flex items-baseline gap-1.5">
              <span
                className={`text-subtitle font-semibold ${
                  valueText.unverified ? 'text-[var(--text-tertiary)]' : 'text-[var(--text-primary)]'
                }`}
              >
                {valueText.unverified ? `${valueText.text} · 未核验` : valueText.text}
                {p.unit && !valueText.unverified ? (
                  <span className="ml-0.5 text-dense font-normal text-[var(--text-tertiary)]">
                    {str(p.unit)}
                  </span>
                ) : null}
              </span>
              {hasCI ? (
                <span className="text-meta text-[var(--text-tertiary)]">
                  [{ciLow.text}, {ciHigh.text}]
                </span>
              ) : (
                <span className="meta">区间未接入</span>
              )}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
              {pText && !pText.unverified ? <span className="meta">配对 p={pText.text}</span> : null}
              {typeof p.significant === 'boolean' ? (
                <Badge tone={p.significant ? 'ok' : 'neutral'} pill={false}>
                  {p.significant ? '显著' : '未观察到显著差异'}
                </Badge>
              ) : null}
            </div>
          </Surface>
        );
      }
      default:
        return null;
    }
  };

  return <div className="mt-2">{renderNode(surface.rootComponentId)}</div>;
};
