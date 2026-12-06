import type { AgentMessagePart, AgentToolTrace } from '@cbr-maw/contracts';

export interface ReasoningItem {
  kind: 'reasoning';
  key: string;
  step: number;
  text: string;
}

export interface ToolItem {
  kind: 'tool';
  key: string;
  step: number;
  trace: AgentToolTrace;
}

export type ProcessItem = ReasoningItem | ToolItem;

export interface Round {
  key: string;
  step: number;
  processes: ProcessItem[];
  text: string;
  textStreaming: boolean;
}

export function formatDuration(ms: number): string {
  if (!ms) return '';
  if (ms < 1_000) return `${ms}ms`;
  if (ms < 60_000) return `${(ms / 1_000).toFixed(ms < 10_000 ? 1 : 0)}s`;
  const minutes = Math.floor(ms / 60_000);
  const seconds = Math.round((ms % 60_000) / 1_000);
  return seconds ? `${minutes}分${seconds}秒` : `${minutes}分`;
}

export function tail(text: string, max = 88): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `…${flat.slice(-max)}` : flat;
}

export function buildRounds(parts: AgentMessagePart[]): { rounds: Round[]; totalMs: number } {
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
      rounds.push(current);
      seq += 1;
      current = { key: `r${seq}`, step: part.step, processes: [], text: '', textStreaming: false };
    }
  }
  if (current.processes.length > 0 || current.text.trim()) rounds.push(current);
  return { rounds, totalMs };
}
