import { Alert, Button, Field, Label, Select, StatusDot } from '@cbr-maw/design-system';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, Eye, EyeOff, RefreshCw } from 'lucide-react';
import type React from 'react';
import { useEffect, useState } from 'react';
import { orpcClient } from '../../lib/orpc';
import { type LlmProtocol, PROTOCOL_OPTIONS, type RegistryResponse } from '../models/types';

interface WelcomeModelStepProps {
  onComplete: () => void;
}

const CUSTOM_ID = '__custom__';

export const WelcomeModelStep: React.FC<WelcomeModelStepProps> = ({ onComplete }) => {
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
  const [fetchedModels, setFetchedModels] = useState<string[]>([]);
  const [fetching, setFetching] = useState(false);
  const [verifying, setVerifying] = useState(false);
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

  const handleSelectProvider = (nextId: string) => {
    setProviderId(nextId);
    setApiKey('');
    setFeedback(null);
    setFetchedModels([]);
    if (nextId === CUSTOM_ID) {
      setProtocol('openai-compatible');
      setBaseUrl('https://api.openai.com/v1');
      setModelId('gpt-4o-mini');
      setAdvancedOpen(true);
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
      setFetchedModels(res.models.slice(0, 12));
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
      setFeedback({ ok: false, text: '请输入 API 密钥，或点下方「稍后配置」。' });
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

    setVerifying(true);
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
      setVerifying(false);
    }
  };

  const providerOptions = [
    ...(registry?.providers ?? []).map((p) => ({
      value: p.id,
      label: p.name,
      hint: p.requiresKey ? undefined : '免密钥',
    })),
    { value: CUSTOM_ID, label: '自定义网关', hint: 'OpenAI / Anthropic / Google' },
  ];

  return (
    <form className="w-full space-y-3.5 text-left" onSubmit={(e) => void handleSubmit(e)} noValidate>
      <div>
        <Label className="mb-1.5">平台</Label>
        <Select
          value={providerId}
          onValueChange={handleSelectProvider}
          ariaLabel="选择模型平台"
          options={providerOptions}
          className="h-10 w-full"
        />
      </div>

      {!requiresKey ? (
        <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 py-2.5 text-dense text-[var(--text-secondary)]">
          本地服务无需密钥，可直接连通。
        </div>
      ) : (
        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <Label htmlFor="welcome-api-key">API 密钥</Label>
            {hasSavedKey ? <StatusDot tone="ok" label="已保存" /> : null}
          </div>
          <div className="relative">
            <Field
              id="welcome-api-key"
              type={showKey ? 'text' : 'password'}
              autoComplete="off"
              spellCheck={false}
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={hasSavedKey ? '已保存，留空继续使用' : 'sk-…'}
              className="h-10 pr-9 font-mono-code text-dense"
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
      )}

      <div>
        <button
          type="button"
          onClick={() => setAdvancedOpen((v) => !v)}
          className="inline-flex items-center gap-1 text-meta text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
        >
          <ChevronDown
            className={`size-3.5 transition-transform duration-[var(--dur-fast)] ${
              advancedOpen ? 'rotate-180' : ''
            }`}
            strokeWidth={1.7}
          />
          自定义地址与模型
        </button>

        {advancedOpen ? (
          <div className="mt-2 space-y-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] p-3">
            {isCustom ? (
              <div className="grid grid-cols-2 gap-2">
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
                  <Select
                    value={protocol}
                    onValueChange={(v) => setProtocol(v as LlmProtocol)}
                    ariaLabel="选择协议"
                    size="sm"
                    options={PROTOCOL_OPTIONS}
                    className="w-full"
                  />
                </div>
              </div>
            ) : null}

            <div>
              <Label htmlFor="welcome-base-url" className="mb-1">
                API 地址
              </Label>
              <Field
                id="welcome-base-url"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                className="h-8 font-mono-code text-dense"
              />
            </div>

            <div>
              <Label htmlFor="welcome-model-id" className="mb-1">
                模型
              </Label>
              <div className="flex items-center gap-1.5">
                <Field
                  id="welcome-model-id"
                  value={modelId}
                  onChange={(e) => setModelId(e.target.value)}
                  className="h-8 font-mono-code text-dense"
                />
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void handleFetchModels()}
                  loading={fetching}
                >
                  <RefreshCw className={`size-3 ${fetching ? 'animate-spin' : ''}`} strokeWidth={1.7} />
                  拉取
                </Button>
              </div>
              {fetchedModels.length > 0 ? (
                <div className="mt-2 flex flex-wrap gap-1">
                  {fetchedModels.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setModelId(m)}
                      className={`rounded-sm border px-1.5 py-0.5 font-mono-code text-meta transition-colors ${
                        m === modelId
                          ? 'border-[var(--accent-primary)] bg-[var(--surface-elevated)] text-[var(--text-primary)]'
                          : 'border-[var(--border-default)] text-[var(--text-tertiary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>

      {feedback ? <Alert tone={feedback.ok ? 'ok' : 'danger'}>{feedback.text}</Alert> : null}

      <div className="flex flex-col items-center gap-2 pt-2">
        <Button
          type="submit"
          variant="primary"
          size="lg"
          loading={verifying}
          className="w-full max-w-[240px]"
        >
          验证并进入
        </Button>
        <Button variant="ghost" size="sm" onClick={onComplete}>
          稍后配置
        </Button>
      </div>
    </form>
  );
};
