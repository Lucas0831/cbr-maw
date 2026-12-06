import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type { LanguageModel } from 'ai';
import { generateText, streamText } from 'ai';
import type { SecretStore } from '../secrets/secret-store.js';

export type ModelSlot = 'long_context_causal' | 'strict_tool_call' | 'multimodal_fast' | 'reflection';

/**
 * 结构化研判输出的默认 token 上限。
 * 单个主体的 JSON 含 headline / action_rationale / 多条 claims，2000 token 会在
 * 输出结论前截断（表现为“耗尽 token 预算”或“不是合法 JSON”）。
 * 与 configs/roles.json::max_tokens_per_agent 保持一致。
 */
export const DEFAULT_JSON_MAX_TOKENS = 16000;

export interface LlmPreset {
  id: string;
  label: string;
  baseUrl: string;
  defaultModel: string;
}

export const LLM_PRESETS: LlmPreset[] = [
  {
    id: 'deepseek',
    label: 'DeepSeek（默认推荐）',
    baseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
  },
  {
    id: 'openai',
    label: 'OpenAI 兼容接口',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
  },
  {
    id: 'qwen',
    label: '通义千问 DashScope',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    defaultModel: 'qwen-plus',
  },
  {
    id: 'glm',
    label: '智谱 GLM',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    defaultModel: 'glm-4-plus',
  },
  {
    id: 'siliconflow',
    label: 'SiliconFlow',
    baseUrl: 'https://api.siliconflow.cn/v1',
    defaultModel: 'deepseek-ai/DeepSeek-V3',
  },
  {
    id: 'custom',
    label: '自定义 OpenAI 兼容网关',
    baseUrl: 'http://127.0.0.1:11434/v1',
    defaultModel: 'qwen2.5:14b',
  },
];

export class LlmFailure extends Error {
  constructor(
    public readonly code:
      | 'missingKey'
      | 'unauthorized'
      | 'timeout'
      | 'rateLimited'
      | 'invalidOutput'
      | 'truncated'
      | 'unavailable',
    message: string,
    public readonly retryable = false,
  ) {
    super(message);
    this.name = 'LlmFailure';
  }
}

export interface SlotRouterConfig {
  provider: string;
  baseUrl: string;
  model: string;
  lockModels: boolean;
  slotOverrides?: Partial<Record<ModelSlot, { baseUrl?: string; model?: string }>>;
}

export class SlotRouter {
  constructor(
    private readonly secrets: SecretStore,
    private config: SlotRouterConfig,
  ) {}

  updateConfig(next: Partial<SlotRouterConfig>): void {
    this.config = { ...this.config, ...next };
  }

  getConfig(): SlotRouterConfig {
    return this.config;
  }

  /** 供 ACI / ToolLoopAgent 复用同一套槽位解析与密钥读取。 */
  async resolveLanguageModel(
    slot: ModelSlot,
  ): Promise<{ model: LanguageModel; modelId: string; baseUrl: string }> {
    const { model, modelId, baseUrl } = await this.resolveModel(slot);
    return { model, modelId, baseUrl };
  }

  private async resolveModel(slot: ModelSlot) {
    const apiKey = (await this.secrets.get('DEEPSEEK_API_KEY')) ?? (await this.secrets.get('CBR_API_KEY'));
    if (!apiKey) {
      throw new LlmFailure(
        'missingKey',
        '未配置模型 API 密钥。请前往「设置」填入密钥后重试（零 Mock 模式不提供虚拟结论）。',
      );
    }
    const override = !this.config.lockModels ? this.config.slotOverrides?.[slot] : undefined;
    const baseUrl = override?.baseUrl || process.env.DEEPSEEK_BASE_URL || this.config.baseUrl;
    const normalizedBase =
      baseUrl.endsWith('/v1') || baseUrl.includes('/v4') ? baseUrl : `${baseUrl.replace(/\/$/, '')}/v1`;
    const modelId = override?.model || process.env.DEEPSEEK_MODEL || this.config.model;

    const provider = createOpenAICompatible({
      name: this.config.provider || 'deepseek',
      baseURL: normalizedBase,
      apiKey,
    });
    return { model: provider(modelId), modelId, baseUrl: normalizedBase };
  }

  async testConnection(): Promise<{ ok: boolean; latencyMs: number; model: string; error?: string }> {
    const started = Date.now();
    try {
      const { model, modelId } = await this.resolveModel('strict_tool_call');
      await generateText({
        model,
        prompt: '请仅回复 OK',
        maxOutputTokens: 8,
        temperature: 0,
      });
      return { ok: true, latencyMs: Date.now() - started, model: modelId };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { ok: false, latencyMs: Date.now() - started, model: this.config.model, error: msg };
    }
  }

  async generateJson(params: { slot: ModelSlot; system: string; user: string; maxTokens?: number }): Promise<{
    json: Record<string, unknown>;
    promptTokens: number;
    completionTokens: number;
    latencyMs: number;
  }> {
    const started = Date.now();
    const { model } = await this.resolveModel(params.slot);
    try {
      const res = await generateText({
        model,
        system: params.system,
        prompt: params.user,
        temperature: 0,
        maxOutputTokens: params.maxTokens ?? DEFAULT_JSON_MAX_TOKENS,
      });

      if (res.finishReason === 'length' && !res.text.trim()) {
        throw new LlmFailure('truncated', '模型在输出结论前耗尽 token 预算，请在设置中提高单次生成上限。');
      }

      const stripped = stripJsonFence(res.text);
      let parsed: unknown;
      try {
        parsed = JSON.parse(stripped);
      } catch {
        throw new LlmFailure('invalidOutput', '模型输出不是合法 JSON，已按零 Mock 规范拒收。');
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new LlmFailure('invalidOutput', '模型输出不是 JSON 对象。');
      }
      return {
        json: parsed as Record<string, unknown>,
        promptTokens: res.usage?.inputTokens ?? 0,
        completionTokens: res.usage?.outputTokens ?? 0,
        latencyMs: Date.now() - started,
      };
    } catch (err) {
      if (err instanceof LlmFailure) throw err;
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('401') || msg.includes('403')) {
        throw new LlmFailure('unauthorized', 'API 密钥无效或无权限，请检查密钥设置。');
      }
      if (msg.includes('429')) {
        throw new LlmFailure('rateLimited', '模型接口触发限流，请稍后重试。', true);
      }
      throw new LlmFailure('unavailable', `模型调用失败：${msg}`, true);
    }
  }

  /**
   * 流式结构化生成：最终仍返回完整 JSON，但过程中把自然语言字段
   * （headline / action_rationale / claims[].text）的增量交给调用方。
   * 只向外发字段增量，原始 JSON 不外泄；解析失败与 generateJson 同口径拒收。
   */
  async generateJsonStream(params: {
    slot: ModelSlot;
    system: string;
    user: string;
    maxTokens?: number;
    abortSignal?: AbortSignal;
    onFieldDelta?: (ev: { field: 'headline' | 'rationale' | 'claim'; delta: string }) => void;
  }): Promise<{
    json: Record<string, unknown>;
    promptTokens: number;
    completionTokens: number;
    latencyMs: number;
  }> {
    const started = Date.now();
    const { model } = await this.resolveModel(params.slot);
    try {
      const res = streamText({
        model,
        system: params.system,
        prompt: params.user,
        temperature: 0,
        maxOutputTokens: params.maxTokens ?? DEFAULT_JSON_MAX_TOKENS,
        abortSignal: params.abortSignal,
      });
      const emitted = new Map<string, number>();
      let buffer = '';
      for await (const chunk of res.textStream) {
        if (params.abortSignal?.aborted) throw new LlmFailure('timeout', '研判已停止。', false);
        buffer += chunk;
        for (const [key, field] of FIELD_KEYS) {
          const partials = partialStringValues(buffer, key);
          partials.forEach((value, index) => {
            const id = `${key}:${index}`;
            const prev = emitted.get(id) ?? 0;
            if (value.length > prev) {
              params.onFieldDelta?.({ field, delta: value.slice(prev) });
              emitted.set(id, value.length);
            }
          });
        }
      }
      const text = await res.text;
      if (!text.trim()) {
        throw new LlmFailure('truncated', '模型在输出结论前耗尽 token 预算，请在设置中提高单次生成上限。');
      }
      const stripped = stripJsonFence(text);
      let parsed: unknown;
      try {
        parsed = JSON.parse(stripped);
      } catch {
        throw new LlmFailure('invalidOutput', '模型输出不是合法 JSON，已按零 Mock 规范拒收。');
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new LlmFailure('invalidOutput', '模型输出不是 JSON 对象。');
      }
      const usage = await res.usage;
      return {
        json: parsed as Record<string, unknown>,
        promptTokens: usage?.inputTokens ?? 0,
        completionTokens: usage?.outputTokens ?? 0,
        latencyMs: Date.now() - started,
      };
    } catch (err) {
      if (err instanceof LlmFailure) throw err;
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('401') || msg.includes('403')) {
        throw new LlmFailure('unauthorized', 'API 密钥无效或无权限，请检查密钥设置。');
      }
      if (msg.includes('429')) {
        throw new LlmFailure('rateLimited', '模型接口触发限流，请稍后重试。', true);
      }
      throw new LlmFailure('unavailable', `模型调用失败：${msg}`, true);
    }
  }

  async streamChat(params: {
    system: string;
    messages: Array<{ role: 'user' | 'assistant'; content: string }>;
    abortSignal?: AbortSignal;
  }): Promise<ReturnType<typeof streamText>> {
    const { model } = await this.resolveModel('long_context_causal');
    return streamText({
      model,
      system: params.system,
      messages: params.messages,
      temperature: 0.2,
      maxOutputTokens: 2500,
      abortSignal: params.abortSignal,
    });
  }
}

/** 自然语言字段映射：JSON 键 → 前端呈现字段。 */
const FIELD_KEYS: Array<[string, 'headline' | 'rationale' | 'claim']> = [
  ['headline', 'headline'],
  ['action_rationale', 'rationale'],
  ['text', 'claim'],
];

/**
 * 从可能被截断的 JSON 文本中提取某个键的所有字符串值（按出现顺序）。
 * 只做容错扫描，不要求 JSON 合法；未闭合字符串返回已到达的部分。
 */
function partialStringValues(buffer: string, key: string): string[] {
  const out: string[] = [];
  const needle = `"${key}"`;
  let from = 0;
  for (;;) {
    const k = buffer.indexOf(needle, from);
    if (k < 0) break;
    let i = k + needle.length;
    while (i < buffer.length && /\s/.test(buffer[i] ?? '')) i += 1;
    if (buffer[i] !== ':') {
      from = k + needle.length;
      continue;
    }
    i += 1;
    while (i < buffer.length && /\s/.test(buffer[i] ?? '')) i += 1;
    if (buffer[i] !== '"') {
      from = k + needle.length;
      continue;
    }
    i += 1;
    let value = '';
    let closed = false;
    while (i < buffer.length) {
      const ch = buffer[i] as string;
      if (ch === '"') {
        closed = true;
        break;
      }
      if (ch === '\\') {
        const next = buffer[i + 1];
        if (next === undefined) break;
        if (next === 'u') {
          const hex = buffer.slice(i + 2, i + 6);
          if (!/^[0-9a-fA-F]{4}$/.test(hex)) break;
          value += String.fromCharCode(Number.parseInt(hex, 16));
          i += 6;
          continue;
        }
        const map: Record<string, string> = { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f' };
        value += map[next] ?? next;
        i += 2;
        continue;
      }
      value += ch;
      i += 1;
    }
    out.push(value);
    if (!closed) break;
    from = i + 1;
  }
  return out;
}

function stripJsonFence(raw: string): string {
  const t = raw.trim();
  if (!t.startsWith('```')) return t;
  const start = t.indexOf('{');
  const end = t.lastIndexOf('}');
  return start >= 0 && end > start ? t.slice(start, end + 1) : t;
}
