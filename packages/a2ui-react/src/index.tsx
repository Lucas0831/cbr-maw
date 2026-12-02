import React from 'react';
import { create } from 'zustand';
import type { A2uiMessage } from '@cbr-maw/contracts';
import { validateCatalogComponent } from '@cbr-maw/a2ui-catalog';
import { AlertTriangle, ArrowRight, CheckCircle2, ShieldAlert } from 'lucide-react';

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

export const A2uiSurfaceRenderer: React.FC<{
  surfaceId: string;
  onAction?: (actionId: string, idempotencyKey: string) => void;
}> = ({ surfaceId, onAction }) => {
  const surface = useA2uiStore((s) => s.surfaces[surfaceId]);
  if (!surface) return null;

  const renderNode = (nodeId: string): React.ReactNode => {
    const node = surface.components[nodeId];
    if (!node) return null;

    const check = validateCatalogComponent(node.component, node.props);
    if (!check.ok) {
      return (
        <div
          key={node.id}
          className="flex items-center gap-2 rounded-md border border-[var(--danger-border)] bg-[var(--danger-tint)] px-3 py-2 text-xs text-[var(--danger-ink)]"
        >
          <ShieldAlert className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} />
          <span>{check.reason}</span>
        </div>
      );
    }

    const children = node.children?.map((cid) => renderNode(cid));
    const p = node.props;

    switch (check.type) {
      case 'Column':
        return <div key={node.id} className="flex flex-col gap-3">{children}</div>;
      case 'Row':
        return <div key={node.id} className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">{children}</div>;
      case 'Grid':
        return <div key={node.id} className="grid grid-cols-1 gap-3 md:grid-cols-2">{children}</div>;
      case 'Card':
        return (
          <div key={node.id} className="surface-card p-3.5">
            {p.title ? (
              <div className="mb-2.5 flex items-baseline justify-between border-b border-[var(--border-subtle)] pb-2">
                <span className="text-xs font-semibold text-[var(--text-primary)]">{String(p.title)}</span>
                {p.subtitle ? (
                  <span className="font-mono-code text-[11px] text-[var(--text-tertiary)]">{String(p.subtitle)}</span>
                ) : null}
              </div>
            ) : null}
            <div className="flex flex-col gap-2.5">{children}</div>
          </div>
        );
      case 'Divider':
        return <div key={node.id} className="h-px w-full bg-[var(--border-subtle)]" />;
      case 'MetricCard':
        return (
          <div key={node.id} className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] p-2.5">
            <div className="text-[11px] text-[var(--text-tertiary)]">{String(p.label)}</div>
            <div className="mt-1 text-sm font-semibold tabular-nums text-[var(--text-primary)]">{String(p.value)}</div>
            {p.subtext ? <div className="mt-0.5 text-[11px] text-[var(--text-secondary)]">{String(p.subtext)}</div> : null}
          </div>
        );
      case 'TransmissionChain': {
        const nodes = Array.isArray(p.nodes) ? (p.nodes as string[]) : [];
        return (
          <div key={node.id} className="flex flex-wrap items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2.5 py-2">
            {nodes.map((n, idx) => (
              <React.Fragment key={n + idx}>
                <span className="rounded bg-[var(--surface-elevated)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)]">
                  {n}
                </span>
                {idx < nodes.length - 1 && <ArrowRight className="h-3 w-3 text-[var(--text-tertiary)]" strokeWidth={1.5} />}
              </React.Fragment>
            ))}
          </div>
        );
      }
      case 'ConfirmActionCard':
        return (
          <div key={node.id} className="rounded-lg border border-[var(--warn-border)] bg-[var(--warn-tint)] p-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-[var(--warn-ink)]">
              <AlertTriangle className="h-3.5 w-3.5" strokeWidth={1.5} />
              <span>{String(p.title)}</span>
            </div>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">{String(p.description)}</p>
            <button
              type="button"
              onClick={() => onAction?.(String(p.action_id), String(p.idempotency_key))}
              className="mt-2.5 inline-flex items-center gap-1.5 rounded-md bg-[var(--accent-primary)] px-2.5 py-1 text-xs font-medium text-[var(--accent-ink)] tactile-press"
            >
              <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.5} />
              确认执行
            </button>
          </div>
        );
      case 'MarkdownProse':
        return <p key={node.id} className="text-xs leading-relaxed text-[var(--text-secondary)]">{String(p.content)}</p>;
      default:
        return null;
    }
  };

  return <div className="mt-2">{renderNode(surface.rootComponentId)}</div>;
};
