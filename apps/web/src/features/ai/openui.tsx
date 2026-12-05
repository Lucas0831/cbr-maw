import { Badge, Button, Spinner } from '@cbr-maw/design-system';
import {
  createLibrary,
  defineComponent,
  Renderer,
  type RendererProps,
  useIsStreaming,
  useRenderNode,
} from '@openuidev/react-lang';
import { AlertTriangle, Info, ShieldAlert } from 'lucide-react';
import type React from 'react';
import { createContext, Fragment, useContext } from 'react';
import { z } from 'zod/v4';
import { URI_RE, UriChip } from './UriChip';

/**
 * 工作台的结构化回答组件。
 *
 * 组件名与 `apps/server/src/agent/pi-harness.ts` 的提示词一一对应；
 * 改这里时必须同步服务端签名，否则模型会生成不存在的组件。
 */

export type OpenUiAction =
  | 'sweep'
  | 'intraday'
  | 'reindex'
  | 'open_situation'
  | 'open_library'
  | 'open_doctor';

interface OpenUiRuntime {
  busyAction: string | null;
  runAction: (action: OpenUiAction) => void;
}

const OpenUiRuntimeContext = createContext<OpenUiRuntime>({
  busyAction: null,
  runAction: () => undefined,
});

export const OpenUiRuntimeProvider = OpenUiRuntimeContext.Provider;

function useChildren(children: unknown[] | undefined) {
  const renderNode = useRenderNode();
  return (children ?? []).map((child, index) => <Fragment key={index}>{renderNode(child)}</Fragment>);
}

const Answer = defineComponent({
  name: 'Answer',
  description: '回答的结构化容器；root 必须使用它',
  props: z.object({
    children: z.array(z.any()).optional(),
    title: z.string().optional(),
  }),
  component: ({ props }) => {
    const children = useChildren(props.children);
    return (
      <div className="space-y-2.5">
        {props.title ? (
          <div className="text-dense font-medium text-[var(--text-primary)]">{props.title}</div>
        ) : null}
        {children}
      </div>
    );
  },
});

const Section = defineComponent({
  name: 'Section',
  description: '带标题的分组',
  props: z.object({
    title: z.string(),
    children: z.array(z.any()).optional(),
    hint: z.string().optional(),
  }),
  component: ({ props }) => {
    const children = useChildren(props.children);
    return (
      <section className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-base)]">
        <div className="flex items-baseline justify-between gap-2 border-b border-[var(--border-subtle)] px-3 py-2">
          <h3 className="text-dense font-medium text-[var(--text-primary)]">{props.title}</h3>
          {props.hint ? (
            <span className="shrink-0 text-meta text-[var(--text-tertiary)]">{props.hint}</span>
          ) : null}
        </div>
        <div className="space-y-2 px-3 py-2.5">{children}</div>
      </section>
    );
  },
});

const Metric = defineComponent({
  name: 'Metric',
  description: '单个指标',
  props: z.object({
    label: z.string(),
    value: z.string(),
    note: z.string().optional(),
  }),
  component: ({ props }) => {
    // `note` 常写成「证据：series://...」；把句柄从文字里抽出来单独渲染成可悬浮的芯片。
    const evidenceUri = props.note?.match(URI_RE)?.[0];
    const noteText = evidenceUri
      ? props.note
          ?.replace(evidenceUri, '')
          .replace(/证据\s*[:：]?\s*/, '')
          .trim()
      : props.note;
    return (
      <div className="flex items-baseline justify-between gap-3 border-b border-[var(--border-subtle)] py-1 last:border-b-0">
        <span className="min-w-0 truncate text-dense text-[var(--text-secondary)]">{props.label}</span>
        <span className="flex shrink-0 items-baseline gap-1.5">
          <span className="font-mono-code text-dense tabular-nums text-[var(--text-primary)]">
            {props.value}
          </span>
          {evidenceUri ? <UriChip uri={evidenceUri} variant="inline" /> : null}
          {noteText ? <span className="text-meta text-[var(--text-tertiary)]">{noteText}</span> : null}
        </span>
      </div>
    );
  },
});

const CALLOUT_TONE = {
  info: { border: 'var(--info-border)', bg: 'var(--info-tint)', ink: 'var(--info-ink)', icon: Info },
  warn: {
    border: 'var(--warn-border)',
    bg: 'var(--warn-tint)',
    ink: 'var(--warn-ink)',
    icon: AlertTriangle,
  },
  danger: {
    border: 'var(--danger-border)',
    bg: 'var(--danger-tint)',
    ink: 'var(--danger-ink)',
    icon: ShieldAlert,
  },
} as const;

const Callout = defineComponent({
  name: 'Callout',
  description: '提示或风险说明',
  props: z.object({
    // 兼容模型常用的 warning / critical 写法，避免整块因一个枚举值校验失败。
    tone: z.enum(['info', 'warn', 'warning', 'danger', 'critical']),
    title: z.string(),
    body: z.string(),
  }),
  component: ({ props }) => {
    const normalized = props.tone === 'warning' ? 'warn' : props.tone === 'critical' ? 'danger' : props.tone;
    const tone = CALLOUT_TONE[normalized as keyof typeof CALLOUT_TONE] ?? CALLOUT_TONE.info;
    const Icon = tone.icon;
    return (
      <div
        className="rounded-md border px-2.5 py-2"
        style={{ borderColor: tone.border, background: tone.bg }}
      >
        <div className="flex items-center gap-1.5 text-dense font-medium" style={{ color: tone.ink }}>
          <Icon className="size-3.5 shrink-0" strokeWidth={1.8} />
          {props.title}
        </div>
        <p className="mt-0.5 text-dense leading-relaxed text-[var(--text-secondary)]">{props.body}</p>
      </div>
    );
  },
});

const Bullets = defineComponent({
  name: 'Bullets',
  description: '要点列表',
  props: z.object({ items: z.array(z.string()) }),
  component: ({ props }) => (
    <ul className="space-y-1">
      {props.items.map((item, i) => (
        <li key={i} className="flex gap-2 text-dense leading-relaxed text-[var(--text-secondary)]">
          <span aria-hidden className="mt-[7px] size-1 shrink-0 rounded-full bg-[var(--text-tertiary)]" />
          <span className="min-w-0">{item}</span>
        </li>
      ))}
    </ul>
  ),
});

const SOURCE_KIND: Record<string, string> = {
  memory: '记忆',
  kb: '知识',
  judgement: '研判',
};

const SourceItem = z.union([
  z.string(),
  z.object({
    title: z.string(),
    kind: z.enum(['memory', 'kb', 'judgement']).optional(),
    detail: z.string().optional(),
    uri: z.string().optional(),
  }),
]);

const Sources = defineComponent({
  name: 'Sources',
  description: '证据或资料来源；字符串既可以是标题，也可以是资源句柄',
  props: z.object({ items: z.array(SourceItem) }),
  component: ({ props }) => (
    <div className="space-y-1.5">
      {props.items.map((item, i) => {
        if (typeof item === 'string') {
          if (item.includes('://')) {
            return <UriChip key={i} uri={item} variant="inline" />;
          }
          return (
            <div key={i} className="flex items-start gap-2">
              <Badge tone="neutral">来源</Badge>
              <span className="min-w-0 text-dense text-[var(--text-primary)]">{item}</span>
            </div>
          );
        }
        const uri = item.uri ?? (item.title.includes('://') ? item.title : undefined);
        if (uri) {
          return (
            <UriChip
              key={i}
              uri={uri}
              title={item.title.includes('://') ? undefined : item.title}
              detail={item.detail}
              kind={item.kind === 'judgement' ? 'card' : item.kind}
              variant="inline"
            />
          );
        }
        return (
          <div key={i} className="flex items-start gap-2">
            <Badge tone={item.kind === 'memory' ? 'accent' : item.kind === 'kb' ? 'info' : 'neutral'}>
              {SOURCE_KIND[item.kind ?? 'judgement'] ?? '来源'}
            </Badge>
            <div className="min-w-0">
              <div className="truncate text-dense text-[var(--text-primary)]">{item.title}</div>
              {item.detail ? (
                <div className="text-meta leading-relaxed text-[var(--text-tertiary)]">{item.detail}</div>
              ) : null}
            </div>
          </div>
        );
      })}
    </div>
  ),
});

const Steps = defineComponent({
  name: 'Steps',
  description: '按顺序执行的步骤',
  props: z.object({
    items: z.array(z.object({ label: z.string(), detail: z.string().optional() })),
  }),
  component: ({ props }) => (
    <ol className="space-y-2">
      {props.items.map((item, i) => (
        <li key={i} className="flex gap-2">
          <span className="mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-full border border-[var(--border-default)] font-mono-code text-meta leading-none text-[var(--text-tertiary)]">
            {i + 1}
          </span>
          <div className="min-w-0">
            <div className="text-dense text-[var(--text-primary)]">{item.label}</div>
            {item.detail ? (
              <div className="text-meta leading-relaxed text-[var(--text-tertiary)]">{item.detail}</div>
            ) : null}
          </div>
        </li>
      ))}
    </ol>
  ),
});

const ACTIONS = ['sweep', 'intraday', 'reindex', 'open_situation', 'open_library', 'open_doctor'] as const;

const Actions = defineComponent({
  name: 'Actions',
  description: '可执行的下一步动作',
  props: z.object({
    items: z.array(
      z.object({
        label: z.string(),
        action: z.enum(ACTIONS),
        note: z.string().optional(),
      }),
    ),
  }),
  component: ({ props }) => {
    const runtime = useContext(OpenUiRuntimeContext);
    const streaming = useIsStreaming();
    return (
      <div className="flex flex-wrap gap-1.5">
        {props.items.map((item, i) => {
          const busy = runtime.busyAction === item.action;
          return (
            <Button
              key={i}
              variant="secondary"
              size="sm"
              disabled={runtime.busyAction !== null || streaming}
              onClick={() => runtime.runAction(item.action)}
              title={item.note}
            >
              {busy ? <Spinner className="size-3" /> : null}
              {item.label}
            </Button>
          );
        })}
      </div>
    );
  },
});

export const openUiLibrary = createLibrary({
  components: [Answer, Section, Metric, Callout, Bullets, Sources, Steps, Actions],
  root: 'Answer',
});

export const OpenUiBlock: React.FC<{
  code: string;
  streaming: boolean;
  onAction: (action: OpenUiAction) => void;
  busyAction: string | null;
  onValidate?: (invalid: boolean) => void;
}> = ({ code, streaming, onAction, busyAction, onValidate }) => {
  const props: RendererProps = {
    response: code,
    library: openUiLibrary,
    isStreaming: streaming,
    onError: (errors) => onValidate?.(errors.length > 0),
  };
  return (
    <OpenUiRuntimeProvider value={{ busyAction, runAction: onAction }}>
      <Renderer {...props} />
    </OpenUiRuntimeProvider>
  );
};
