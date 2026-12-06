import type { LlmProtocol, LlmProviderEntry, LlmRegistryState, ModelSlot } from '@cbr-maw/core';

export type { LlmProtocol, LlmProviderEntry, LlmRegistryState, ModelSlot };

export interface ProviderKeyStatus {
  configured: boolean;
  maskedKey: string | null;
}

export interface RegistryResponse {
  registry: LlmRegistryState;
  providerKeyStatus: Record<string, ProviderKeyStatus>;
}

export const PROTOCOL_OPTIONS: ReadonlyArray<{ value: LlmProtocol; label: string; hint?: string }> = [
  { value: 'openai-compatible', label: 'OpenAI 兼容', hint: '/chat/completions' },
  { value: 'anthropic', label: 'Anthropic 原生', hint: '/messages' },
  { value: 'google', label: 'Google 原生', hint: 'generateContent' },
];

export const SLOT_META: ReadonlyArray<{
  id: ModelSlot;
  label: string;
  hint: string;
}> = [
  { id: 'long_context_causal', label: '深度研判', hint: '协同研判与深度问答' },
  { id: 'strict_tool_call', label: '工具取数', hint: '量化内核取数与证据检索' },
  { id: 'multimodal_fast', label: '快速摘要', hint: '短文本摘要与提问建议' },
  { id: 'reflection', label: '复盘校准', hint: '策略验证与历史复盘' },
];

export function formatEndpointPreview(protocol: LlmProtocol, baseUrl: string, modelId?: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  if (!trimmed) return '—';
  if (protocol === 'anthropic') return `${trimmed}/messages`;
  if (protocol === 'google') {
    return `${trimmed}/models/${modelId || '{model}'}:generateContent`;
  }
  const base = /\/(v1|v2|v3|v4|openai|compatible-mode\/v1)$/.test(trimmed) ? trimmed : `${trimmed}/v1`;
  return `${base}/chat/completions`;
}
