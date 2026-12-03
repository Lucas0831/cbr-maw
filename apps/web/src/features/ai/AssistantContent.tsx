import type React from 'react';
import { useEffect, useMemo, useState } from 'react';
import { Streamdown } from 'streamdown';
import { type OpenUiAction, OpenUiBlock } from './openui';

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

const FENCE = /```openui-lang[^\n]*\n?([\s\S]*?)(?:```|$)/gi;

function splitSegments(text: string, streaming: boolean): Segment[] {
  const segments: Segment[] = [];
  let lastIndex = 0;
  FENCE.lastIndex = 0;
  for (;;) {
    const match = FENCE.exec(text);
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

const OpenUiPart: React.FC<{
  code: string;
  streaming: boolean;
  onAction: (action: OpenUiAction) => void;
  busyAction: string | null;
}> = ({ code, streaming, onAction, busyAction }) => {
  const [invalid, setInvalid] = useState(false);

  useEffect(() => {
    // 代码变化或流结束时重新解析，避免一次瞬时错误把最终结果锁在回退态。
    setInvalid(false);
  }, [code, streaming]);

  if (invalid && !streaming) {
    return (
      <pre className="overflow-x-auto rounded-md border border-[var(--border-subtle)] bg-[var(--surface-inset)] p-2.5 font-mono-code text-meta leading-relaxed text-[var(--text-secondary)]">
        {code}
      </pre>
    );
  }

  return (
    <OpenUiBlock
      code={code}
      streaming={streaming}
      onAction={onAction}
      busyAction={busyAction}
      onValidate={setInvalid}
    />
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
          <Streamdown key={index} mode={segment.streaming ? 'streaming' : 'static'} className="ai-prose">
            {segment.text}
          </Streamdown>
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
