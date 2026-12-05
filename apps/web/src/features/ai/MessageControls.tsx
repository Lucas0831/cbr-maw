import type { AgentMessage } from '@cbr-maw/contracts';
import { IconButton, Tooltip } from '@cbr-maw/design-system';
import { Check, ChevronLeft, ChevronRight, Copy, PencilLine, Quote, RotateCcw } from 'lucide-react';
import type React from 'react';
import { useEffect, useState } from 'react';

/** 版本切换：同一父节点下的多个回答/追问就地用 `‹ 2/3 ›` 切换。 */
export const VersionSwitcher: React.FC<{
  messageId: string;
  versions: Record<string, string[]>;
  onSwitch: (messageId: string) => void;
  className?: string;
}> = ({ messageId, versions, onSwitch, className }) => {
  const siblings = versions[messageId] ?? [];
  const index = siblings.indexOf(messageId);
  if (siblings.length < 2 || index < 0) return null;
  return (
    <div className={`flex items-center gap-0.5 ${className ?? ''}`}>
      <IconButton
        label="上一版"
        className="size-5"
        disabled={index <= 0}
        onClick={() => onSwitch(siblings[index - 1] as string)}
      >
        <ChevronLeft className="size-3" strokeWidth={2} />
      </IconButton>
      <span className="min-w-8 text-center font-mono-code text-meta tabular-nums text-[var(--text-tertiary)]">
        {index + 1}/{siblings.length}
      </span>
      <IconButton
        label="下一版"
        className="size-5"
        disabled={index >= siblings.length - 1}
        onClick={() => onSwitch(siblings[index + 1] as string)}
      >
        <ChevronRight className="size-3" strokeWidth={2} />
      </IconButton>
    </div>
  );
};

/** 消息级动作：复制、引用、编辑（用户）/ 重新生成（助手）。 */
export const MessageActions: React.FC<{
  message: AgentMessage;
  onQuote: (text: string) => void;
  onEdit?: (message: AgentMessage) => void;
  onRegenerate?: (message: AgentMessage) => void;
  className?: string;
}> = ({ message, onQuote, onEdit, onRegenerate, className }) => {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1_500);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const copy = () => {
    void navigator.clipboard?.writeText(message.content);
    setCopied(true);
  };

  return (
    <div className={`flex items-center gap-0.5 ${className ?? ''}`}>
      <Tooltip content={copied ? '已复制' : '复制'} side="bottom">
        <IconButton label={copied ? '已复制' : '复制'} className="size-6" onClick={copy}>
          {copied ? (
            <Check className="size-3 text-[var(--ok-ink)]" strokeWidth={1.9} />
          ) : (
            <Copy className="size-3" strokeWidth={1.8} />
          )}
        </IconButton>
      </Tooltip>
      {message.role === 'assistant' ? (
        <Tooltip content="引用到输入框" side="bottom">
          <IconButton label="引用到输入框" className="size-6" onClick={() => onQuote(message.content)}>
            <Quote className="size-3" strokeWidth={1.8} />
          </IconButton>
        </Tooltip>
      ) : null}
      {message.role === 'user' && onEdit ? (
        <Tooltip content="编辑并从这里重新提问" side="bottom">
          <IconButton label="编辑这条消息" className="size-6" onClick={() => onEdit(message)}>
            <PencilLine className="size-3" strokeWidth={1.8} />
          </IconButton>
        </Tooltip>
      ) : null}
      {message.role === 'assistant' && onRegenerate ? (
        <Tooltip content="重新生成" side="bottom">
          <IconButton label="重新生成" className="size-6" onClick={() => onRegenerate(message)}>
            <RotateCcw className="size-3" strokeWidth={1.8} />
          </IconButton>
        </Tooltip>
      ) : null}
    </div>
  );
};
