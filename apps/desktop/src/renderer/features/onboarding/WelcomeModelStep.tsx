import { Badge, Field, IconButton, Select, StatusDot } from '@cbr-maw/design-system';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2, Eye, EyeOff, KeyRound, RefreshCw } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import type React from 'react';
import { useEffect, useState } from 'react';
import { orpcClient } from '../../lib/orpc';
import { ProviderIcon } from '../models/ProviderIcon';
import { type LlmProtocol, PROTOCOL_OPTIONS, type RegistryResponse } from '../models/types';

interface WelcomeModelStepProps {
  formId: string;
  onVerifyingChange: (v: boolean) => void;
  onComplete: () => void;
}

const FEATURED_IDS = ['deepseek', 'openai', 'anthropic', 'google', 'qwen', 'ollama'] as const;
const CUSTOM_ID = '__custom__';
const EASE = [0.16, 1, 0.3, 1] as const;

const SHORT_NAME: Record<string, string> = {
  deepseek: 'DeepSeek',
  openai: 'OpenAI',
  anthropic: 'Claude',
  google: 'Gemini',
  qwen: '通义千问',
  ollama: 'Ollama',
};

export const WelcomeModelStep: React.FC<WelcomeModelStepProps> = ({
  formId,
  onVerifyingChange,
  onComplete,
}) => {
  const reduce = useReducedMotion();
  const queryClient = useQueryClient();
  const { data } = useQuery({
    queryKey: ['llm-registry'],
    queryFn: () => orpcClient.system.llmRegistryGet() as Promise<RegistryResponse>,
  });

  const registry = data?.registry;
  const keyStatus = data?.providerKeyStatus ?? {};

  const [providerId, setProviderId] = useState('deepseek');
  const [protocol, setProtocol] = useState<LlmProtocol>('openai-compatible');
  const [baseUrl, setBaseUrl] = useState('https://api.deepseek.com/v1');
  const [modelId, setModelId] = useState('deepseek-chat');
  const [apiKey, setApiKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [fetchedModels, setFetchedModels] = useState<string[]>([]);
  const [fetching, setFetching] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (!registry) return;
    setProviderId(registry.activeProviderId);
    const active = registry.providers.find((p) => p.id === registry.activeProviderId);
    if (active) {
      setProtocol(active.protocol);
      setBaseUrl(active.baseUrl);
      setModelId(registry.activeModelId || active.defaultModel);
    }
  }, [registry]);

  const isCustom = providerId === CUSTOM_ID;
  const selectedProvider = isCustom ? undefined : registry?.providers.find((p) => p.id === providerId);
  const requiresKey = isCustom ? true : (selectedProvider?.requiresKey ?? true);
  const hasSavedKey = !isCustom && Boolean(keyStatus[providerId]?.configured);

  const extraProviders = (registry?.providers ?? []).filter(
    (p) => !FEATURED_IDS.includes(p.id as (typeof FEATURED_IDS)[number]),
  );

  const selectProvider = (nextId: string) => {
    setProviderId(nextId);
    setApiKey('');
    setFeedback(null);
    setFetchedModels([]);
    if (nextId === CUSTOM_ID) {
      setProtocol('openai-compatible');
      setBaseUrl('');
      setModelId('');
      return;
    }
    const found = registry?.providers.find((p) => p.id === nextId);
    if (found) {
      setProtocol(found.protocol);
      setBaseUrl(found.baseUrl);
      setModelId(found.defaultModel);
    }
  };

  const handleFetchModels = async () => {
    if (!baseUrl.trim()) {
      setFeedback({ ok: false, text: '请先填写 API 地址' });
      return;
    }
    if (requiresKey && !apiKey.trim() && !hasSavedKey) {
      setFeedback({ ok: false, text: '请先输入 API 密钥，再拉取模型列表' });
      return;
    }
    setFetching(true);
    setFeedback(null);
    try {
      const res = await orpcClient.system.llmFetchModels({
        providerId: isCustom ? undefined : providerId,
        protocol,
        baseUrl: baseUrl.trim(),
        apiKey: apiKey.trim() || undefined,
      });
      if (!res.ok) {
        setFeedback({ ok: false, text: res.error ?? '拉取模型失败' });
        return;
      }
      if (res.models.length === 0) {
        setFeedback({ ok: false, text: '接口未返回模型列表' });
        return;
      }
      setFetchedModels(res.models.slice(0, 8));
      if (!res.models.includes(modelId)) {
        setModelId(res.models[0]);
      }
    } catch (err) {
      setFeedback({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setFetching(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (requiresKey && !apiKey.trim() && !hasSavedKey) {
      setFeedback({ ok: false, text: '请输入 API 密钥，或点右下角「稍后配置」。' });
      return;
    }

    if (isCustom && !/^https?:\/\/.+/.test(baseUrl.trim())) {
      setFeedback({ ok: false, text: '请输入以 http:// 或 https:// 开头的地址' });
      return;
    }
    if (!modelId.trim()) {
      setFeedback({ ok: false, text: '请先选择模型' });
      return;
    }

    onVerifyingChange(true);
    try {
      const targetId = isCustom ? `custom_${Date.now().toString(36)}` : providerId;
      let targetName = selectedProvider?.name ?? targetId;
      if (isCustom) {
        try {
          targetName = new URL(baseUrl.trim()).host || '自定义网关';
        } catch {
          targetName = '自定义网关';
        }
      }
      const existingModels = selectedProvider?.models ?? [];
      const nextModels = existingModels.includes(modelId.trim())
        ? existingModels
        : [modelId.trim(), ...existingModels];

      await orpcClient.system.llmProviderSave({
        id: targetId,
        name: targetName,
        protocol,
        baseUrl: baseUrl.trim(),
        defaultModel: modelId.trim(),
        models: nextModels,
        enabled: true,
        requiresKey,
        builtin: selectedProvider?.builtin ?? false,
        apiKey: apiKey.trim() || undefined,
      });

      if (registry) {
        await orpcClient.system.llmRoutingSave({
          activeProviderId: targetId,
          activeModelId: modelId.trim(),
          lockModels: registry.lockModels,
          slots: registry.slots,
        });
      }

      const res = await orpcClient.system.llmTestModel({
        providerId: targetId,
        protocol,
        baseUrl: baseUrl.trim(),
        modelId: modelId.trim(),
        apiKey: apiKey.trim() || undefined,
        requiresKey,
      });

      await queryClient.invalidateQueries({ queryKey: ['llm-registry'] });
      await queryClient.invalidateQueries({ queryKey: ['init-status'] });

      if (res.ok) {
        setFeedback({ ok: true, text: `已连通（${res.model}，${res.latencyMs}ms）` });
        window.setTimeout(onComplete, 320);
      } else {
        setFeedback({ ok: false, text: res.error ?? '连通测试失败' });
      }
    } catch (err) {
      setFeedback({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      onVerifyingChange(false);
    }
  };

  const providerOptions = [
    ...FEATURED_IDS.map((id) => ({ value: id, label: SHORT_NAME[id] ?? id })),
    ...extraProviders.map((p) => ({ value: p.id, label: p.name })),
    { value: CUSTOM_ID, label: '自定义网关', hint: '高级' },
  ];

  const modelOptions = Array.from(
    new Set([...(selectedProvider?.models ?? []), ...fetchedModels, ...(modelId ? [modelId] : [])]),
  )
    .filter(Boolean)
    .slice(0, 8)
    .map((m) => ({ value: m, label: m }));

  return (
    <form
      id={formId}
      className="@container w-full text-left"
      onSubmit={(e) => void handleSubmit(e)}
      noValidate
    >
      <div className="mx-auto w-full max-w-[520px] rounded-xl border border-[var(--border-default)] bg-[var(--surface-inset)] p-4">
        <div className="grid grid-cols-1 gap-3 @md:grid-cols-2">
          <div>
            <div className="mb-1.5 text-meta text-[var(--text-tertiary)]">接入平台</div>
            <Select
              value={providerId}
              onValueChange={selectProvider}
              ariaLabel="选择接入平台"
              className="h-10 w-full justify-between"
              icon={<ProviderIcon providerId={isCustom ? 'custom' : providerId} className="size-3.5" />}
              options={providerOptions}
            />
          </div>
          <div>
            <div className="mb-1.5 text-meta text-[var(--text-tertiary)]">模型</div>
            <div className="flex items-center gap-1.5">
              <Select
                value={modelId}
                onValueChange={setModelId}
                ariaLabel="选择模型"
                placeholder={isCustom && modelOptions.length === 0 ? '先拉取模型' : '选择模型'}
                className="h-10 min-w-0 flex-1 justify-between"
                options={modelOptions}
              />
              <IconButton
                label="拉取模型列表"
                size="md"
                onClick={() => void handleFetchModels()}
                disabled={fetching}
                className="size-9"
              >
                <RefreshCw className={`size-3.5 ${fetching ? 'animate-spin' : ''}`} strokeWidth={1.7} />
              </IconButton>
            </div>
          </div>
        </div>

        {/* 自定义网关字段：仅在选中时优雅展开 */}
        <AnimatePresence initial={false}>
          {isCustom ? (
            <motion.div
              key="custom-fields"
              initial={reduce ? { opacity: 0 } : { height: 0, opacity: 0 }}
              animate={reduce ? { opacity: 1 } : { height: 'auto', opacity: 1 }}
              exit={reduce ? { opacity: 0 } : { height: 0, opacity: 0 }}
              transition={{ duration: 0.35, ease: EASE }}
              className="overflow-hidden"
            >
              <div className="grid grid-cols-1 gap-3 pt-3 @md:grid-cols-[1fr_auto]">
                <Field
                  id="welcome-custom-url"
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                  placeholder="API 地址（https://…）"
                  className="h-10 font-mono-code text-dense"
                />
                <div className="flex h-10 items-center gap-1 rounded-md border border-[var(--border-default)] bg-[var(--surface-base)] p-0.5">
                  {PROTOCOL_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setProtocol(opt.value)}
                      className={`rounded-sm px-2 py-1 text-meta transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] ${
                        protocol === opt.value
                          ? 'bg-[var(--accent-primary)] font-medium text-[var(--accent-ink)]'
                          : 'text-[var(--text-tertiary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {opt.value === 'openai-compatible'
                        ? 'OpenAI'
                        : opt.value === 'anthropic'
                          ? 'Anthropic'
                          : 'Google'}
                    </button>
                  ))}
                </div>
              </div>
            </motion.div>
          ) : null}
        </AnimatePresence>

        <div className="mt-3">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-meta text-[var(--text-tertiary)]">API 密钥</span>
            {hasSavedKey ? <StatusDot tone="ok" label="已保存" /> : null}
          </div>
          {requiresKey ? (
            <div className="relative">
              <KeyRound
                className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-[var(--text-tertiary)]"
                strokeWidth={1.6}
              />
              <Field
                id="welcome-api-key"
                type={showKey ? 'text' : 'password'}
                autoComplete="off"
                spellCheck={false}
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder={hasSavedKey ? '已保存密钥，留空直接验证' : 'API 密钥（sk-…）'}
                className="h-10 pl-9 pr-9 font-mono-code text-dense"
              />
              <button
                type="button"
                aria-label={showKey ? '隐藏密钥' : '显示密钥'}
                onClick={() => setShowKey((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
              >
                {showKey ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
              </button>
            </div>
          ) : (
            <div className="flex h-10 items-center justify-between rounded-md border border-[var(--border-default)] bg-[var(--surface-base)] px-3 text-dense text-[var(--text-secondary)]">
              本地服务
              <Badge tone="ok" pill={false}>
                免密钥运行
              </Badge>
            </div>
          )}
        </div>

        {/* 固定高度状态槽位，避免错误/成功提示出现时撑开页面 */}
        <div className="mt-3 flex h-5 items-center text-meta" role="status" aria-live="polite">
          {feedback ? (
            <span
              className={`inline-flex items-center gap-1.5 truncate ${
                feedback.ok ? 'text-[var(--ok-ink)]' : 'text-[var(--danger-ink)]'
              }`}
            >
              {feedback.ok ? (
                <CheckCircle2 className="size-3.5 shrink-0" strokeWidth={1.8} />
              ) : (
                <AlertCircle className="size-3.5 shrink-0" strokeWidth={1.8} />
              )}
              <span className="truncate">{feedback.text}</span>
            </span>
          ) : null}
        </div>
      </div>
    </form>
  );
};
