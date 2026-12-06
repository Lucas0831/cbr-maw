import type { AgentMessage, AgentMessagePart, AgentToolTrace } from '@cbr-maw/contracts';

/** parts 为空时从旧结构派生，保证历史消息也能按新 UI 渲染。 */
export function partsOf(message: AgentMessage): AgentMessagePart[] {
  const existing = message.parts ?? [];
  if (existing.length > 0) return existing;
  if (message.role === 'user') {
    return message.content ? [{ type: 'text', step: 0, text: message.content }] : [];
  }
  const parts: AgentMessagePart[] = [];
  parts.push({ type: 'step-start', step: 0 });
  if (message.content) parts.push({ type: 'text', step: 0, text: message.content });
  for (const trace of message.tools ?? []) parts.push({ type: 'tool', step: 0, trace });
  return parts;
}

export function appendDelta(
  parts: AgentMessagePart[],
  type: 'text' | 'reasoning',
  delta: string,
  step: number,
): AgentMessagePart[] {
  const last = parts[parts.length - 1];
  if (last?.type === type && last.step === step) {
    const next = [...parts];
    next[next.length - 1] = { ...last, text: last.text + delta };
    return next;
  }
  return [...parts, { type, step, text: delta }];
}

export function upsertToolPart(
  parts: AgentMessagePart[],
  trace: AgentToolTrace,
  step: number,
): AgentMessagePart[] {
  const index = parts.findIndex((part) => part.type === 'tool' && part.trace.id === trace.id);
  if (index < 0) return [...parts, { type: 'tool', step, trace }];
  const next = [...parts];
  next[index] = { type: 'tool', step, trace };
  return next;
}

export function setStepDuration(
  parts: AgentMessagePart[],
  step: number,
  durationMs: number,
): AgentMessagePart[] {
  return parts.map((part) =>
    part.type === 'step-start' && part.step === step ? { ...part, duration_ms: durationMs } : part,
  );
}

export interface StepGroup {
  step: number;
  /** 该步总耗时（模型推理 + 工具），由服务端在步结束时回填。 */
  durationMs?: number;
  reasoning: string;
  text: string;
  tools: AgentToolTrace[];
}

/** 按 step-start 分组；顺序保持 SDK parts 的到达顺序。 */
export function groupSteps(parts: AgentMessagePart[]): StepGroup[] {
  const groups: StepGroup[] = [];
  let current: StepGroup = { step: 0, reasoning: '', text: '', tools: [] };
  groups.push(current);
  for (const part of parts) {
    if (part.type === 'step-start') {
      if (current.reasoning || current.text || current.tools.length) {
        current = { step: part.step, durationMs: part.duration_ms, reasoning: '', text: '', tools: [] };
        groups.push(current);
      } else {
        current.step = part.step;
        current.durationMs = part.duration_ms;
      }
    } else if (part.type === 'reasoning') {
      current.reasoning += part.text;
    } else if (part.type === 'text') {
      current.text += part.text;
    } else if (part.type === 'tool') {
      current.tools.push(part.trace);
    }
  }
  return groups.filter((group) => group.reasoning || group.text || group.tools.length);
}

/** 最终回答 = 最后一个有正文的 step；这是 SDK 的步骤语义，不做启发式拼接。 */
export function finalStep(groups: StepGroup[]): StepGroup | null {
  for (let i = groups.length - 1; i >= 0; i -= 1) {
    if (groups[i].text.trim()) return groups[i];
  }
  return null;
}
