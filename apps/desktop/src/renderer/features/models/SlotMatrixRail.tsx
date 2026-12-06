import { Badge, Button, Select, Switch } from '@cbr-maw/design-system';
import type React from 'react';
import { useMemo } from 'react';
import { type LlmRegistryState, type ModelSlot, SLOT_META } from './types';

interface SlotMatrixRailProps {
  registry: LlmRegistryState;
  saving: boolean;
  onUpdateRouting: (patch: {
    activeProviderId: string;
    activeModelId: string;
    lockModels: boolean;
    slots: LlmRegistryState['slots'];
  }) => Promise<void>;
}

export const SlotMatrixRail: React.FC<SlotMatrixRailProps> = ({ registry, saving, onUpdateRouting }) => {
  const modelOptions = useMemo(() => {
    const out: Array<{ value: string; label: string; hint: string }> = [];
    for (const p of registry.providers) {
      if (!p.enabled) continue;
      for (const m of p.models) {
        out.push({
          value: `${p.id}::${m}`,
          label: m,
          hint: p.name,
        });
      }
    }
    return out;
  }, [registry.providers]);

  const activeValue = `${registry.activeProviderId}::${registry.activeModelId}`;

  const handleToggleLock = (checked: boolean) => {
    void onUpdateRouting({
      activeProviderId: registry.activeProviderId,
      activeModelId: registry.activeModelId,
      lockModels: checked,
      slots: registry.slots,
    });
  };

  const handleApplyAllDefault = () => {
    const def = { providerId: registry.activeProviderId, modelId: registry.activeModelId };
    void onUpdateRouting({
      activeProviderId: registry.activeProviderId,
      activeModelId: registry.activeModelId,
      lockModels: false,
      slots: {
        long_context_causal: def,
        strict_tool_call: def,
        multimodal_fast: def,
        reflection: def,
      },
    });
  };

  const handleSlotChange = (slot: ModelSlot, combined: string) => {
    const sep = combined.indexOf('::');
    if (sep <= 0) return;
    const providerId = combined.slice(0, sep);
    const modelId = combined.slice(sep + 2);
    void onUpdateRouting({
      activeProviderId: registry.activeProviderId,
      activeModelId: registry.activeModelId,
      lockModels: registry.lockModels,
      slots: {
        ...registry.slots,
        [slot]: { providerId, modelId },
      },
    });
  };

  return (
    <aside className="flex min-h-0 flex-col border-t border-[var(--border-subtle)] bg-[var(--surface-base)] p-4 text-left @2xl:col-span-2 @4xl:col-span-1 @4xl:border-l @4xl:border-t-0">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-dense font-semibold text-[var(--text-primary)]">按环节指定模型</h3>
        <Badge tone={registry.lockModels ? 'neutral' : 'info'} pill={false}>
          {registry.lockModels ? '已统一' : '自定义'}
        </Badge>
      </div>

      <div className="mt-3 flex items-center justify-between gap-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 py-2.5">
        <div className="min-w-0">
          <div className="text-dense font-medium text-[var(--text-primary)]">所有环节共用同一模型</div>
          <div className="text-meta text-[var(--text-tertiary)]">关闭后可分别指定</div>
        </div>
        <Switch
          checked={registry.lockModels}
          onCheckedChange={handleToggleLock}
          label="所有环节共用同一模型"
          disabled={saving}
        />
      </div>

      {!registry.lockModels ? (
        <div className="mt-2 flex justify-end">
          <Button variant="ghost" size="sm" onClick={handleApplyAllDefault} disabled={saving}>
            全部设为默认
          </Button>
        </div>
      ) : null}

      <div className="mt-3 min-h-0 flex-1 space-y-2.5 overflow-y-auto">
        {SLOT_META.map((slot) => {
          const current = registry.slots[slot.id];
          const val = registry.lockModels
            ? activeValue
            : `${current?.providerId ?? registry.activeProviderId}::${current?.modelId ?? registry.activeModelId}`;

          return (
            <div
              key={slot.id}
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] p-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-dense font-medium text-[var(--text-primary)]">{slot.label}</span>
                {registry.lockModels ? (
                  <span className="text-meta text-[var(--text-tertiary)]">同默认</span>
                ) : null}
              </div>
              <p className="mt-0.5 text-meta text-[var(--text-tertiary)]">{slot.hint}</p>
              <div className="mt-2">
                <Select
                  value={val}
                  onValueChange={(next) => handleSlotChange(slot.id, next)}
                  ariaLabel={`${slot.label}模型`}
                  size="sm"
                  disabled={registry.lockModels || saving}
                  options={modelOptions}
                  className="w-full font-mono-code"
                />
              </div>
            </div>
          );
        })}
      </div>
    </aside>
  );
};
