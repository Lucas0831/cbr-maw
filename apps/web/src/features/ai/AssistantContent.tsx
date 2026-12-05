import { Button } from '@cbr-maw/design-system';
import { ChevronDown } from 'lucide-react';
import type React from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Streamdown } from 'streamdown';
import { type OpenUiAction, OpenUiBlock } from './openui';
import { humanizeUrisInText } from './UriChip';

/**
 * 助手消息的统一渲染：正文走 Streamdown，结构化块走 OpenUI。
 *
 * 模型可以把 openui-lang 放在 ```openui-lang 围栏里；围栏外的文字仍然按
 * Markdown 渲染。流式阶段允许不完整的代码块，结束后解析失败则退回代码块，
 * 不让用户看到空白。
 */

interface Segment {
  kind: 'prose' | 'openui';
  text: string;
  streaming: boolean;
}

const FENCE = /```(?:openui-lang|openui|a2ui)[^\n]*\n?([\s\S]*?)(?:```|$)/gi;

function splitSegments(text: string, streaming: boolean): Segment[] {
  const segments: Segment[] = [];
  let lastIndex = 0;
  // 每次调用都新建正则：共享带 g 标志的实例会把 lastIndex 泄漏到并发渲染。
  const fence = new RegExp(FENCE.source, FENCE.flags);
  for (;;) {
    const match = fence.exec(text);
    if (!match) break;
    const prose = text.slice(lastIndex, match.index);
    if (prose.trim()) segments.push({ kind: 'prose', text: prose, streaming: false });
    const closed = match[0].trimEnd().endsWith('```');
    const code = match[1] ?? '';
    if (code.trim()) segments.push({ kind: 'openui', text: code, streaming: streaming && !closed });
    lastIndex = match.index + match[0].length;
  }
  const tail = text.slice(lastIndex);
  if (tail.trim()) segments.push({ kind: 'prose', text: tail, streaming: false });
  return segments;
}

/** openui-lang 以 `root = Answer(...)` 为入口；模型偶尔省略 root，这里补齐。 */
function normalizeOpenUi(code: string): string {
  const trimmed = code.trim();
  if (!trimmed) return trimmed;
  if (/^root\s*=/m.test(trimmed)) return trimmed;
  if (/^Answer\s*\(/i.test(trimmed)) return `root = ${trimmed}`;
  // 模型只给了若干变量定义：把顶层变量收进 Answer，避免整段无法渲染。
  const names = [...trimmed.matchAll(/^([A-Za-z_]\w*)\s*=/gm)]
    .map((match) => match[1])
    .filter((name): name is string => Boolean(name) && name !== 'root');
  if (names.length > 0) return `${trimmed}\nroot = Answer([${names.join(', ')}])`;
  return `root = Answer([${trimmed}])`;
}

const OpenUiPart: React.FC<{
  code: string;
  streaming: boolean;
  onAction: (action: OpenUiAction) => void;
  busyAction: string | null;
}> = ({ code, streaming, onAction, busyAction }) => {
  const [invalid, setInvalid] = useState(false);

  // biome-ignore lint/correctness/useExhaustiveDependencies: 需要随代码片段或流式状态变化重置校验结果。
  useEffect(() => {
    // 代码变化或流结束时重新解析，避免一次瞬时错误把最终结果锁在回退态。
    setInvalid(false);
  }, [code, streaming]);

  if (invalid) {
    if (streaming) {
      return (
        <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2.5 py-2 text-meta text-[var(--text-tertiary)]">
          正在生成结构化内容…
        </div>
      );
    }
    return (
      <pre className="overflow-x-auto rounded-md border border-[var(--border-subtle)] bg-[var(--surface-inset)] p-2.5 font-mono-code text-meta leading-relaxed text-[var(--text-secondary)]">
        {code}
      </pre>
    );
  }

  return (
    <OpenUiBlock
      code={normalizeOpenUi(code)}
      streaming={streaming}
      onAction={onAction}
      busyAction={busyAction}
      // 流式阶段的半截语法很常见，不把它当成最终失败，免得整块闪烁。
      onValidate={(bad) => {
        if (!streaming) setInvalid(bad);
      }}
    />
  );
};

/** 超长正文默认折叠，避免一轮长回答把对话滚成论文；流式期间保持展开。 */
const LongProse: React.FC<{ text: string; streaming: boolean }> = ({ text, streaming }) => {
  const [open, setOpen] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);
  const collapsible = !streaming && text.length > 1_200;
  const expanded = !collapsible || open;

  // 流式时让最新一块内容每次更新做一次克制的淡入，看起来是“渐现”而不是硬弹出来。
  // 只动画最后一块，避免整篇正文跟着闪；尊重减少动态偏好。
  // biome-ignore lint/correctness/useExhaustiveDependencies: 每次正文增量都希望触发一次淡入。
  useEffect(() => {
    if (!streaming) return;
    const host = bodyRef.current;
    if (!host) return;
    const container = host.querySelector('.ai-prose') as HTMLElement | null;
    if (!container) return;
    const last = container.lastElementChild;
    if (!(last instanceof HTMLElement)) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    for (const animation of last.getAnimations()) animation.cancel();
    last.animate([{ opacity: 0.5 }, { opacity: 1 }], {
      duration: 220,
      easing: 'ease-out',
    });
  }, [text, streaming]);

  return (
    <div>
      <div ref={bodyRef} className={expanded ? '' : 'relative max-h-72 overflow-hidden'}>
        <Streamdown mode={streaming ? 'streaming' : 'static'} className="ai-prose">
          {humanizeUrisInText(text)}
        </Streamdown>
      </div>
      {collapsible ? (
        <Button
          variant="ghost"
          size="sm"
          className="mt-1 h-6 gap-1 px-1.5 text-meta text-[var(--text-tertiary)]"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
        >
          <ChevronDown
            className={`size-3 transition-transform duration-[var(--dur-fast)] ${open ? 'rotate-180' : ''}`}
            strokeWidth={1.8}
          />
          {open ? '收起' : '展开全文'}
        </Button>
      ) : null}
    </div>
  );
};

export const AssistantContent: React.FC<{
  text: string;
  streaming: boolean;
  onAction: (action: OpenUiAction) => void;
  busyAction: string | null;
}> = ({ text, streaming, onAction, busyAction }) => {
  const segments = useMemo(() => splitSegments(text, streaming), [text, streaming]);

  if (!text.trim()) {
    // 空正文不给占位文案：宁可什么都不渲染，也不要往对话里塞噪声。
    return streaming ? (
      <div className="flex items-center gap-1 py-1" role="status" aria-label="正在生成">
        <span className="size-1 animate-pulse rounded-full bg-[var(--text-tertiary)]" />
        <span className="size-1 animate-pulse rounded-full bg-[var(--text-tertiary)] [animation-delay:120ms]" />
        <span className="size-1 animate-pulse rounded-full bg-[var(--text-tertiary)] [animation-delay:240ms]" />
      </div>
    ) : null;
  }

  return (
    <div className="space-y-2.5">
      {segments.map((segment, index) =>
        segment.kind === 'prose' ? (
          <LongProse
            key={index}
            text={segment.text}
            streaming={segment.streaming || (streaming && index === segments.length - 1)}
          />
        ) : (
          <OpenUiPart
            key={index}
            code={segment.text}
            streaming={segment.streaming}
            onAction={onAction}
            busyAction={busyAction}
          />
        ),
      )}
    </div>
  );
};
