import { Alert, Badge, Button, Field, IconButton, Label, Select, StatusDot } from '@cbr-maw/design-system';
import { Check, Eye, EyeOff, Plus, RefreshCw, Trash2, Zap } from 'lucide-react';
import type React from 'react';
import { useEffect, useMemo, useState } from 'react';
import {
  formatEndpointPreview,
  type LlmProtocol,
  type LlmProviderEntry,
  PROTOCOL_OPTIONS,
  type ProviderKeyStatus,
} from './types';

interface ProviderEditorProps {
  provider: LlmProviderEntry;
  isDefaultProvider: boolean;
  keyStatus: ProviderKeyStatus;
  onSaveProvider: (patch: LlmProviderEntry & { apiKey?: string; clearKey?: boolean }) => Promise<void>;
  onDeleteProvider: (id: string) => Promise<void>;
  onSetDefault: (providerId: string, modelId: string) => Promise<void>;
  onFetchModels: (input: {
    providerId: string;
    protocol: LlmProtocol;
    baseUrl: string;
    apiKey?: string;
  }) => Promise<{ ok: boolean; models: string[]; error?: string }>;
  onTestModel: (input: {
    providerId: string;
    protocol: LlmProtocol;
    baseUrl: string;
    modelId: string;
    apiKey?: string;
    requiresKey?: boolean;
  }) => Promise<{ ok: boolean; latencyMs: number; model: string; error?: string }>;
}

export const ProviderEditor: React.FC<ProviderEditorProps> = ({
  provider,
  isDefaultProvider,
  keyStatus,
  onSaveProvider,
  onDeleteProvider,
  onSetDefault,
  onFetchModels,
  onTestModel,
}) => {
  const [protocol, setProtocol] = useState<LlmProtocol>(provider.protocol);
  const [baseUrl, setBaseUrl] = useState(provider.baseUrl);
  const [defaultModel, setDefaultModel] = useState(provider.defaultModel);
  const [models, setModels] = useState<string[]>(provider.models);
  const [apiKey, setApiKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [newModelId, setNewModelId] = useState('');
  const [modelFilter, setModelFilter] = useState('');
  const [saving, setSaving] = useState(false);
  const [fetching, setFetching] = useState(false);
  const [testingModel, setTestingModel] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    setProtocol(provider.protocol);
    setBaseUrl(provider.baseUrl);
    setDefaultModel(provider.defaultModel);
    setModels(provider.models);
    setApiKey('');
    setShowKey(false);
    setModelFilter('');
    setFeedback(null);
  }, [provider]);

  const filteredModels = useMemo(() => {
    const q = modelFilter.trim().toLowerCase();
    if (!q) return models;
    return models.filter((m) => m.toLowerCase().includes(q));
  }, [models, modelFilter]);

  const handleSave = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      await onSaveProvider({
        ...provider,
        protocol,
        baseUrl: baseUrl.trim(),
        defaultModel: defaultModel.trim(),
        models,
        apiKey: apiKey.trim() || undefined,
      });
      setApiKey('');
      setFeedback({ ok: true, text: '已保存' });
    } finally {
      setSaving(false);
    }
  };

  const handleClearKey = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      await onSaveProvider({
        ...provider,
        protocol,
        baseUrl: baseUrl.trim(),
        defaultModel: defaultModel.trim(),
        models,
        clearKey: true,
      });
      setApiKey('');
      setFeedback({ ok: true, text: '已清除本地密钥' });
    } finally {
      setSaving(false);
    }
  };

  const handleFetch = async () => {
    setFetching(true);
    setFeedback(null);
    try {
      const res = await onFetchModels({
        providerId: provider.id,
        protocol,
        baseUrl: baseUrl.trim(),
        apiKey: apiKey.trim() || undefined,
      });
      if (!res.ok) {
        setFeedback({ ok: false, text: res.error ?? '拉取模型列表失败' });
        return;
      }
      const merged = Array.from(new Set([...models, ...res.models]));
      setModels(merged);
      await onSaveProvider({
        ...provider,
        protocol,
        baseUrl: baseUrl.trim(),
        defaultModel: defaultModel.trim(),
        models: merged,
        apiKey: apiKey.trim() || undefined,
      });
      setFeedback({ ok: true, text: `已获取 ${res.models.length} 个模型` });
    } finally {
      setFetching(false);
    }
  };

  const handleTest = async (targetModelId: string) => {
    setTestingModel(targetModelId);
    setFeedback(null);
    try {
      if (apiKey.trim()) {
        await onSaveProvider({
          ...provider,
          protocol,
          baseUrl: baseUrl.trim(),
          defaultModel: defaultModel.trim(),
          models,
          apiKey: apiKey.trim(),
        });
        setApiKey('');
      }
      const res = await onTestModel({
        providerId: provider.id,
        protocol,
        baseUrl: baseUrl.trim(),
        modelId: targetModelId,
        apiKey: apiKey.trim() || undefined,
        requiresKey: provider.requiresKey,
      });
      setFeedback({
        ok: res.ok,
        text: res.ok ? `已连通（${res.model}，${res.latencyMs}ms）` : (res.error ?? '连通测试失败'),
      });
    } finally {
      setTestingModel(null);
    }
  };

  const handleAddModel = () => {
    const id = newModelId.trim();
    if (!id) return;
    if (!models.includes(id)) {
      setModels([id, ...models]);
    }
    setNewModelId('');
  };

  const protocolLabel = PROTOCOL_OPTIONS.find((p) => p.value === protocol)?.label ?? protocol;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-5 text-left">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
        <div className="flex min-w-0 items-center gap-2">
          <h2 className="truncate text-subtitle font-semibold text-[var(--text-primary)]">{provider.name}</h2>
          <Badge tone="neutral" pill={false}>
            {protocolLabel}
          </Badge>
          <StatusDot
            tone={!provider.requiresKey || keyStatus.configured ? 'ok' : 'neutral'}
            label={!provider.requiresKey ? '免密钥' : keyStatus.configured ? '已配置' : '待配置'}
          />
        </div>
        <div className="flex items-center gap-1.5">
          {isDefaultProvider ? (
            <Badge tone="ok" pill={false}>
              当前默认
            </Badge>
          ) : (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void onSetDefault(provider.id, defaultModel)}
            >
              设为默认
            </Button>
          )}
          {!provider.builtin ? (
            <IconButton
              label="删除自定义平台"
              tone="danger"
              onClick={() => void onDeleteProvider(provider.id)}
            >
              <Trash2 className="size-3.5" strokeWidth={1.7} />
            </IconButton>
          ) : null}
        </div>
      </header>

      <div className="@container mt-4 space-y-3.5">
        <div className="grid grid-cols-1 gap-3 @lg:grid-cols-[170px_minmax(0,1fr)]">
          <div>
            <Label className="mb-1">协议类型</Label>
            <Select
              value={protocol}
              onValueChange={(v) => setProtocol(v as LlmProtocol)}
              ariaLabel="协议类型"
              options={PROTOCOL_OPTIONS}
              disabled={provider.builtin}
              className="w-full"
            />
          </div>
          <div>
            <Label htmlFor={`base-url-${provider.id}`} className="mb-1">
              API 地址
            </Label>
            <Field
              id={`base-url-${provider.id}`}
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              className="h-8 font-mono-code text-dense"
            />
            <p className="mt-1 truncate font-mono-code text-meta text-[var(--text-tertiary)]">
              {formatEndpointPreview(protocol, baseUrl, defaultModel)}
            </p>
          </div>
        </div>

        <div>
          <div className="mb-1 flex items-center justify-between gap-2">
            <Label htmlFor={`api-key-${provider.id}`}>
              API 密钥
              {keyStatus.maskedKey ? (
                <span className="ml-2 font-mono-code text-meta text-[var(--ok-ink)]">
                  已保存 {keyStatus.maskedKey}
                </span>
              ) : null}
            </Label>
            {keyStatus.maskedKey ? (
              <Button variant="ghost" size="sm" onClick={() => void handleClearKey()} disabled={saving}>
                清除密钥
              </Button>
            ) : null}
          </div>

          {!provider.requiresKey ? (
            <Alert tone="neutral" className="mb-2">
              本地服务无需密钥；若开启了鉴权，在下方填写即可。
            </Alert>
          ) : null}

          <div className="flex items-center gap-1.5">
            <div className="relative flex-1">
              <Field
                id={`api-key-${provider.id}`}
                type={showKey ? 'text' : 'password'}
                autoComplete="off"
                spellCheck={false}
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder={keyStatus.maskedKey ? '输入新密钥以替换' : 'sk-…'}
                className="h-8 pr-9 font-mono-code text-dense"
              />
              <button
                type="button"
                aria-label={showKey ? '隐藏密钥' : '显示密钥'}
                onClick={() => setShowKey((v) => !v)}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
              >
                {showKey ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
              </button>
            </div>
            <Button variant="secondary" size="sm" onClick={() => void handleSave()} loading={saving}>
              保存配置
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => void handleTest(defaultModel)}
              loading={testingModel === defaultModel}
            >
              <Zap className="size-3.5" strokeWidth={1.8} />
              测试连通
            </Button>
          </div>
        </div>

        {feedback ? <Alert tone={feedback.ok ? 'ok' : 'danger'}>{feedback.text}</Alert> : null}

        <section className="border-t border-[var(--border-subtle)] pt-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-dense font-medium text-[var(--text-primary)]">
              可用模型（{models.length}）
            </span>
            <div className="flex items-center gap-1.5">
              {models.length > 6 ? (
                <Field
                  value={modelFilter}
                  onChange={(e) => setModelFilter(e.target.value)}
                  placeholder="筛选模型…"
                  aria-label="筛选模型"
                  className="h-7 w-36 text-meta"
                />
              ) : null}
              <Button variant="secondary" size="sm" onClick={() => void handleFetch()} loading={fetching}>
                <RefreshCw className={`size-3 ${fetching ? 'animate-spin' : ''}`} strokeWidth={1.7} />
                拉取模型
              </Button>
            </div>
          </div>

          <div className="mt-2.5 flex items-center gap-1.5">
            <Field
              value={newModelId}
              onChange={(e) => setNewModelId(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddModel();
                }
              }}
              placeholder="输入模型 ID…"
              aria-label="手动添加模型 ID"
              className="h-8 font-mono-code text-dense"
            />
            <Button variant="secondary" size="sm" onClick={handleAddModel}>
              <Plus className="size-3.5" strokeWidth={1.7} />
              添加
            </Button>
          </div>

          <div className="mt-2.5 max-h-[196px] space-y-1 overflow-y-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] p-1.5">
            {filteredModels.map((m) => {
              const isDefaultModel = m === defaultModel;
              return (
                <div
                  key={m}
                  className="flex items-center justify-between gap-2 rounded-md px-2 py-1.5 hover:bg-[var(--surface-elevated)]"
                >
                  <span className="min-w-0 truncate font-mono-code text-dense text-[var(--text-primary)]">
                    {m}
                  </span>
                  <div className="flex shrink-0 items-center gap-1">
                    {isDefaultModel ? (
                      <Badge tone="info" pill={false}>
                        <Check className="size-3" strokeWidth={2} />
                        默认
                      </Badge>
                    ) : (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setDefaultModel(m);
                          void onSetDefault(provider.id, m);
                        }}
                      >
                        设为默认
                      </Button>
                    )}
                    <IconButton
                      label={`测速 ${m}`}
                      onClick={() => void handleTest(m)}
                      disabled={testingModel !== null}
                    >
                      <Zap
                        className={`size-3.5 ${testingModel === m ? 'animate-pulse text-[var(--info-ink)]' : ''}`}
                        strokeWidth={1.7}
                      />
                    </IconButton>
                    {models.length > 1 ? (
                      <IconButton
                        label={`移除 ${m}`}
                        tone="danger"
                        onClick={() => setModels(models.filter((item) => item !== m))}
                      >
                        <Trash2 className="size-3" strokeWidth={1.7} />
                      </IconButton>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
};
