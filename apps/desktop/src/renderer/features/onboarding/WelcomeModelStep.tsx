import {
  Badge,
  Button,
  Field,
  Label,
  Popover,
  PopoverContent,
  PopoverTrigger,
  StatusDot,
} from '@cbr-maw/design-system';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  Eye,
  EyeOff,
  KeyRound,
  RefreshCw,
  SlidersHorizontal,
} from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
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
  const [customName, setCustomName] = useState('');
  const [protocol, setProtocol] = useState<LlmProtocol>('openai-compatible');
  const [baseUrl, setBaseUrl] = useState('https://api.deepseek.com/v1');
  const [modelId, setModelId] = useState('deepseek-chat');
  const [apiKey, setApiKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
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
  const isExtraSelected = !isCustom && !FEATURED_IDS.includes(providerId as (typeof FEATURED_IDS)[number]);

  const selectProvider = (nextId: string) => {
    setProviderId(nextId);
    setApiKey('');
    setFeedback(null);
    setFetchedModels([]);
    setMoreOpen(false);
    if (nextId === CUSTOM_ID) {
      setProtocol('openai-compatible');
      setBaseUrl('https://api.openai.com/v1');
      setModelId('gpt-4o-mini');
      setAdvancedOpen(false);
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
      setFetchedModels(res.models.slice(0, 8));
      if (res.models.length > 0 && !res.models.includes(modelId)) {
        setModelId(res.models[0]);
      }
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

    if (isCustom) {
      if (!customName.trim()) {
        setFeedback({ ok: false, text: '请输入网关名称' });
        return;
      }
      if (!/^https?:\/\/.+/.test(baseUrl.trim())) {
        setFeedback({ ok: false, text: '请输入以 http:// 或 https:// 开头的地址' });
        return;
      }
      if (!modelId.trim()) {
        setFeedback({ ok: false, text: '请输入模型 ID' });
        return;
      }
    }

    onVerifyingChange(true);
    try {
      const targetId = isCustom ? `custom_${Date.now().toString(36)}` : providerId;
      const targetName = isCustom ? customName.trim() : (selectedProvider?.name ?? targetId);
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

  const quickModels = Array.from(
    new Set([...(selectedProvider?.models ?? []), ...fetchedModels, modelId].filter(Boolean)),
  ).slice(0, 6);
  const protocolLabel = PROTOCOL_OPTIONS.find((p) => p.value === protocol)?.label ?? protocol;

  return (
    <form id={formId} className="w-full text-left" onSubmit={(e) => void handleSubmit(e)} noValidate>
      {/* 2x4 视觉网关图标矩阵 */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {FEATURED_IDS.map((id) => {
          const p = registry?.providers.find((item) => item.id === id);
          const selected = providerId === id;
          const configured = p ? !p.requiresKey || Boolean(keyStatus[id]?.configured) : false;
          return (
            <button
              key={id}
              type="button"
              onClick={() => selectProvider(id)}
              aria-pressed={selected}
              className={`relative flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-[border-color,background-color] duration-[var(--dur-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] ${
                selected
                  ? 'border-[var(--accent-primary)] bg-[var(--surface-elevated)]'
                  : 'border-[var(--border-default)] bg-[var(--surface-inset)] hover:border-[var(--border-strong)]'
              }`}
            >
              {selected && !reduce ? (
                <motion.span
                  layoutId="welcome-gateway-ring"
                  aria-hidden
                  transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                  className="pointer-events-none absolute inset-0 rounded-xl ring-1 ring-inset ring-[var(--accent-primary)]"
                />
              ) : null}
              <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-md border border-[var(--border-default)] bg-[var(--surface-base)] text-[var(--text-primary)]">
                <ProviderIcon providerId={id} className="size-4" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-dense font-medium text-[var(--text-primary)]">
                  {SHORT_NAME[id] ?? id}
                </span>
                {id === 'ollama' ? (
                  <span className="block text-meta text-[var(--text-tertiary)]">免密钥</span>
                ) : null}
              </span>
              {configured ? (
                <span className="size-1.5 shrink-0 rounded-full bg-[var(--ok-solid)]" aria-hidden />
              ) : null}
            </button>
          );
        })}

        {/* 第 7 格：更多平台 */}
        <Popover open={moreOpen} onOpenChange={setMoreOpen}>
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-pressed={isExtraSelected}
              className={`relative flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-[border-color,background-color] duration-[var(--dur-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] ${
                isExtraSelected
                  ? 'border-[var(--accent-primary)] bg-[var(--surface-elevated)]'
                  : 'border-[var(--border-default)] bg-[var(--surface-inset)] hover:border-[var(--border-strong)]'
              }`}
            >
              {isExtraSelected && !reduce ? (
                <motion.span
                  layoutId="welcome-gateway-ring"
                  aria-hidden
                  transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                  className="pointer-events-none absolute inset-0 rounded-xl ring-1 ring-inset ring-[var(--accent-primary)]"
                />
              ) : null}
              <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-md border border-[var(--border-default)] bg-[var(--surface-base)] text-[var(--text-primary)]">
                <ProviderIcon providerId={isExtraSelected ? providerId : 'openrouter'} className="size-4" />
              </span>
              <span className="min-w-0 flex-1 truncate text-dense font-medium text-[var(--text-primary)]">
                {isExtraSelected ? (selectedProvider?.name ?? providerId) : '更多平台'}
              </span>
              <ChevronDown className="size-3.5 shrink-0 text-[var(--text-tertiary)]" strokeWidth={1.7} />
            </button>
          </PopoverTrigger>
          <PopoverContent side="bottom" align="end" className="w-60 p-1.5">
            {extraProviders.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => selectProvider(p.id)}
                className={`flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-dense transition-colors ${
                  providerId === p.id
                    ? 'bg-[var(--surface-elevated)] font-medium text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]'
                }`}
              >
                <ProviderIcon providerId={p.id} className="size-3.5 shrink-0" />
                <span className="min-w-0 flex-1 truncate">{p.name}</span>
                {!p.requiresKey || keyStatus[p.id]?.configured ? (
                  <span className="size-1.5 rounded-full bg-[var(--ok-solid)]" />
                ) : null}
              </button>
            ))}
          </PopoverContent>
        </Popover>

        {/* 第 8 格：自定义网关 */}
        <button
          type="button"
          onClick={() => selectProvider(CUSTOM_ID)}
          aria-pressed={isCustom}
          className={`relative flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-[border-color,background-color] duration-[var(--dur-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] ${
            isCustom
              ? 'border-[var(--accent-primary)] bg-[var(--surface-elevated)]'
              : 'border-[var(--border-default)] bg-[var(--surface-inset)] hover:border-[var(--border-strong)]'
          }`}
        >
          {isCustom && !reduce ? (
            <motion.span
              layoutId="welcome-gateway-ring"
              aria-hidden
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="pointer-events-none absolute inset-0 rounded-xl ring-1 ring-inset ring-[var(--accent-primary)]"
            />
          ) : null}
          <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-md border border-[var(--border-default)] bg-[var(--surface-base)] text-[var(--text-primary)]">
            <ProviderIcon providerId="custom" className="size-4" />
          </span>
          <span className="min-w-0 flex-1 truncate text-dense font-medium text-[var(--text-primary)]">
            自定义网关
          </span>
        </button>
      </div>

      {/* 统一连接卡片 */}
      <div className="mt-4 rounded-xl border border-[var(--border-default)] bg-[var(--surface-inset)] p-4">
        <div className="flex items-center justify-between gap-2 pb-3">
          <div className="flex min-w-0 items-center gap-2">
            <ProviderIcon
              providerId={isCustom ? 'custom' : providerId}
              className="size-4 text-[var(--text-primary)]"
            />
            <span className="truncate text-dense font-semibold text-[var(--text-primary)]">
              {isCustom ? '自定义网关' : (selectedProvider?.name ?? providerId)}
            </span>
            <Badge tone="neutral" pill={false}>
              {protocolLabel}
            </Badge>
            {hasSavedKey ? <StatusDot tone="ok" label="已保存" /> : null}
          </div>
          {!isCustom ? (
            <Button variant="ghost" size="sm" onClick={() => setAdvancedOpen((v) => !v)}>
              <SlidersHorizontal className="size-3.5" strokeWidth={1.6} />
              {advancedOpen ? '收起' : '高级'}
            </Button>
          ) : null}
        </div>

        {isCustom ? (
          <div className="space-y-2.5">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-[1fr_auto]">
              <div>
                <Label htmlFor="welcome-custom-name" className="mb-1">
                  名称
                </Label>
                <Field
                  id="welcome-custom-name"
                  value={customName}
                  onChange={(e) => setCustomName(e.target.value)}
                  placeholder="例如：内网网关"
                  className="h-8 text-dense"
                />
              </div>
              <div>
                <Label className="mb-1">协议</Label>
                <div className="flex h-8 items-center gap-1 rounded-md border border-[var(--border-default)] bg-[var(--surface-base)] p-0.5">
                  {PROTOCOL_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setProtocol(opt.value)}
                      className={`rounded-sm px-2 py-1 text-meta transition-colors ${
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
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div>
                <Label htmlFor="welcome-custom-url" className="mb-1">
                  API 地址
                </Label>
                <Field
                  id="welcome-custom-url"
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                  className="h-8 font-mono-code text-dense"
                />
              </div>
              <div>
                <Label htmlFor="welcome-custom-model" className="mb-1">
                  模型 ID
                </Label>
                <Field
                  id="welcome-custom-model"
                  value={modelId}
                  onChange={(e) => setModelId(e.target.value)}
                  className="h-8 font-mono-code text-dense"
                />
              </div>
            </div>

            <div className="relative">
              <Field
                type={showKey ? 'text' : 'password'}
                autoComplete="off"
                spellCheck={false}
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder="API 密钥（选填）"
                className="h-8 pr-8 font-mono-code text-dense"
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
          </div>
        ) : (
          <div className="space-y-3">
            {advancedOpen ? (
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div>
                  <Label htmlFor="welcome-adv-url" className="mb-1">
                    API 地址
                  </Label>
                  <Field
                    id="welcome-adv-url"
                    value={baseUrl}
                    onChange={(e) => setBaseUrl(e.target.value)}
                    className="h-8 font-mono-code text-dense"
                  />
                </div>
                <div>
                  <Label htmlFor="welcome-adv-model" className="mb-1">
                    模型 ID
                  </Label>
                  <Field
                    id="welcome-adv-model"
                    value={modelId}
                    onChange={(e) => setModelId(e.target.value)}
                    className="h-8 font-mono-code text-dense"
                  />
                </div>
              </div>
            ) : null}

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
                  placeholder={hasSavedKey ? '已保存密钥，留空直接验证' : '输入 API 密钥（sk-…）'}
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
              <div className="flex items-center justify-between rounded-md border border-[var(--border-subtle)] bg-[var(--surface-base)] px-3 py-2 text-dense">
                <span className="truncate font-mono-code text-meta text-[var(--text-secondary)]">
                  {baseUrl}
                </span>
                <Badge tone="ok" pill={false}>
                  免密钥运行
                </Badge>
              </div>
            )}

            <div className="flex items-center gap-1.5 overflow-x-auto">
              <span className="shrink-0 text-meta text-[var(--text-tertiary)]">模型</span>
              {quickModels.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setModelId(m)}
                  className={`shrink-0 rounded-md border px-2 py-0.5 font-mono-code text-meta transition-colors ${
                    m === modelId
                      ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--accent-ink)]'
                      : 'border-[var(--border-default)] bg-[var(--surface-base)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {m}
                </button>
              ))}
              <Button
                variant="ghost"
                size="sm"
                className="ml-auto shrink-0"
                onClick={() => void handleFetchModels()}
                loading={fetching}
              >
                <RefreshCw className={`size-3 ${fetching ? 'animate-spin' : ''}`} strokeWidth={1.7} />
                拉取
              </Button>
            </div>
          </div>
        )}

        {/* 固定高度状态槽位，避免错误/成功提示出现时撑开页面 */}
        <div className="mt-2.5 flex h-5 items-center text-meta" role="status" aria-live="polite">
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
