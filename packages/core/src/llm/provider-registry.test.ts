import { describe, expect, it, vi } from 'vitest';
import type { SecretStore } from '../secrets/secret-store.js';
import {
  defaultLlmRegistryState,
  mergeRegistryWithBuiltins,
  normalizeOpenAiBaseUrl,
  providerSecretKey,
} from './provider-registry.js';
import { SlotRouter } from './slot-router.js';

function createMemorySecrets(initial: Record<string, string> = {}): SecretStore {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    get: async (k) => map.get(k) ?? null,
    set: async (k, v) => {
      map.set(k, v);
    },
    delete: async (k) => {
      map.delete(k);
    },
  };
}

describe('provider-registry', () => {
  it('normalizes OpenAI-compatible base URLs cleanly', () => {
    expect(normalizeOpenAiBaseUrl('https://api.deepseek.com')).toBe('https://api.deepseek.com/v1');
    expect(normalizeOpenAiBaseUrl('https://api.deepseek.com/v1/')).toBe('https://api.deepseek.com/v1');
    expect(normalizeOpenAiBaseUrl('https://ark.cn-beijing.volces.com/api/v3')).toBe(
      'https://ark.cn-beijing.volces.com/api/v3',
    );
    expect(normalizeOpenAiBaseUrl('https://open.bigmodel.cn/api/paas/v4')).toBe(
      'https://open.bigmodel.cn/api/paas/v4',
    );
    expect(normalizeOpenAiBaseUrl('https://dashscope.aliyuncs.com/compatible-mode/v1')).toBe(
      'https://dashscope.aliyuncs.com/compatible-mode/v1',
    );
  });

  it('derives stable secret keys and preserves custom providers on merge', () => {
    expect(providerSecretKey('deepseek')).toBe('DEEPSEEK_API_KEY');
    expect(providerSecretKey('my-gateway')).toBe('LLM_KEY_MY_GATEWAY');

    const merged = mergeRegistryWithBuiltins({
      activeProviderId: 'custom_gw',
      activeModelId: 'my-model',
      lockModels: false,
      providers: [
        {
          id: 'custom_gw',
          name: '自建网关',
          protocol: 'openai-compatible',
          baseUrl: 'http://localhost:8000/v1',
          defaultModel: 'my-model',
          models: ['my-model'],
          enabled: true,
          requiresKey: false,
          secretKeyName: 'LLM_KEY_CUSTOM_GW',
        },
      ],
    });

    expect(merged.activeProviderId).toBe('custom_gw');
    expect(merged.providers.some((p) => p.id === 'anthropic')).toBe(true);
    expect(merged.providers.some((p) => p.id === 'custom_gw')).toBe(true);
  });

  it('routes slots independently when lockModels is false and persists updates', async () => {
    const secrets = createMemorySecrets({
      DEEPSEEK_API_KEY: 'sk-deepseek',
      LLM_KEY_ANTHROPIC: 'sk-ant',
    });
    const onPersist = vi.fn();
    const initial = defaultLlmRegistryState();
    const router = new SlotRouter(secrets, initial, onPersist);

    router.updateRouting({
      activeProviderId: 'deepseek',
      activeModelId: 'deepseek-chat',
      lockModels: false,
      slots: {
        long_context_causal: { providerId: 'anthropic', modelId: 'claude-sonnet-4-5' },
        strict_tool_call: { providerId: 'deepseek', modelId: 'deepseek-chat' },
        multimodal_fast: { providerId: 'deepseek', modelId: 'deepseek-chat' },
        reflection: { providerId: 'anthropic', modelId: 'claude-opus-4-5' },
      },
    });

    expect(onPersist).toHaveBeenCalledTimes(1);
    const causal = await router.resolveLanguageModel('long_context_causal');
    expect(causal.modelId).toBe('claude-sonnet-4-5');
    const tool = await router.resolveLanguageModel('strict_tool_call');
    expect(tool.modelId).toBe('deepseek-chat');
  });

  it('treats local keyless providers as configured', async () => {
    const secrets = createMemorySecrets();
    const initial = defaultLlmRegistryState();
    initial.activeProviderId = 'ollama';
    initial.activeModelId = 'qwen2.5:14b';
    const router = new SlotRouter(secrets, initial);
    expect(await router.hasConfiguredProvider()).toBe(true);
  });
});
