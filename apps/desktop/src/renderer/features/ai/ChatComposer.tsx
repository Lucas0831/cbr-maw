import { IconButton, Tooltip } from '@cbr-maw/design-system';
import { Loader2, Send, Square } from 'lucide-react';
import type React from 'react';
import TextareaAutosize from 'react-textarea-autosize';
import { useChatSlice, useChatStore } from '../../store/chat';

/**
 * 输入区：草稿按会话保存在运行时切片里，切会话不丢；
 * 高度自适应交给 react-textarea-autosize，不再手写 scrollHeight 计算。
 * 生成中把真实状态（思考中 / 正在调用工具 / 生成回答）显示在输入框上方。
 */
export const ChatComposer: React.FC<{
  sessionId: string | null;
  running: boolean;
  onSend: (text: string) => void;
  onStop: () => void;
  placeholder?: string;
  above?: React.ReactNode;
  className?: string;
}> = ({ sessionId, running, onSend, onStop, placeholder, above, className }) => {
  const slice = useChatSlice(sessionId);
  const setDraft = useChatStore((s) => s.setDraft);
  const draft = slice?.draft ?? '';

  const submit = () => {
    const text = draft.trim();
    if (!text || running || !sessionId) return;
    setDraft(sessionId, '');
    onSend(text);
  };

  return (
    <div className={className}>
      {above}
      {running && slice?.statusText ? (
        <div
          role="status"
          aria-live="polite"
          className="mb-1.5 flex items-center gap-1.5 px-0.5 text-meta text-[var(--text-tertiary)]"
        >
          <Loader2 className="size-3 shrink-0 animate-spin" strokeWidth={1.9} />
          <span className="truncate">{slice.statusText}</span>
        </div>
      ) : null}
      <div className="flex items-end gap-1.5 rounded-xl border border-[var(--border-default)] bg-[var(--surface-inset)]/80 p-1.5 transition-colors focus-within:border-[var(--border-strong)] focus-within:ring-1 focus-within:ring-[var(--focus-ring)]">
        <TextareaAutosize
          value={draft}
          minRows={1}
          maxRows={6}
          aria-label="向工作台提问"
          placeholder={placeholder ?? '问当前页面…'}
          onChange={(event) => {
            if (sessionId) setDraft(sessionId, event.target.value);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault();
              submit();
            }
          }}
          className="min-h-9 flex-1 resize-none bg-transparent p-1 text-dense leading-relaxed text-[var(--text-primary)] outline-none placeholder:text-[var(--text-tertiary)]"
        />
        {running ? (
          <Tooltip content="停止生成" side="top">
            <IconButton label="停止生成" tone="danger" onClick={onStop}>
              <Square className="size-3" strokeWidth={2} />
            </IconButton>
          </Tooltip>
        ) : (
          <IconButton
            label="发送"
            onClick={submit}
            disabled={!draft.trim() || !sessionId}
            className="bg-[var(--accent-primary)] text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] hover:text-[var(--accent-ink)] disabled:opacity-40"
          >
            <Send className="size-3.5" strokeWidth={1.8} />
          </IconButton>
        )}
      </div>
    </div>
  );
};
