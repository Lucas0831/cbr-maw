import { Skeleton } from '@cbr-maw/design-system';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type React from 'react';
import { useEffect, useState } from 'react';
import { orpcClient } from '../../lib/orpc';
import { ProviderEditor } from './ProviderEditor';
import { ProviderRail } from './ProviderRail';
import { SlotMatrixRail } from './SlotMatrixRail';
import type { LlmProtocol, LlmProviderEntry, LlmRegistryState, RegistryResponse } from './types';

export const ModelRegistryWorkbench: React.FC<{ className?: string }> = ({ className = '' }) => {
  const queryClient = useQueryClient();
  const [selectedId, setSelectedId] = useState<string>('');
  const [routingSaving, setRoutingSaving] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ['llm-registry'],
    queryFn: () => orpcClient.system.llmRegistryGet() as Promise<RegistryResponse>,
  });

  useEffect(() => {
    if (!data?.registry) return;
    setSelectedId((prev) => {
      if (prev && data.registry.providers.some((p) => p.id === prev)) return prev;
      return data.registry.activeProviderId;
    });
  }, [data?.registry]);

  const syncRegistry = async (next: RegistryResponse) => {
    queryClient.setQueryData(['llm-registry'], next);
    await queryClient.invalidateQueries({ queryKey: ['init-status'] });
  };

  if (isLoading || !data) {
    return (
      <div className={`@container h-full min-h-0 ${className}`}>
        <div className="grid h-full grid-cols-1 gap-3 rounded-xl border border-[var(--border-default)] bg-[var(--surface-base)] p-4 @2xl:grid-cols-[200px_minmax(0,1fr)] @4xl:grid-cols-[210px_minmax(0,1fr)_280px]">
          <Skeleton className="h-full min-h-[160px]" />
          <Skeleton className="h-full min-h-[240px]" />
          <Skeleton className="h-full min-h-[180px] @2xl:col-span-2 @4xl:col-span-1" />
        </div>
      </div>
    );
  }

  const { registry, providerKeyStatus } = data;
  const selectedProvider =
    registry.providers.find((p) => p.id === selectedId) ??
    registry.providers.find((p) => p.id === registry.activeProviderId) ??
    registry.providers[0];

  const handleSaveProvider = async (patch: LlmProviderEntry & { apiKey?: string; clearKey?: boolean }) => {
    const res = (await orpcClient.system.llmProviderSave(patch)) as RegistryResponse;
    await syncRegistry(res);
  };

  const handleCreateProvider = async (input: {
    name: string;
    protocol: LlmProtocol;
    baseUrl: string;
    defaultModel: string;
    requiresKey: boolean;
  }) => {
    const id = `custom_${Date.now().toString(36)}`;
    const res = (await orpcClient.system.llmProviderSave({
      id,
      name: input.name,
      protocol: input.protocol,
      baseUrl: input.baseUrl,
      defaultModel: input.defaultModel,
      models: [input.defaultModel],
      enabled: true,
      requiresKey: input.requiresKey,
      builtin: false,
    })) as RegistryResponse;
    await syncRegistry(res);
    setSelectedId(id);
  };

  const handleDeleteProvider = async (providerId: string) => {
    const res = (await orpcClient.system.llmProviderDelete({ providerId })) as RegistryResponse;
    await syncRegistry(res);
    setSelectedId(res.registry.activeProviderId);
  };

  const handleSetDefault = async (providerId: string, modelId: string) => {
    setRoutingSaving(true);
    try {
      const res = (await orpcClient.system.llmRoutingSave({
        activeProviderId: providerId,
        activeModelId: modelId,
        lockModels: registry.lockModels,
        slots: registry.slots,
      })) as RegistryResponse;
      await syncRegistry(res);
    } finally {
      setRoutingSaving(false);
    }
  };

  const handleUpdateRouting = async (patch: {
    activeProviderId: string;
    activeModelId: string;
    lockModels: boolean;
    slots: LlmRegistryState['slots'];
  }) => {
    setRoutingSaving(true);
    try {
      const res = (await orpcClient.system.llmRoutingSave(patch)) as RegistryResponse;
      await syncRegistry(res);
    } finally {
      setRoutingSaving(false);
    }
  };

  return (
    <div className={`@container h-full min-h-0 ${className}`}>
      <div className="grid h-full min-h-0 grid-cols-1 overflow-y-auto rounded-xl border border-[var(--border-default)] bg-[var(--surface-base)] @2xl:grid-cols-[200px_minmax(0,1fr)] @4xl:grid-cols-[210px_minmax(0,1fr)_280px] @4xl:overflow-hidden">
        <ProviderRail
          providers={registry.providers}
          selectedId={selectedProvider.id}
          activeProviderId={registry.activeProviderId}
          keyStatus={providerKeyStatus}
          onSelect={setSelectedId}
          onCreateProvider={handleCreateProvider}
        />
        <ProviderEditor
          provider={selectedProvider}
          isDefaultProvider={selectedProvider.id === registry.activeProviderId}
          keyStatus={providerKeyStatus[selectedProvider.id] ?? { configured: false, maskedKey: null }}
          onSaveProvider={handleSaveProvider}
          onDeleteProvider={handleDeleteProvider}
          onSetDefault={handleSetDefault}
          onFetchModels={(input) => orpcClient.system.llmFetchModels(input)}
          onTestModel={(input) => orpcClient.system.llmTestModel(input)}
        />
        <SlotMatrixRail registry={registry} saving={routingSaving} onUpdateRouting={handleUpdateRouting} />
      </div>
    </div>
  );
};
