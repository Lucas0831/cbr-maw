import type { AgentSession } from '@cbr-maw/contracts';
import { IconButton, Spinner, Tooltip } from '@cbr-maw/design-system';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, Pin, PinOff, Plus, Search, Trash2 } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import type React from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { orpcClient } from '../../lib/orpc';
import { useAgentSessionStore } from '../../store/agentSession';

/**
 * 会话列表。
 *
 * 左侧栏与侧舱弹层共用同一个数据源和同一个「当前会话」，
 * 任一处切换后，另一处和全屏工作台会立即跟随。
 */

function timeLabel(iso: string) {
  try {
    const date = new Date(iso);
    return date.toDateString() === new Date().toDateString()
      ? date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
      : date.toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' });
  } catch {
    return '';
  }
}

function dayGroup(iso: string): string {
  const date = new Date(iso);
  const today = new Date();
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const day = 86_400_000;
  const ts = date.getTime();
  if (ts >= start) return '今天';
  if (ts >= start - day) return '昨天';
  if (ts >= start - 7 * day) return '近 7 天';
  return '更早';
}

const GROUP_ORDER = ['今天', '昨天', '近 7 天', '更早'];

interface SessionListProps {
  variant: 'sidebar' | 'popover';
  withSearch?: boolean;
  /** 占满父容器高度，滚动发生在列表内部。 */
  fill?: boolean;
  /** 选中会话后的额外动作，例如关闭弹层。 */
  onPick?: () => void;
}

export const SessionList: React.FC<SessionListProps> = ({ variant, withSearch, fill, onPick }) => {
  const queryClient = useQueryClient();
  const activeSessionId = useAgentSessionStore((s) => s.activeSessionId);
  const setActiveSessionId = useAgentSessionStore((s) => s.setActiveSessionId);
  const [search, setSearch] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');

  const sessionsQuery = useQuery({
    queryKey: ['agent-sessions'],
    queryFn: () => orpcClient.agent.sessionsList(),
    // 运行中/未读在别处变化时，会话栏要尽快跟上，但不需要高频。
    refetchInterval: 2_500,
  });
  const sessions = sessionsQuery.data ?? [];

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return sessions;
    return sessions.filter(
      (s) => s.title.toLowerCase().includes(q) || (s.last_message ?? '').toLowerCase().includes(q),
    );
  }, [sessions, search]);

  const needsAttention = (s: AgentSession) =>
    s.last_run_status === 'running' || s.last_run_status === 'failed' || s.unread;

  const pinned = filtered.filter((s) => s.pinned);
  const attention = filtered.filter((s) => !s.pinned && needsAttention(s));
  const groups = useMemo(() => {
    const buckets = new Map<string, AgentSession[]>();
    for (const session of filtered) {
      if (session.pinned || needsAttention(session)) continue;
      const key = dayGroup(session.updated_at);
      const bucket = buckets.get(key);
      if (bucket) bucket.push(session);
      else buckets.set(key, [session]);
    }
    return GROUP_ORDER.filter((key) => buckets.has(key)).map((key) => ({
      label: key,
      items: buckets.get(key) ?? [],
    }));
  }, [filtered]);

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['agent-sessions'] });

  const startNew = async () => {
    const session = await orpcClient.agent.sessionsCreate();
    setActiveSessionId(session.id);
    void invalidate();
    onPick?.();
  };

  const togglePin = async (session: AgentSession) => {
    await orpcClient.agent.sessionsUpdate({ id: session.id, pinned: !session.pinned });
    void invalidate();
  };

  const remove = async (session: AgentSession) => {
    await orpcClient.agent.sessionsDelete({ id: session.id });
    void invalidate();
    if (session.id === activeSessionId) {
      const next = sessions.find((s) => s.id !== session.id) ?? null;
      setActiveSessionId(next?.id ?? null);
    }
  };

  const commitTitle = async (session: AgentSession) => {
    const title = editingTitle.trim();
    setEditingId(null);
    if (!title || title === session.title) return;
    await orpcClient.agent.sessionsUpdate({ id: session.id, title });
    void invalidate();
  };

  const renderRow = (session: AgentSession) => (
    <SessionRow
      key={session.id}
      session={session}
      active={session.id === activeSessionId}
      editing={editingId === session.id}
      editingTitle={editingTitle}
      onEditingTitle={setEditingTitle}
      onSelect={() => {
        setActiveSessionId(session.id);
        onPick?.();
      }}
      onTogglePin={() => void togglePin(session)}
      onDelete={() => void remove(session)}
      onStartEdit={() => {
        setEditingId(session.id);
        setEditingTitle(session.title);
      }}
      onCommit={() => void commitTitle(session)}
    />
  );

  // 选中条由 motion 的共享布局动画驱动：直接挂在活动行内，
  // 跨分组/滚动/到顶都由布局投影计算，不再手写 getBoundingClientRect，避免错位。
  return (
    <div className={`flex min-h-0 flex-col ${fill ? 'flex-1' : ''}`}>
      <div className="flex shrink-0 items-center justify-between gap-1 px-1 pb-1.5">
        <div className="flex min-w-0 items-baseline gap-1.5">
          <span className="text-meta text-[var(--text-tertiary)]">会话</span>
          {sessions.length > 0 ? (
            <span className="font-mono-code text-meta tabular-nums text-[var(--text-tertiary)]">
              {sessions.length}
            </span>
          ) : null}
        </div>
        <Tooltip content="新会话" side="top">
          <IconButton label="新会话" onClick={() => void startNew()} className="size-6">
            <Plus className="size-3" strokeWidth={1.9} />
          </IconButton>
        </Tooltip>
      </div>

      {withSearch ? (
        <div className="mb-1.5 flex shrink-0 items-center gap-1.5 rounded-md bg-[var(--surface-inset)] px-2 transition-colors focus-within:bg-[var(--surface-elevated)]">
          <Search className="size-3.5 shrink-0 text-[var(--text-tertiary)]" strokeWidth={1.6} />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="搜索会话"
            aria-label="搜索会话"
            className="h-7 w-full bg-transparent text-meta text-[var(--text-primary)] outline-none placeholder:text-[var(--text-tertiary)]"
          />
        </div>
      ) : null}

      <div
        className={`relative min-h-0 overflow-y-auto overscroll-contain ${
          fill ? 'flex-1' : variant === 'sidebar' ? 'max-h-[34vh] pr-0.5' : 'max-h-[320px]'
        }`}
      >
        {sessionsQuery.isLoading ? (
          <div className="flex justify-center py-5">
            <Spinner />
          </div>
        ) : filtered.length === 0 ? (
          <p className="px-1 py-4 text-meta text-[var(--text-tertiary)]">
            {search.trim() ? '没有匹配的会话' : '还没有会话'}
          </p>
        ) : (
          <>
            {pinned.length > 0 ? (
              <div className="mb-2">
                <GroupLabel label="置顶" count={pinned.length} />
                <div className="space-y-1">{pinned.map(renderRow)}</div>
              </div>
            ) : null}
            {attention.length > 0 ? (
              <div className="mb-2">
                <GroupLabel label="需关注" count={attention.length} />
                <div className="space-y-1">{attention.map(renderRow)}</div>
              </div>
            ) : null}
            {groups.map((group) => (
              <div key={group.label} className="mb-2 last:mb-0">
                <GroupLabel label={group.label} count={group.items.length} />
                <div className="space-y-1">{group.items.map(renderRow)}</div>
              </div>
            ))}
          </>
        )}
      </div>
    </div>
  );
};

const GroupLabel: React.FC<{ label: string; count: number }> = ({ label, count }) => (
  <div className="flex items-baseline justify-between px-2 pb-1">
    <span className="text-meta font-medium text-[var(--text-tertiary)]">{label}</span>
    <span className="font-mono-code text-meta tabular-nums text-[var(--text-tertiary)] opacity-60">
      {count}
    </span>
  </div>
);

interface SessionRowProps {
  session: AgentSession;
  active: boolean;
  editing: boolean;
  editingTitle: string;
  onEditingTitle: (value: string) => void;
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
}) => {
  const titleRef = useRef<HTMLInputElement>(null);
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    if (editing) titleRef.current?.focus();
  }, [editing]);

  return (
    <div
      data-session-active={active ? 'true' : 'false'}
      className={`group relative flex items-start gap-1 rounded-md transition-colors duration-[var(--dur-fast)] ease-[var(--ease-out)] ${
        active ? 'bg-[var(--surface-elevated)]' : 'hover:bg-[var(--surface-inset)]'
      }`}
    >
      {active ? (
        <motion.span
          layoutId="session-active-indicator"
          aria-hidden
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={
            reduceMotion
              ? { duration: 0 }
              : {
                  layout: { type: 'spring', stiffness: 520, damping: 42 },
                  opacity: { duration: 0.15 },
                }
          }
          className="pointer-events-none absolute bottom-0 left-0 top-0 z-[var(--z-sticky)] my-auto h-3.5 w-0.5 rounded-full bg-[var(--accent-primary)]"
        />
      ) : null}
      <button
        type="button"
        onClick={onSelect}
        onDoubleClick={onStartEdit}
        className="min-w-0 flex-1 py-1.5 pl-2.5 pr-1.5 text-left"
      >
        {editing ? (
          <input
            ref={titleRef}
            value={editingTitle}
            onChange={(event) => onEditingTitle(event.target.value)}
            onBlur={onCommit}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === 'Escape') onCommit();
            }}
            className="w-full rounded border border-[var(--border-strong)] bg-[var(--surface-base)] px-1 text-dense text-[var(--text-primary)] outline-none"
          />
        ) : (
          <>
            <div className="flex items-center gap-1">
              {session.pinned ? (
                <Pin className="size-2.5 shrink-0 text-[var(--accent-primary)]" strokeWidth={2} />
              ) : null}
              {session.last_run_status === 'running' ? (
                <Loader2
                  className="size-2.5 shrink-0 animate-spin text-[var(--info-solid)]"
                  strokeWidth={2}
                  aria-label="生成中"
                />
              ) : session.last_run_status === 'failed' ? (
                <span
                  role="img"
                  aria-label="生成失败"
                  className="size-1.5 shrink-0 rounded-full bg-[var(--danger-solid)]"
                />
              ) : session.unread ? (
                <span
                  role="img"
                  aria-label="未读"
                  className="size-1.5 shrink-0 rounded-full bg-[var(--accent-primary)]"
                />
              ) : null}
              <span
                className={`truncate text-dense leading-snug ${
                  active ? 'font-medium text-[var(--text-primary)]' : 'text-[var(--text-secondary)]'
                }`}
              >
                {session.title}
              </span>
            </div>
            <div className="mt-0.5 flex items-center gap-1.5 text-meta text-[var(--text-tertiary)]">
              <span className="tabular-nums">{timeLabel(session.updated_at)}</span>
              <span aria-hidden className="opacity-50">
                ·
              </span>
              <span className="tabular-nums">{session.message_count} 条</span>
            </div>
          </>
        )}
      </button>
      <div className="absolute right-1 top-1 flex items-center gap-px rounded bg-[var(--surface-elevated)] opacity-0 shadow-[var(--shadow-e1)] transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
        <Tooltip content={session.pinned ? '取消置顶' : '置顶'} side="top">
          <IconButton label={session.pinned ? '取消置顶' : '置顶'} onClick={onTogglePin} className="size-5">
            {session.pinned ? (
              <PinOff className="size-2.5" strokeWidth={1.7} />
            ) : (
              <Pin className="size-2.5" strokeWidth={1.7} />
            )}
          </IconButton>
        </Tooltip>
        <Tooltip content="删除会话" side="top">
          <IconButton label="删除会话" onClick={onDelete} className="size-5">
            <Trash2 className="size-2.5" strokeWidth={1.7} />
          </IconButton>
        </Tooltip>
      </div>
    </div>
  );
};
