import { A2uiSurfaceRenderer, useA2uiStore } from '@cbr-maw/a2ui-react';
import type { AgentMessage } from '@cbr-maw/contracts';
import { Badge, IconButton, StatusDot, Textarea, Tooltip } from '@cbr-maw/design-system';
import { useNavigate } from '@tanstack/react-router';
import { Maximize2, PanelRightClose, Send, Sparkles, Square } from 'lucide-react';
import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import { fetchAgentSession, streamAgentChat, submitA2uiAction } from '../../lib/api';
import { readActiveAgentSession, writeActiveAgentSession } from '../../lib/agentSession';
import { useCaseStore } from '../../store/case';
import { useUiStore } from '../../store/ui';

/**
 * 右侧 AI 侧舱。
 *
 * 与全屏工作台共用同一个会话（`cbr_active_agent_session`）与同一套
 * `/api/agent/chat` 流：侧舱适合伴读，点「展开」后整段对话原样进入工作台。
 */

const SUGGESTIONS = ['解释当前研判的主要分歧', '这个时点最该盯哪个维度？', '把结论压缩成三条行动'];

export const AiDock: React.FC = () => {
  const open = useUiStore((s) => s.aiDockOpen);
  const setOpen = useUiStore((s) => s.setAiDockOpen);
  const currentCard = useCaseStore((s) => s.currentCard);
  const asOf = useCaseStore((s) => s.asOf);
  const navigate = useNavigate();

  const [sessionId, setSessionId] = useState<string | null>(() => readActiveAgentSession());
  const [turns, setTurns] = useState<AgentMessage[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const loadedRef = useRef<string | null>(null);
  const applyA2ui = useA2uiStore((s) => s.applyMessage);

  // 打开侧舱时恢复同一段会话；已加载过的会话不重复拉取。
  useEffect(() => {
    const id = readActiveAgentSession();
    setSessionId(id);
    if (!open || !id || loadedRef.current === id) return;
    loadedRef.current = id;
    void fetchAgentSession(id)
      .then((detail) => setTurns(detail.messages))
      .catch(() => undefined);
  }, [open]);

  const appendDelta = (messageId: string, delta: string) =>
    setTurns((prev) => prev.map((m) => (m.id === messageId ? { ...m, content: m.content + delta } : m)));

  const send = async (text?: string) => {
    const question = (text ?? input).trim();
    if (!question || busy) return;
    if (!text) setInput('');

    const history = turns
      .filter((m) => m.content.trim())
      .map((m) => ({ role: m.role, content: m.content }));
    const userMessage: AgentMessage = {
      id: `u_${Date.now()}`,
      session_id: sessionId ?? 'pending',
      role: 'user',
      content: question,
      created_at: new Date().toISOString(),
      citations: [],
      tools: [],
      surface_ids: [],
    };
    const placeholder: AgentMessage = {
      id: `a_${Date.now()}`,
      session_id: sessionId ?? 'pending',
      role: 'assistant',
      content: '',
      created_at: new Date().toISOString(),
      citations: [],
      tools: [],
      surface_ids: [],
    };
    setTurns((prev) => [...prev, userMessage, placeholder]);

    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(true);
    try {
      await streamAgentChat({
        sessionId: sessionId ?? undefined,
        question,
        contextCard: currentCard,
        asOf,
        history,
        signal: controller.signal,
        onSession: (session) => {
          setSessionId(session.id);
          writeActiveAgentSession(session.id);
        },
        onTool: () => undefined,
        onDelta: (delta) => appendDelta(placeholder.id, delta),
        onA2ui: (msg) => applyA2ui(msg),
        onDone: ({ message, session }) => {
          setTurns((prev) => prev.map((m) => (m.id === placeholder.id ? message : m)));
          setSessionId(session.id);
          writeActiveAgentSession(session.id);
        },
        onError: (msg) => appendDelta(placeholder.id, `\n[错误] ${msg}`),
      });
    } catch (err) {
      if (controller.signal.aborted) appendDelta(placeholder.id, '\n[已停止生成]');
      else appendDelta(placeholder.id, `\n[错误] ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      abortRef.current = null;
      setBusy(false);
    }
  };

  const stop = () => abortRef.current?.abort();

  const expand = () => {
    setOpen(false);
    void navigate({ to: '/$space', params: { space: 'ai' }, search: {} });
  };

  return (
    <aside
      aria-label="AI 工作台"
      className={`relative flex shrink-0 flex-col overflow-hidden border-l border-[var(--border-subtle)] bg-[var(--surface-base)] transition-[width] duration-[var(--dur-base)] ease-[var(--ease-out)] ${
        open ? 'w-[372px]' : 'w-0 border-l-0'
      }`}
    >
      <div className="flex h-full w-[372px] flex-col">
        <header className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-3 py-2">
          <div className="flex min-w-0 items-center gap-2">
            <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-md bg-[var(--accent-primary)] text-[var(--accent-ink)]">
              <Sparkles className="size-3.5" strokeWidth={1.8} />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-dense font-medium text-[var(--text-primary)]">
                AI 工作台
                <StatusDot tone={busy ? 'info' : 'ok'} label={busy ? '生成中' : '就绪'} />
              </div>
              <div className="truncate text-meta text-[var(--text-tertiary)]">
                {currentCard?.run_id
                  ? `伴读 run_${currentCard.run_id.slice(-8)}`
                  : `实时上下文 · ${new Date(asOf).toLocaleDateString('zh-CN')}`}
              </div>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-0.5">
            <Tooltip content="展开为全屏工作台" side="left">
              <IconButton label="展开为全屏工作台" onClick={expand}>
                <Maximize2 className="size-3.5" strokeWidth={1.7} />
              </IconButton>
            </Tooltip>
            <Tooltip content="收起侧舱" side="left">
              <IconButton label="收起侧舱" onClick={() => setOpen(false)}>
                <PanelRightClose className="size-4" strokeWidth={1.6} />
              </IconButton>
            </Tooltip>
          </div>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
          {turns.length === 0 ? (
            <div className="space-y-3">
              <p className="text-dense leading-relaxed text-pretty text-[var(--text-tertiary)]">
                直接问结论、证据或下一步动作。回答会带上当前研判的上下文。
              </p>
              <div className="flex flex-wrap gap-1.5">
                {SUGGESTIONS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => void send(s)}
                    className="rounded-full border border-[var(--border-default)] bg-[var(--surface-inset)] px-2.5 py-1 text-meta text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-2.5">
              {turns.map((t) =>
                t.role === 'user' ? (
                  <div
                    key={t.id}
                    className="ml-6 rounded-lg border border-[var(--border-default)] bg-[var(--surface-elevated)] px-2.5 py-2 text-dense leading-relaxed text-[var(--text-primary)]"
                  >
                    {t.content}
                  </div>
                ) : (
                  <div
                    key={t.id}
                    className="mr-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2.5 py-2"
                  >
                    <div className="whitespace-pre-wrap text-pretty text-dense leading-relaxed text-[var(--text-secondary)]">
                      {t.content || (busy ? '…' : '')}
                    </div>
                    {t.surface_ids?.map((id) => (
                      <A2uiSurfaceRenderer
                        key={id}
                        surfaceId={id}
                        onAction={async (actionId, key) => {
                          const res = await submitA2uiAction(actionId, key);
                          setTurns((prev) => [
                            ...prev,
                            {
                              id: `a_act_${Date.now()}`,
                              session_id: t.session_id,
                              role: 'assistant',
                              content: res?.deduplicated
                                ? `动作 ${actionId} 此前已执行（幂等键命中）。`
                                : `动作 ${actionId} 已执行。`,
                              created_at: new Date().toISOString(),
                              citations: [],
                              tools: [],
                              surface_ids: [],
                            },
                          ]);
                        }}
                      />
                    ))}
                    {t.citations.length ? (
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {t.citations.slice(0, 3).map((c) => (
                          <Badge key={c.id} tone={c.kind === 'memory' ? 'accent' : c.kind === 'kb' ? 'info' : 'neutral'}>
                            {c.title.slice(0, 14)}
                          </Badge>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ),
              )}
            </div>
          )}
        </div>

        <div className="shrink-0 border-t border-[var(--border-subtle)] p-2">
          <div className="flex items-end gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--surface-inset)] p-1.5 transition-colors focus-within:border-[var(--border-strong)] focus-within:ring-1 focus-within:ring-[var(--focus-ring)]">
            <Textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void send();
                }
              }}
              rows={2}
              aria-label="向 AI 提问"
              placeholder="追问结论、证据或行动…"
              className="min-h-9 border-0 bg-transparent p-1 text-dense focus-visible:outline-none"
            />
            {busy ? (
              <IconButton label="停止生成" tone="danger" onClick={stop}>
                <Square className="size-3" strokeWidth={2} />
              </IconButton>
            ) : (
              <IconButton
                label="发送"
                onClick={() => void send()}
                disabled={!input.trim()}
                className="bg-[var(--accent-primary)] text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] hover:text-[var(--accent-ink)] disabled:opacity-40"
              >
                <Send className="size-3.5" strokeWidth={1.8} />
              </IconButton>
            )}
          </div>
          <div className="mt-1.5 flex items-center justify-between px-0.5">
            <span className="text-meta text-[var(--text-tertiary)]">Enter 发送 · Shift+Enter 换行</span>
            <button
              type="button"
              onClick={expand}
              className="text-meta text-[var(--text-tertiary)] transition-colors hover:text-[var(--text-primary)]"
            >
              全屏查看
            </button>
          </div>
        </div>
      </div>
    </aside>
  );
};
