import { A2uiSurfaceRenderer, useA2uiStore } from '@cbr-maw/a2ui-react';
import type { AgentMessage, AgentSession, AgentToolTrace } from '@cbr-maw/contracts';
import {
  Badge,
  Button,
  IconButton,
  Spinner,
  StatusDot,
  Textarea,
  Tooltip,
} from '@cbr-maw/design-system';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { gsap } from 'gsap';
import {
  AtSign,
  Brain,
  ChevronRight,
  Database,
  FileText,
  MessageSquarePlus,
  Pin,
  PinOff,
  Search,
  Send,
  Sparkles,
  Square,
  Trash2,
  Wrench,
} from 'lucide-react';
import type React from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  createAgentSession,
  deleteAgentSession,
  fetchAgentMemory,
  fetchAgentSession,
  fetchAgentSessions,
  runAgentDream,
  streamAgentChat,
  updateAgentSession,
  type AgentDreamResponse,
} from '../../lib/api';
import { readActiveAgentSession, writeActiveAgentSession } from '../../lib/agentSession';
import { useCaseStore } from '../../store/case';
import { Markdown } from './Markdown';

/**
 * AI 工作台（全屏）。
 *
 * 三栏：会话列表 / 线程 / 可观测性。所有数字都来自真实后端：
 * 记忆召回走 kernel 的 `memory.search`（强 PIT），知识片段走 `kb.search`，
 * 工具轨迹与 token 用量由 `/api/agent/chat` 的 SSE 事件驱动。
 */

const SUGGESTIONS = [
  '解释当前研判的主要分歧，并指出最需要补的证据',
  '把今天的结论压缩成三条可执行动作',
  '当前覆盖度下，哪些维度还不足以支撑告警？',
  '回顾历史相似压力时段，当时预警是否有效',
];

const COMMANDS = [
  { id: 'new', label: '新建会话', hint: '/new', description: '开启一段新的研究对话' },
  { id: 'dream', label: '深层反思', hint: '/dream', description: '回看历史预警与事后走势' },
  { id: 'recall', label: '记忆检索', hint: '/recall', description: '先在记忆库中查一段材料' },
  { id: 'memory', label: '打开资料库', hint: '/memory', description: '跳转到资料库的记忆 Tab' },
] as const;

const MENTIONS = [
  { id: 'card', token: '@研判', label: '当前研判', description: '把当前决策卡作为上下文' },
  { id: 'memory', token: '@记忆', label: '记忆库', description: '召回时点前历史案例' },
  { id: 'kb', token: '@知识库', label: '知识库', description: '检索已索引文档片段' },
] as const;

function newLocalId(prefix: string) {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function stripMentions(text: string) {
  return text.replace(/@(研判|记忆|知识库)/g, '').replace(/\s+/g, ' ').trim();
}

function timeLabel(iso: string) {
  try {
    const d = new Date(iso);
    const today = new Date();
    return d.toDateString() === today.toDateString()
      ? d.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
      : d.toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' });
  } catch {
    return '';
  }
}

const ToolRow: React.FC<{ trace: AgentToolTrace }> = ({ trace }) => (
  <div className="flex items-start gap-2 border-t border-[var(--border-subtle)] py-1.5 first:border-t-0">
    <StatusDot
      tone={trace.status === 'ok' ? 'ok' : trace.status === 'error' ? 'danger' : 'neutral'}
      className="mt-1"
    />
    <div className="min-w-0 flex-1">
      <div className="flex items-baseline justify-between gap-2">
        <span className="truncate text-meta font-medium text-[var(--text-primary)]">{trace.label}</span>
        <span className="shrink-0 font-mono-code text-meta text-[var(--text-tertiary)]">
          {trace.latency_ms}ms
        </span>
      </div>
      <div className="truncate text-meta text-[var(--text-tertiary)]" title={trace.summary}>
        {trace.summary}
      </div>
    </div>
  </div>
);

export const AgentStage: React.FC = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const currentCard = useCaseStore((s) => s.currentCard);
  const asOf = useCaseStore((s) => s.asOf);
  const applyA2ui = useA2uiStore((s) => s.applyMessage);

  const [sessionId, setSessionId] = useState<string | null>(() => readActiveAgentSession());
  const [messages, setMessages] = useState<AgentMessage[]>([]);
  const [liveTools, setLiveTools] = useState<AgentToolTrace[]>([]);
  const [busy, setBusy] = useState(false);
  const [input, setInput] = useState('');
  const [search, setSearch] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [dream, setDream] = useState<AgentDreamResponse | null>(null);
  const [dreamBusy, setDreamBusy] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const threadRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);

  const sessionsQuery = useQuery({ queryKey: ['agent-sessions'], queryFn: fetchAgentSessions });
  const detailQuery = useQuery({
    queryKey: ['agent-session', sessionId],
    queryFn: () => fetchAgentSession(sessionId as string),
    enabled: Boolean(sessionId),
  });
  const memoryQuery = useQuery({
    queryKey: ['agent-memory', asOf],
    queryFn: () => fetchAgentMemory('跨境金融风险', asOf, 6),
    staleTime: 60_000,
  });

  const sessions = sessionsQuery.data ?? [];

  // 切换会话时载入历史；正在生成时不覆盖当前线程。
  // biome-ignore lint/correctness/useExhaustiveDependencies: busy 刻意不加入依赖，生成过程中不覆盖流式内容。
  useEffect(() => {
    if (detailQuery.data && !busy) {
      setMessages(detailQuery.data.messages);
      setLiveTools([]);
      setError(null);
    }
  }, [detailQuery.dataUpdatedAt]);

  // 没有会话 id 时，自动落到最近一段对话，避免空白工作台。
  useEffect(() => {
    if (!sessionId && sessions.length > 0) {
      setSessionId(sessions[0].id);
      writeActiveAgentSession(sessions[0].id);
    }
  }, [sessionId, sessions]);

  useEffect(() => {
    if (!stageRef.current) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const ctx = gsap.context(() => {
      gsap.fromTo(
        stageRef.current,
        { opacity: 0, scale: 0.992 },
        { opacity: 1, scale: 1, duration: 0.26, ease: 'power2.out', clearProps: 'transform' },
      );
    });
    return () => ctx.revert();
  }, []);

  useEffect(() => {
    const el = threadRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: busy ? 'auto' : 'smooth' });
  }, [messages, busy]);

  const activeSession = sessions.find((s) => s.id === sessionId) ?? detailQuery.data?.session ?? null;
  const lastAssistant = useMemo(
    () => [...messages].reverse().find((m) => m.role === 'assistant' && m.content.trim()),
    [messages],
  );
  const toolsShown = busy ? liveTools : (lastAssistant?.tools ?? []);
  const citationsShown = lastAssistant?.citations ?? [];
  const usage = lastAssistant?.usage ?? null;

  const filteredSessions = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return sessions;
    return sessions.filter(
      (s) => s.title.toLowerCase().includes(q) || (s.last_message ?? '').toLowerCase().includes(q),
    );
  }, [sessions, search]);

  const pinned = filteredSessions.filter((s) => s.pinned);
  const recent = filteredSessions.filter((s) => !s.pinned);

  const selectSession = (id: string) => {
    if (busy) abortRef.current?.abort();
    setSessionId(id);
    writeActiveAgentSession(id);
    setDream(null);
  };

  const startNewSession = async () => {
    const session = await createAgentSession();
    queryClient.invalidateQueries({ queryKey: ['agent-sessions'] });
    setSessionId(session.id);
    writeActiveAgentSession(session.id);
    setMessages([]);
    setLiveTools([]);
    setDream(null);
    setError(null);
  };

  const togglePin = async (session: AgentSession) => {
    await updateAgentSession(session.id, { pinned: !session.pinned });
    queryClient.invalidateQueries({ queryKey: ['agent-sessions'] });
  };

  const removeSession = async (session: AgentSession) => {
    await deleteAgentSession(session.id);
    queryClient.invalidateQueries({ queryKey: ['agent-sessions'] });
    if (session.id === sessionId) {
      const next = sessions.find((s) => s.id !== session.id) ?? null;
      setSessionId(next?.id ?? null);
      writeActiveAgentSession(next?.id ?? null);
      setMessages([]);
    }
  };

  const commitTitle = async (session: AgentSession) => {
    const title = editingTitle.trim();
    setEditingId(null);
    if (!title || title === session.title) return;
    await updateAgentSession(session.id, { title });
    queryClient.invalidateQueries({ queryKey: ['agent-sessions'] });
  };

  const runDream = async () => {
    setDreamBusy(true);
    try {
      const res = await runAgentDream({
        as_of: asOf,
        session_id: sessionId ?? undefined,
        lookback_days: 120,
        horizon: 20,
      });
      setDream(res);
    } finally {
      setDreamBusy(false);
    }
  };

  const send = async (raw?: string) => {
    const question = stripMentions(raw ?? input);
    if (!question || busy) return;
    if (!raw) setInput('');
    setError(null);
    setDream(null);

    const history = messages
      .filter((m) => m.content.trim())
      .map((m) => ({ role: m.role, content: m.content }));
    const userMessage: AgentMessage = {
      id: newLocalId('u'),
      session_id: sessionId ?? 'pending',
      role: 'user',
      content: question,
      created_at: new Date().toISOString(),
      citations: [],
      tools: [],
      surface_ids: [],
    };
    const placeholder: AgentMessage = {
      id: newLocalId('a'),
      session_id: sessionId ?? 'pending',
      role: 'assistant',
      content: '',
      created_at: new Date().toISOString(),
      citations: [],
      tools: [],
      surface_ids: [],
    };
    setMessages((prev) => [...prev, userMessage, placeholder]);
    setLiveTools([]);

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
          void queryClient.invalidateQueries({ queryKey: ['agent-sessions'] });
        },
        onTool: (trace) => setLiveTools((prev) => [...prev, trace]),
        onDelta: (delta) =>
          setMessages((prev) =>
            prev.map((m) => (m.id === placeholder.id ? { ...m, content: m.content + delta } : m)),
          ),
        onA2ui: (msg) => applyA2ui(msg),
        onDone: ({ message, session }) => {
          setMessages((prev) => prev.map((m) => (m.id === placeholder.id ? message : m)));
          setSessionId(session.id);
          writeActiveAgentSession(session.id);
          void queryClient.invalidateQueries({ queryKey: ['agent-sessions'] });
          void queryClient.invalidateQueries({ queryKey: ['agent-session', session.id] });
        },
        onError: (msg) => setError(msg),
      });
    } catch (err) {
      if (controller.signal.aborted) {
        setError('已停止生成。');
      } else {
        setError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      abortRef.current = null;
      setBusy(false);
    }
  };

  const stop = () => abortRef.current?.abort();

  const showSlash = input.startsWith('/') && !input.includes(' ');
  const mentionMatch = /(^|\s)@([^\s@]*)$/.exec(input);
  const showMention = Boolean(mentionMatch);
  const slashQuery = showSlash ? input.slice(1).toLowerCase() : '';
  const visibleCommands = COMMANDS.filter(
    (c) => c.id.includes(slashQuery) || c.label.includes(slashQuery),
  );
  const visibleMentions = MENTIONS.filter(
    (m) => !mentionMatch || m.label.includes(mentionMatch[2] ?? '') || m.token.includes(mentionMatch[2] ?? ''),
  );

  const applyCommand = async (id: (typeof COMMANDS)[number]['id']) => {
    setInput('');
    if (id === 'new') await startNewSession();
    else if (id === 'dream') await runDream();
    else if (id === 'recall') setInput('/recall ');
    else if (id === 'memory') void navigate({ to: '/$space', params: { space: 'library' }, search: {} });
  };

  const applyMention = (token: string) => {
    setInput((prev) => {
      const next = prev.replace(/(^|\s)@[^\s@]*$/, `$1${token} `);
      return next;
    });
  };

  const memoryHits = memoryQuery.data?.res?.hits ?? [];
  const memoryStats = memoryQuery.data?.stats ?? {};

  return (
    <div ref={stageRef} className="flex h-full min-h-0 w-full">
      {/* 会话列表 */}
      <aside className="flex w-[248px] shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--surface-base)]">
        <div className="shrink-0 space-y-2 p-3">
          <Button
            variant="primary"
            size="sm"
            className="w-full justify-center"
            onClick={() => void startNewSession()}
          >
            <MessageSquarePlus className="size-3.5" strokeWidth={1.8} />
            新建会话
          </Button>
          <div className="flex items-center gap-1.5 rounded-md border border-[var(--border-default)] bg-[var(--surface-inset)] px-2">
            <Search className="size-3.5 shrink-0 text-[var(--text-tertiary)]" strokeWidth={1.6} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜索会话"
              aria-label="搜索会话"
              className="h-7 w-full bg-transparent text-dense text-[var(--text-primary)] outline-none placeholder:text-[var(--text-tertiary)]"
            />
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
          {sessionsQuery.isLoading ? (
            <div className="flex justify-center py-6">
              <Spinner />
            </div>
          ) : filteredSessions.length === 0 ? (
            <p className="px-2 py-6 text-center text-meta leading-relaxed text-[var(--text-tertiary)]">
              还没有会话。提问后会自动保存到本地。
            </p>
          ) : (
            <>
              {pinned.length > 0 ? (
                <div className="mb-2">
                  <div className="px-2 pb-1 text-meta font-medium text-[var(--text-tertiary)]">置顶</div>
                  {pinned.map((s) => (
                    <SessionRow
                      key={s.id}
                      session={s}
                      active={s.id === sessionId}
                      editing={editingId === s.id}
                      editingTitle={editingTitle}
                      onEditingTitle={setEditingTitle}
                      onSelect={() => selectSession(s.id)}
                      onTogglePin={() => void togglePin(s)}
                      onDelete={() => void removeSession(s)}
                      onStartEdit={() => {
                        setEditingId(s.id);
                        setEditingTitle(s.title);
                      }}
                      onCommit={() => void commitTitle(s)}
                    />
                  ))}
                </div>
              ) : null}
              <div className="px-2 pb-1 text-meta font-medium text-[var(--text-tertiary)]">最近</div>
              {recent.map((s) => (
                <SessionRow
                  key={s.id}
                  session={s}
                  active={s.id === sessionId}
                  editing={editingId === s.id}
                  editingTitle={editingTitle}
                  onEditingTitle={setEditingTitle}
                  onSelect={() => selectSession(s.id)}
                  onTogglePin={() => void togglePin(s)}
                  onDelete={() => void removeSession(s)}
                  onStartEdit={() => {
                    setEditingId(s.id);
                    setEditingTitle(s.title);
                  }}
                  onCommit={() => void commitTitle(s)}
                />
              ))}
            </>
          )}
        </div>

        <div className="shrink-0 border-t border-[var(--border-subtle)] p-3">
          <div className="flex items-center justify-between text-meta text-[var(--text-tertiary)]">
            <span>本地持久化</span>
            <Badge tone="neutral">~/.cbr/agent</Badge>
          </div>
        </div>
      </aside>

      {/* 线程 */}
      <section className="flex min-w-0 flex-1 flex-col bg-[var(--surface-sunken)]">
        <header className="flex h-11 shrink-0 items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--surface-base)] px-4">
          <div className="flex min-w-0 items-center gap-2">
            <Sparkles className="size-4 shrink-0 text-[var(--accent-primary)]" strokeWidth={1.7} />
            <div className="min-w-0">
              <div className="truncate text-dense font-medium text-[var(--text-primary)]">
                {activeSession?.title ?? 'AI 工作台'}
              </div>
              <div className="truncate text-meta text-[var(--text-tertiary)]">
                {currentCard?.run_id
                  ? `上下文 run_${currentCard.run_id.slice(-8)} · ${currentCard.as_of.slice(0, 10)}`
                  : `实时上下文 · ${new Date(asOf).toLocaleDateString('zh-CN')}`}
              </div>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <StatusDot tone={busy ? 'info' : 'ok'} label={busy ? '生成中' : '就绪'} />
            <Button variant="secondary" size="sm" onClick={() => void runDream()} disabled={dreamBusy}>
              <Brain className="size-3.5" strokeWidth={1.7} />
              Dream
            </Button>
          </div>
        </header>

        <div ref={threadRef} className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
          {messages.length === 0 ? (
            <div className="mx-auto max-w-[640px] space-y-4">
              <div>
                <h2 className="text-title font-semibold text-[var(--text-primary)]">针对当前研判提问</h2>
                <p className="mt-1.5 text-dense leading-relaxed text-pretty text-[var(--text-tertiary)]">
                  发送前会查历史记忆和知识库；查到了什么、用了多久，右侧都能看到。
                </p>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                {SUGGESTIONS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => void send(s)}
                    className="rounded-lg border border-[var(--border-default)] bg-[var(--surface-base)] px-3 py-2.5 text-left text-dense leading-relaxed text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                  >
                    <ChevronRight className="mr-1 inline size-3.5 text-[var(--text-tertiary)]" strokeWidth={1.7} />
                    {s}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="mx-auto max-w-[760px] space-y-4">
              {messages.map((m) => (
                <MessageBubble key={m.id} message={m} busy={busy} />
              ))}
              {error ? (
                <div className="rounded-md border border-[var(--danger-border,rgba(239,68,68,0.35))] bg-[var(--surface-base)] px-3 py-2 text-dense text-[var(--text-secondary)]">
                  {error}
                </div>
              ) : null}
            </div>
          )}
        </div>

        <div className="shrink-0 border-t border-[var(--border-subtle)] bg-[var(--surface-base)] px-6 py-3">
          <div className="relative mx-auto max-w-[760px]">
            {showSlash && visibleCommands.length > 0 ? (
              <div className="absolute bottom-full left-0 z-20 mb-1.5 w-full overflow-hidden rounded-lg border border-[var(--border-default)] bg-[var(--surface-elevated)] shadow-lg">
                {visibleCommands.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      void applyCommand(c.id);
                    }}
                    className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left transition-colors hover:bg-[var(--surface-inset)]"
                  >
                    <span className="text-dense text-[var(--text-primary)]">{c.label}</span>
                    <span className="text-meta text-[var(--text-tertiary)]">{c.description}</span>
                  </button>
                ))}
              </div>
            ) : null}
            {showMention && visibleMentions.length > 0 ? (
              <div className="absolute bottom-full left-0 z-20 mb-1.5 w-full overflow-hidden rounded-lg border border-[var(--border-default)] bg-[var(--surface-elevated)] shadow-lg">
                {visibleMentions.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      applyMention(m.token);
                    }}
                    className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left transition-colors hover:bg-[var(--surface-inset)]"
                  >
                    <span className="flex items-center gap-2 text-dense text-[var(--text-primary)]">
                      <AtSign className="size-3.5" strokeWidth={1.7} />
                      {m.label}
                    </span>
                    <span className="text-meta text-[var(--text-tertiary)]">{m.description}</span>
                  </button>
                ))}
              </div>
            ) : null}

            <div className="flex items-end gap-2 rounded-xl border border-[var(--border-default)] bg-[var(--surface-inset)] p-2 transition-colors focus-within:border-[var(--border-strong)] focus-within:ring-1 focus-within:ring-[var(--focus-ring)]">
              <Textarea
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !showSlash && !showMention) {
                    e.preventDefault();
                    void send();
                  }
                  if (e.key === 'Escape') setInput('');
                }}
                rows={2}
                aria-label="向 AI 提问"
                placeholder="追问结论、证据或行动…  输入 / 使用命令，@ 添加上下文"
                className="min-h-10 border-0 bg-transparent p-1 text-dense focus-visible:outline-none"
              />
              {busy ? (
                <IconButton label="停止生成" tone="danger" onClick={stop}>
                  <Square className="size-3" strokeWidth={2} />
                </IconButton>
              ) : (
                <IconButton
                  label="发送"
                  onClick={() => void send()}
                  disabled={!stripMentions(input)}
                  className="bg-[var(--accent-primary)] text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] hover:text-[var(--accent-ink)] disabled:opacity-40"
                >
                  <Send className="size-3.5" strokeWidth={1.8} />
                </IconButton>
              )}
            </div>
            <div className="mt-1.5 flex items-center justify-between px-0.5 text-meta text-[var(--text-tertiary)]">
              <span>Enter 发送 · Shift+Enter 换行 · / 命令 · @ 上下文</span>
              <span>{currentCard ? '已绑定当前研判' : '未绑定研判'}</span>
            </div>
          </div>
        </div>
      </section>

      {/* 可观测性 */}
      <aside className="hidden w-[292px] shrink-0 flex-col overflow-y-auto border-l border-[var(--border-subtle)] bg-[var(--surface-base)] xl:flex">
        <div className="border-b border-[var(--border-subtle)] px-3 py-2.5">
          <div className="flex items-center gap-1.5 text-dense font-medium text-[var(--text-primary)]">
            <Wrench className="size-3.5" strokeWidth={1.7} />
            运行观测
          </div>
          <div className="mt-0.5 text-meta text-[var(--text-tertiary)]">看模型查了什么、引用了什么</div>
        </div>

        <div className="space-y-3 p-3">
          <section>
            <div className="mb-1.5 text-meta font-medium text-[var(--text-tertiary)]">本次回答</div>
            <div className="grid grid-cols-2 gap-1.5">
              <MetricTile label="工具调用" value={usage ? String(usage.tool_calls) : '—'} />
              <MetricTile label="召回命中" value={usage ? String(usage.recall_hits) : '—'} />
              <MetricTile label="耗时" value={usage ? `${(usage.latency_ms / 1000).toFixed(1)}s` : '—'} />
              <MetricTile label="Tokens" value={usage?.total_tokens ? String(usage.total_tokens) : '—'} />
            </div>
          </section>

          <section>
            <div className="mb-1 text-meta font-medium text-[var(--text-tertiary)]">工具轨迹</div>
            {toolsShown.length === 0 ? (
              <p className="text-meta leading-relaxed text-[var(--text-tertiary)]">还没有调用记录。</p>
            ) : (
              <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2.5">
                {toolsShown.map((t) => (
                  <ToolRow key={t.id} trace={t} />
                ))}
              </div>
            )}
          </section>

          <section>
            <div className="mb-1 flex items-center justify-between">
              <span className="text-meta font-medium text-[var(--text-tertiary)]">引用</span>
              <span className="text-meta text-[var(--text-tertiary)]">{citationsShown.length}</span>
            </div>
            {citationsShown.length === 0 ? (
              <p className="text-meta leading-relaxed text-[var(--text-tertiary)]">本次回答没有可引用片段。</p>
            ) : (
              <div className="space-y-1.5">
                {citationsShown.slice(0, 6).map((c) => (
                  <div
                    key={c.id}
                    className="rounded-md border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2.5 py-2"
                  >
                    <div className="flex items-center gap-1.5">
                      <Badge tone={c.kind === 'memory' ? 'accent' : c.kind === 'kb' ? 'info' : 'neutral'}>
                        {c.kind === 'memory' ? '记忆' : c.kind === 'kb' ? '知识' : '研判'}
                      </Badge>
                      <span className="truncate text-meta font-medium text-[var(--text-primary)]">{c.title}</span>
                    </div>
                    {c.excerpt ? (
                      <p className="mt-1 line-clamp-3 text-meta leading-relaxed text-[var(--text-tertiary)]">
                        {c.excerpt}
                      </p>
                    ) : null}
                    <div className="mt-1 flex items-center justify-between text-meta text-[var(--text-tertiary)]">
                      <span className="truncate">{c.source}</span>
                      {typeof c.score === 'number' ? <span>{c.score.toFixed(2)}</span> : null}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section>
            <div className="mb-1 flex items-center justify-between">
              <span className="text-meta font-medium text-[var(--text-tertiary)]">记忆库</span>
              <span className="text-meta text-[var(--text-tertiary)]">{memoryHits.length} 条</span>
            </div>
            <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2.5 py-2">
              <div className="flex items-center justify-between text-meta text-[var(--text-secondary)]">
                <span>记忆条目</span>
                <span className="font-mono-code">
                  {String(
                    (memoryStats as Record<string, unknown>).total ??
                      (memoryStats as Record<string, unknown>).count ??
                      memoryHits.length,
                  )}
                </span>
              </div>
              <Button
                variant="ghost"
                size="sm"
                className="mt-1.5 w-full justify-start px-1"
                onClick={() => void navigate({ to: '/$space', params: { space: 'library' }, search: {} })}
              >
                <Database className="size-3.5" strokeWidth={1.7} />
                在资料库中查看
              </Button>
            </div>
          </section>

          <section>
            <div className="mb-1 flex items-center justify-between">
              <span className="text-meta font-medium text-[var(--text-tertiary)]">Dream · 深层反思</span>
              {dreamBusy ? <Spinner className="size-3" /> : null}
            </div>
            {dream ? (
              dream.ok ? (
                <div className="space-y-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2.5 py-2">
                  <DreamMetric label="Precision" value={readPerf(dream, 'precision')} />
                  <DreamMetric label="Recall" value={readPerf(dream, 'recall')} />
                  <DreamMetric label="Lift" value={readPerf(dream, 'lift')} />
                  <DreamMetric label="复盘样本" value={String(dream.cases ?? 0)} />
                  {dream.backfilled_days ? (
                    <DreamMetric label="回填信号" value={`${dream.backfilled_days} 个交易日`} />
                  ) : null}
                  {dream.limitations?.length ? (
                    <p className="pt-1 text-meta leading-relaxed text-[var(--text-tertiary)]">
                      {dream.limitations[0]}
                    </p>
                  ) : null}
                </div>
              ) : (
                <p className="text-meta leading-relaxed text-[var(--text-tertiary)]">
                  {dream.error ?? '暂无足够历史，无法完成深层反思。'}
                </p>
              )
            ) : (
              <p className="text-meta leading-relaxed text-[var(--text-tertiary)]">
                回看 120 个交易日，对照当时预警与事后走势，给出预警效能。
              </p>
            )}
          </section>
        </div>
      </aside>
    </div>
  );
};

function readPerf(dream: AgentDreamResponse, key: string): string {
  const perf = (dream.performance ?? {}) as Record<string, unknown>;
  const raw = perf[key];
  return typeof raw === 'number' ? raw.toFixed(2) : '—';
}

const MetricTile: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div className="rounded-md border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2 py-1.5">
    <div className="text-meta text-[var(--text-tertiary)]">{label}</div>
    <div className="font-mono-code text-dense text-[var(--text-primary)]">{value}</div>
  </div>
);

const DreamMetric: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div className="flex items-center justify-between text-meta">
    <span className="text-[var(--text-secondary)]">{label}</span>
    <span className="font-mono-code text-[var(--text-primary)]">{value}</span>
  </div>
);

interface SessionRowProps {
  session: AgentSession;
  active: boolean;
  editing: boolean;
  editingTitle: string;
  onEditingTitle: (v: string) => void;
  onSelect: () => void;
  onTogglePin: () => void;
  onDelete: () => void;
  onStartEdit: () => void;
  onCommit: () => void;
}

const SessionRow: React.FC<SessionRowProps> = ({
  session,
  active,
  editing,
  editingTitle,
  onEditingTitle,
  onSelect,
  onTogglePin,
  onDelete,
  onStartEdit,
  onCommit,
}) => (
  <div
    className={`group relative mb-0.5 flex items-start gap-1 rounded-md px-2 py-1.5 transition-colors ${
      active ? 'bg-[var(--surface-elevated)]' : 'hover:bg-[var(--surface-elevated)]'
    }`}
  >
    <button
      type="button"
      onClick={onSelect}
      onDoubleClick={onStartEdit}
      className="min-w-0 flex-1 text-left"
    >
      {editing ? (
        <input
          value={editingTitle}
          onChange={(e) => onEditingTitle(e.target.value)}
          onBlur={onCommit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') onCommit();
            if (e.key === 'Escape') onCommit();
          }}
          ref={(el) => {
            // 双击进入重命名时主动聚焦；不依赖 autoFocus，避免页面加载即抢焦点。
            if (el && document.activeElement !== el) el.focus();
          }}
          className="w-full rounded border border-[var(--border-strong)] bg-[var(--surface-base)] px-1 text-dense text-[var(--text-primary)] outline-none"
        />
      ) : (
        <>
          <div className="flex items-center gap-1">
            {session.pinned ? <Pin className="size-2.5 shrink-0 text-[var(--accent-primary)]" strokeWidth={2} /> : null}
            <span className={`truncate text-dense ${active ? 'text-[var(--text-primary)]' : 'text-[var(--text-secondary)]'}`}>
              {session.title}
            </span>
          </div>
          <div className="mt-0.5 flex items-center gap-1.5 text-meta text-[var(--text-tertiary)]">
            <span>{timeLabel(session.updated_at)}</span>
            <span>·</span>
            <span>{session.message_count} 条</span>
          </div>
        </>
      )}
    </button>
    <div className="absolute right-1 top-1 flex items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
      <Tooltip content={session.pinned ? '取消置顶' : '置顶'} side="top">
        <IconButton label={session.pinned ? '取消置顶' : '置顶'} onClick={onTogglePin} className="size-6">
          {session.pinned ? <PinOff className="size-3" strokeWidth={1.7} /> : <Pin className="size-3" strokeWidth={1.7} />}
        </IconButton>
      </Tooltip>
      <Tooltip content="删除会话" side="top">
        <IconButton label="删除会话" onClick={onDelete} className="size-6">
          <Trash2 className="size-3" strokeWidth={1.7} />
        </IconButton>
      </Tooltip>
    </div>
  </div>
);

const MessageBubble: React.FC<{ message: AgentMessage; busy: boolean }> = ({ message, busy }) => {
  if (message.role === 'user') {
    return (
      <div className="flex justify-end">
        <div className="max-w-[82%] rounded-xl rounded-br-sm border border-[var(--border-default)] bg-[var(--surface-elevated)] px-3 py-2 text-dense leading-relaxed text-[var(--text-primary)]">
          {message.content}
        </div>
      </div>
    );
  }
  const empty = !message.content.trim();
  return (
    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-base)] px-3.5 py-3">
      {empty ? (
        <div className="flex items-center gap-2 text-dense text-[var(--text-tertiary)]">
          <Spinner className="size-3.5" />
          {busy ? '正在检索记忆并组织回答…' : '（未产生回答）'}
        </div>
      ) : (
        <Markdown text={message.content} />
      )}
      {message.surface_ids?.length ? (
        <div className="mt-2 space-y-2">
          {message.surface_ids.map((id) => (
            <A2uiSurfaceRenderer key={id} surfaceId={id} onAction={() => undefined} />
          ))}
        </div>
      ) : null}
      {message.citations.length > 0 ? (
        <div className="mt-2 flex flex-wrap gap-1">
          {message.citations.slice(0, 4).map((c) => (
            <Badge key={c.id} tone={c.kind === 'memory' ? 'accent' : c.kind === 'kb' ? 'info' : 'neutral'}>
              <FileText className="mr-1 size-2.5" strokeWidth={1.8} />
              {c.title.slice(0, 18)}
            </Badge>
          ))}
        </div>
      ) : null}
    </div>
  );
};

export default AgentStage;
