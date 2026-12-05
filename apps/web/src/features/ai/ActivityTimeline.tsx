import type { AgentMessagePart, AgentToolTrace } from '@cbr-maw/contracts';
import { cn } from '@cbr-maw/design-system';
import {
  AlertTriangle,
  BookOpen,
  Brain,
  ChevronRight,
  Globe,
  Lightbulb,
  Loader2,
  MessageCircleQuestion,
  Search,
  Sparkles,
  StickyNote,
  Wrench,
} from 'lucide-react';
import type React from 'react';
import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AssistantContent } from './AssistantContent';
import type { OpenUiAction } from './openui';

/**
 * 过程时间线（正文 / 思考 / 工具成对折叠）。
 *
 * 结构：一轮工具与思考 → 一句正文，成为一组「过程 + 正文」。
 * - 运行中：每组的过程默认压成一行，只显示最新一轮工具或思考的快照；
 *   思考那一行会随流式增量持续更新，用户能看到「正在想什么」。
 * - 结论出现后：之前所有「过程 + 正文」再合并成一行任务摘要（耗时 / 工具次数），
 *   只把最终结论正文留在下面；点开摘要可逐组回看。
 * - 失败步骤永不自动收起。
 */

interface ReasoningItem {
  kind: 'reasoning';
  key: string;
  step: number;
  text: string;
}
interface ToolItem {
  kind: 'tool';
  key: string;
  step: number;
  trace: AgentToolTrace;
}
type ProcessItem = ReasoningItem | ToolItem;

interface Round {
  key: string;
  step: number;
  processes: ProcessItem[];
  text: string;
  textStreaming: boolean;
}

function formatDuration(ms: number): string {
  if (!ms) return '';
  if (ms < 1_000) return `${ms}ms`;
  if (ms < 60_000) return `${(ms / 1_000).toFixed(ms < 10_000 ? 1 : 0)}s`;
  const minutes = Math.floor(ms / 60_000);
  const seconds = Math.round((ms % 60_000) / 1_000);
  return seconds ? `${minutes}分${seconds}秒` : `${minutes}分`;
}

/** 单行快照只保留尾部，流式时看起来像“正在想”。 */
function tail(text: string, max = 88): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `…${flat.slice(-max)}` : flat;
}

function buildRounds(parts: AgentMessagePart[]): { rounds: Round[]; totalMs: number } {
  const rounds: Round[] = [];
  let totalMs = 0;
  let current: Round = { key: 'r0', step: 0, processes: [], text: '', textStreaming: false };
  let seq = 0;

  for (const part of parts) {
    if (part.type === 'step-start') {
      totalMs += part.duration_ms ?? 0;
      continue;
    }
    if (part.type === 'reasoning') {
      if (!part.text.trim()) continue;
      current.step = part.step;
      current.processes.push({
        kind: 'reasoning',
        key: `rs-${part.step}-${current.processes.length}`,
        step: part.step,
        text: part.text,
      });
      continue;
    }
    if (part.type === 'tool') {
      current.step = part.step;
      current.processes.push({
        kind: 'tool',
        key: `tl-${part.trace.id}`,
        step: part.step,
        trace: part.trace,
      });
      continue;
    }
    if (part.type === 'text') {
      if (!part.text.trim()) continue;
      current.step = part.step;
      current.text += part.text;
      // 一句正文结束一组；后续工具/思考开启新的一组。
      rounds.push(current);
      seq += 1;
      current = { key: `r${seq}`, step: part.step, processes: [], text: '', textStreaming: false };
    }
  }
  if (current.processes.length > 0 || current.text.trim()) rounds.push(current);
  return { rounds, totalMs };
}

type Tone = 'ok' | 'danger' | 'running' | 'idle';

/** 展开过程时通知外层暂停自动吸底，避免把视线带到内容底部。 */
export const TimelineEscapeContext = createContext<() => void>(() => undefined);

/** 展开速度上限：内容越高动画越久，避免长过程“啪”地弹开。 */
const EXPAND_SPEED_PX_PER_S = 1_600;
function expandDuration(height: number): number {
  return Math.min(700, Math.max(220, Math.round((height / EXPAND_SPEED_PX_PER_S) * 1_000)));
}

/** 统一的折叠容器：grid 行高过渡，可随内部内容继续展开而自动撑高。 */
const Collapsible: React.FC<{ open: boolean; children: React.ReactNode; className?: string }> = ({
  open,
  children,
  className,
}) => {
  const ref = useRef<HTMLDivElement>(null);
  const [duration, setDuration] = useState(240);
  useEffect(() => {
    if (open) setDuration(expandDuration(ref.current?.scrollHeight ?? 0));
  }, [open]);
  return (
    <div
      className={cn(
        'grid transition-[grid-template-rows] ease-[var(--ease-out)]',
        open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]',
        className,
      )}
      style={{ transitionDuration: `${duration}ms` }}
    >
      <div className="overflow-hidden">
        <div ref={ref}>{children}</div>
      </div>
    </div>
  );
};

function snapshotOf(round: Round): {
  tone: Tone;
  label: string;
  detail: string;
  icon: 'brain' | 'tool';
} | null {
  const last = round.processes[round.processes.length - 1];
  if (!last) return null;
  if (last.kind === 'reasoning') {
    return { tone: 'idle', label: '思考', detail: tail(last.text), icon: 'brain' };
  }
  const trace = last.trace;
  const tone: Tone = trace.status === 'error' ? 'danger' : trace.status === 'running' ? 'running' : 'ok';
  return {
    tone,
    label: trace.label,
    detail: trace.status === 'running' ? '执行中…' : trace.summary,
    icon: 'tool',
  };
}

function hasError(round: Round): boolean {
  return round.processes.some((p) => p.kind === 'tool' && p.trace.status === 'error');
}

const SnapshotIcon: React.FC<{
  icon: 'brain' | 'tool';
  tone: Tone;
  live: boolean;
}> = ({ icon, tone, live }) => {
  if (tone === 'running' && live)
    return <Loader2 className="size-3 shrink-0 animate-spin text-[var(--info-solid)]" />;
  if (tone === 'danger') return <AlertTriangle className="size-3 shrink-0 text-[var(--danger-solid)]" />;
  if (icon === 'brain') return <Brain className="size-3 shrink-0 text-[var(--text-tertiary)]" />;
  return <Wrench className="size-3 shrink-0 text-[var(--text-tertiary)]" />;
};

function previewText(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

/** 按工具名给不同图标，避免所有调用都长一个样。 */
const ToolGlyph: React.FC<{ name: string; className?: string }> = ({ name, className }) => {
  const key = name.toLowerCase();
  const props = { className: cn('size-3', className), strokeWidth: 1.9 };
  if (/(read|open|load)/.test(key)) return <BookOpen {...props} />;
  if (/(find|search|query|grep)/.test(key)) return <Search {...props} />;
  if (/(note|memo|write|save)/.test(key)) return <StickyNote {...props} />;
  if (/(propose|plan|suggest)/.test(key)) return <Lightbulb {...props} />;
  if (/(ask|human|confirm)/.test(key)) return <MessageCircleQuestion {...props} />;
  if (/(web|fetch|http|url)/.test(key)) return <Globe {...props} />;
  return <Wrench {...props} />;
};

/** 单条过程：默认收起，点开才在行内展开（思考全文 / 工具入参与结果）。 */
const ProcessRow: React.FC<{ item: ProcessItem; active: boolean }> = ({ item, active }) => {
  const [open, setOpen] = useState(false);
  // 上层收起时把子项一并收起，下次展开从头开始看。
  useEffect(() => {
    if (!active) setOpen(false);
  }, [active]);

  if (item.kind === 'reasoning') {
    return (
      <li className="relative pl-3.5">
        <Brain className="absolute left-0 top-1 size-3 text-[var(--text-tertiary)]" />
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="-ml-1 flex w-[calc(100%+0.25rem)] items-center gap-1.5 rounded px-1 py-0.5 text-left transition-colors duration-[var(--dur-fast)] group/trigger"
        >
          <span className="min-w-0 truncate text-meta text-[var(--text-tertiary)] transition-colors group-hover/trigger:text-[var(--text-primary)]">
            {open ? '思考' : tail(item.text)}
          </span>
          <ChevronRight
            className={cn(
              'size-3 shrink-0 text-[var(--text-tertiary)] transition-transform duration-[var(--dur-base)]',
              open ? 'rotate-90' : '',
            )}
            strokeWidth={1.8}
          />
        </button>
        <Collapsible open={open}>
          <p className="whitespace-pre-wrap px-1 pt-1 text-meta leading-relaxed text-[var(--text-tertiary)]">
            {item.text}
          </p>
        </Collapsible>
      </li>
    );
  }

  const trace = item.trace;
  const danger = trace.status === 'error';
  const input = (trace.detail as { input?: unknown } | undefined)?.input;
  const output = (trace.detail as { output?: unknown } | undefined)?.output;
  const name = trace.name || trace.label;
  const meta = trace.status === 'running' ? '执行中…' : formatDuration(trace.latency_ms);

  return (
    <li className="relative pl-3.5">
      <span className="absolute left-0 top-0.5 flex size-3 items-center justify-center">
        {trace.status === 'running' ? (
          <Loader2 className="size-3 animate-spin text-[var(--info-solid)]" />
        ) : danger ? (
          <AlertTriangle className="size-3 text-[var(--danger-solid)]" />
        ) : (
          <ToolGlyph name={name} className="text-[var(--text-tertiary)]" />
        )}
      </span>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="-ml-1 flex w-[calc(100%+0.25rem)] items-center gap-1.5 rounded px-1 py-0.5 text-left transition-colors duration-[var(--dur-fast)] group/trigger"
        title={trace.label}
      >
        <span
          className={cn(
            'min-w-0 truncate font-mono-code text-meta transition-colors group-hover/trigger:text-[var(--text-primary)]',
            danger ? 'text-[var(--danger-ink)]' : 'text-[var(--text-secondary)]',
          )}
        >
          {name}
        </span>
        <span className="shrink-0 font-mono-code text-meta text-[var(--text-tertiary)]">{meta}</span>
        <ChevronRight
          className={cn(
            'size-3 shrink-0 text-[var(--text-tertiary)] transition-transform duration-[var(--dur-base)]',
            open ? 'rotate-90' : '',
          )}
          strokeWidth={1.8}
        />
      </button>
      <Collapsible open={open}>
        <div className="mt-1 space-y-1 rounded-md border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2 py-1.5">
          {trace.summary ? (
            <p className="whitespace-pre-wrap text-meta leading-relaxed text-[var(--text-secondary)]">
              {trace.summary}
            </p>
          ) : null}
          {input !== undefined ? (
            <pre className="max-h-40 overflow-auto rounded bg-[var(--surface-sunken)] p-1.5 font-mono-code text-meta text-[var(--text-tertiary)]">
              {previewText(input)}
            </pre>
          ) : null}
          {output !== undefined ? (
            <pre className="max-h-40 overflow-auto rounded bg-[var(--surface-sunken)] p-1.5 font-mono-code text-meta text-[var(--text-tertiary)]">
              {previewText(output)}
            </pre>
          ) : null}
        </div>
      </Collapsible>
    </li>
  );
};

const ProcessDetail: React.FC<{ processes: ProcessItem[]; active: boolean }> = ({ processes, active }) => (
  <ul className="ml-1 space-y-1.5 border-l border-[var(--border-subtle)] py-1 pl-2.5">
    {processes.map((item) => (
      <ProcessRow key={item.key} item={item} active={active} />
    ))}
  </ul>
);

/** 一组「过程 + 正文」：过程默认一行快照，点开看全部过程。 */
const RoundBlock: React.FC<{
  round: Round;
  live: boolean;
  defaultOpen: boolean;
  streamingText: boolean;
  onAction: (action: OpenUiAction) => void;
  busyAction: string | null;
  hideText?: boolean;
  parentActive?: boolean;
}> = ({
  round,
  live,
  defaultOpen,
  streamingText,
  onAction,
  busyAction,
  hideText = false,
  parentActive = true,
}) => {
  const [open, setOpen] = useState(defaultOpen);
  const escapeFollow = useContext(TimelineEscapeContext);
  const snapshot = snapshotOf(round);
  const error = hasError(round);
  const expanded = open || (error && !live);

  // 上层收起时把这一组也收起，避免再次展开时还留着上次的状态。
  useEffect(() => {
    if (!parentActive) setOpen(false);
  }, [parentActive]);

  const toggle = () => {
    const next = !open;
    if (next) escapeFollow();
    setOpen(next);
  };

  return (
    <div className="ai-rise-in space-y-1.5">
      {snapshot ? (
        <div className="space-y-1">
          <button
            type="button"
            onClick={toggle}
            aria-expanded={expanded}
            className="flex w-full items-center gap-1.5 rounded px-0.5 py-0.5 text-left transition-colors duration-[var(--dur-fast)] group/trigger"
          >
            <SnapshotIcon icon={snapshot.icon} tone={snapshot.tone} live={live} />
            <span
              key={snapshot.label}
              className={cn(
                'ai-rise-in min-w-0 truncate text-meta transition-colors group-hover/trigger:text-[var(--text-primary)]',
                snapshot.tone === 'danger' ? 'text-[var(--danger-ink)]' : 'text-[var(--text-tertiary)]',
              )}
            >
              <span className={snapshot.icon === 'brain' ? 'opacity-80' : ''}>{snapshot.label}</span>
              {/* 运行中的思考保留一行预览；思考结束后只留标签，避免重复。 */}
              {live && !expanded && snapshot.detail ? (
                <span className="ml-1.5 opacity-75">{snapshot.detail}</span>
              ) : null}
              {live && snapshot.icon === 'brain' ? (
                <span className="ml-0.5 inline-block h-2.5 w-0.5 animate-pulse bg-[var(--text-tertiary)] align-middle" />
              ) : null}
            </span>
            <ChevronRight
              className={cn(
                'size-3 shrink-0 text-[var(--text-tertiary)] transition-transform duration-[var(--dur-base)]',
                expanded ? 'rotate-90' : '',
              )}
              strokeWidth={1.8}
            />
          </button>
          <Collapsible open={expanded}>
            <ProcessDetail processes={round.processes} active={expanded} />
          </Collapsible>
        </div>
      ) : null}
      {!hideText && round.text.trim() ? (
        <AssistantContent
          text={round.text}
          streaming={streamingText}
          onAction={onAction}
          busyAction={busyAction}
        />
      ) : null}
    </div>
  );
};

/** 结论出现后：把所有「过程 + 正文」对合并成一行任务摘要。 */
const TaskSummary: React.FC<{
  rounds: Round[];
  totalMs: number;
  failed: boolean;
  finalKey: string;
  onAction: (action: OpenUiAction) => void;
  busyAction: string | null;
}> = ({ rounds, totalMs, failed, finalKey, onAction, busyAction }) => {
  const [open, setOpen] = useState(failed);
  const escapeFollow = useContext(TimelineEscapeContext);
  const toggle = () => {
    const next = !open;
    if (next) escapeFollow();
    setOpen(next);
  };
  const toolCount = rounds.reduce(
    (n, round) => n + round.processes.filter((p) => p.kind === 'tool').length,
    0,
  );
  const thinkCount = rounds.reduce(
    (n, round) => n + round.processes.filter((p) => p.kind === 'reasoning').length,
    0,
  );
  const parts = [
    totalMs ? `用时 ${formatDuration(totalMs)}` : '',
    toolCount ? `${toolCount} 次工具` : '',
    thinkCount ? `${thinkCount} 段思考` : '',
  ].filter(Boolean);

  return (
    <div className="ai-rise-in space-y-2">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        className="flex w-full items-center gap-1.5 rounded px-0.5 py-0.5 text-left transition-colors duration-[var(--dur-fast)] group/trigger"
      >
        {failed ? (
          <AlertTriangle className="size-3 shrink-0 text-[var(--danger-solid)]" />
        ) : (
          <Sparkles className="size-3 shrink-0 text-[var(--text-tertiary)]" />
        )}
        <span
          className={cn(
            'min-w-0 flex-1 truncate text-meta transition-colors group-hover/trigger:text-[var(--text-primary)]',
            failed ? 'text-[var(--danger-ink)]' : 'text-[var(--text-tertiary)]',
          )}
        >
          {failed ? '过程结束' : '已完成'}
          {parts.length ? <span className="ml-1.5 opacity-75">{parts.join(' · ')}</span> : null}
        </span>
        <ChevronRight
          className={cn(
            'size-3 shrink-0 text-[var(--text-tertiary)] transition-transform duration-[var(--dur-fast)]',
            open ? 'rotate-90' : '',
          )}
          strokeWidth={1.8}
        />
      </button>
      <Collapsible open={open}>
        <div className="space-y-3 pl-1 pt-1">
          {rounds.map((round) => (
            <RoundBlock
              key={round.key}
              round={round}
              live={false}
              defaultOpen={false}
              streamingText={false}
              onAction={onAction}
              busyAction={busyAction}
              hideText={round.key === finalKey}
              parentActive={open}
            />
          ))}
        </div>
      </Collapsible>
    </div>
  );
};

const StopNotice: React.FC<{ stopReason: 'stopped' | 'failed' }> = ({ stopReason }) => (
  <div
    role="status"
    className={cn(
      'mt-1.5 flex items-center gap-1.5 rounded-md border px-2 py-1 text-meta',
      stopReason === 'failed'
        ? 'border-[var(--danger-border)] bg-[var(--danger-tint)] text-[var(--danger-ink)]'
        : 'border-[var(--border-subtle)] bg-[var(--surface-inset)] text-[var(--text-tertiary)]',
    )}
  >
    <AlertTriangle className="size-3 shrink-0" />
    {stopReason === 'failed' ? '生成失败，可重新生成' : '已停止生成'}
  </div>
);

export const ActivityTimeline: React.FC<{
  parts: AgentMessagePart[];
  streaming: boolean;
  statusText?: string;
  stopReason?: 'done' | 'stopped' | 'failed';
  onAction: (action: OpenUiAction) => void;
  busyAction: string | null;
}> = ({ parts, streaming, statusText, stopReason = 'done', onAction, busyAction }) => {
  const { rounds, totalMs } = useMemo(() => buildRounds(parts), [parts]);
  const finalRound = useMemo(() => {
    for (let i = rounds.length - 1; i >= 0; i -= 1) {
      const round = rounds[i];
      if (round && round.text.trim()) return round;
    }
    return null;
  }, [rounds]);

  if (streaming) {
    const lastIndex = rounds.length - 1;
    return (
      <div className="space-y-2.5">
        {rounds.length === 0 ? (
          <div className="flex items-center gap-1.5 text-meta text-[var(--text-tertiary)]">
            <Loader2 className="size-3 animate-spin" />
            {statusText || '正在准备…'}
          </div>
        ) : null}
        {rounds.map((round, index) => {
          const isLast = index === lastIndex;
          const next = rounds[index + 1];
          // 已在后面出现新一组时，这一组就是“完成态”；最后一组是当前正在写的。
          const roundLive = isLast;
          return (
            <RoundBlock
              key={round.key}
              round={round}
              live={roundLive && !next}
              defaultOpen={false}
              streamingText={roundLive}
              onAction={onAction}
              busyAction={busyAction}
            />
          );
        })}
        {stopReason !== 'done' ? <StopNotice stopReason={stopReason} /> : null}
      </div>
    );
  }

  // 运行结束：结论前的所有「过程 + 正文」合并成任务摘要，只留最终结论正文。
  if (finalRound && rounds.some((round) => round.processes.length > 0)) {
    return (
      <div className="space-y-1.5">
        <TaskSummary
          rounds={rounds}
          totalMs={totalMs}
          failed={stopReason === 'failed' || rounds.some(hasError)}
          finalKey={finalRound.key}
          onAction={onAction}
          busyAction={busyAction}
        />
        <AssistantContent
          text={finalRound.text}
          streaming={false}
          onAction={onAction}
          busyAction={busyAction}
        />
        {stopReason !== 'done' ? <StopNotice stopReason={stopReason} /> : null}
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {rounds.length === 0 ? (
        <p className="text-meta text-[var(--text-tertiary)]">本轮没有可展示的过程。</p>
      ) : (
        rounds.map((round) => (
          <RoundBlock
            key={round.key}
            round={round}
            live={false}
            defaultOpen={stopReason === 'failed' || hasError(round)}
            streamingText={false}
            onAction={onAction}
            busyAction={busyAction}
          />
        ))
      )}
      {stopReason !== 'done' ? <StopNotice stopReason={stopReason} /> : null}
    </div>
  );
};
