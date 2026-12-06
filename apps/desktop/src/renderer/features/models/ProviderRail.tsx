import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Field,
  Label,
  Select,
  StatusDot,
} from '@cbr-maw/design-system';
import { zodResolver } from '@hookform/resolvers/zod';
import { Plus, Search } from 'lucide-react';
import type React from 'react';
import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { type LlmProtocol, type LlmProviderEntry, PROTOCOL_OPTIONS, type ProviderKeyStatus } from './types';

const customProviderSchema = z.object({
  name: z.string().trim().min(1, '请输入平台名称'),
  protocol: z.enum(['openai-compatible', 'anthropic', 'google']),
  baseUrl: z
    .string()
    .trim()
    .regex(/^https?:\/\/.+/, '请输入以 http:// 或 https:// 开头的地址'),
  defaultModel: z.string().trim().min(1, '请输入默认模型 ID'),
});

type CustomProviderForm = z.infer<typeof customProviderSchema>;

interface ProviderRailProps {
  providers: LlmProviderEntry[];
  selectedId: string;
  activeProviderId: string;
  keyStatus: Record<string, ProviderKeyStatus>;
  onSelect: (id: string) => void;
  onCreateProvider: (input: {
    name: string;
    protocol: LlmProtocol;
    baseUrl: string;
    defaultModel: string;
    requiresKey: boolean;
  }) => Promise<void>;
}

function monogram(name: string): string {
  const clean = name.trim();
  if (!clean) return 'AI';
  const ascii = clean.match(/[A-Za-z0-9]+/g)?.join('');
  if (ascii && ascii.length >= 2) return ascii.slice(0, 2).toUpperCase();
  return clean.slice(0, 2);
}

export const ProviderRail: React.FC<ProviderRailProps> = ({
  providers,
  selectedId,
  activeProviderId,
  keyStatus,
  onSelect,
  onCreateProvider,
}) => {
  const [query, setQuery] = useState('');
  const [addOpen, setAddOpen] = useState(false);

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<CustomProviderForm>({
    resolver: zodResolver(customProviderSchema),
    defaultValues: {
      name: '',
      protocol: 'openai-compatible',
      baseUrl: 'https://api.openai.com/v1',
      defaultModel: 'gpt-4o-mini',
    },
  });

  const protocolValue = watch('protocol');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return providers;
    return providers.filter((p) => p.name.toLowerCase().includes(q) || p.id.toLowerCase().includes(q));
  }, [providers, query]);

  const handleAdd = handleSubmit(async (values) => {
    await onCreateProvider({
      name: values.name,
      protocol: values.protocol,
      baseUrl: values.baseUrl,
      defaultModel: values.defaultModel,
      requiresKey: !values.baseUrl.includes('127.0.0.1') && !values.baseUrl.includes('localhost'),
    });
    setAddOpen(false);
    reset();
  });

  return (
    <aside className="flex min-h-0 flex-col border-b border-[var(--border-subtle)] bg-[var(--surface-base)] lg:border-b-0 lg:border-r">
      <div className="shrink-0 border-b border-[var(--border-subtle)] p-2.5">
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-[var(--text-tertiary)]"
            strokeWidth={1.6}
          />
          <Field
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索平台…"
            aria-label="搜索模型平台"
            className="h-8 pl-8 text-dense"
          />
        </div>
      </div>

      <div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto p-1.5">
        {filtered.map((p) => {
          const selected = p.id === selectedId;
          const isActive = p.id === activeProviderId;
          const configured = !p.requiresKey || Boolean(keyStatus[p.id]?.configured);
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => onSelect(p.id)}
              aria-current={selected ? 'true' : undefined}
              className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors duration-[var(--dur-fast)] ${
                selected
                  ? 'bg-[var(--surface-elevated)] text-[var(--text-primary)]'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--surface-inset)] hover:text-[var(--text-primary)]'
              }`}
            >
              <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-[5px] border border-[var(--border-default)] bg-[var(--surface-inset)] font-mono-code text-meta text-[var(--text-secondary)]">
                {monogram(p.name)}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5">
                  <span className="truncate text-dense font-medium">{p.name}</span>
                  {isActive ? (
                    <Badge tone="neutral" pill={false} className="shrink-0 px-1 py-0">
                      默认
                    </Badge>
                  ) : null}
                </span>
                <span className="block truncate text-meta text-[var(--text-tertiary)]">
                  {p.models.length} 个模型
                </span>
              </span>
              <StatusDot tone={configured ? 'ok' : 'neutral'} />
            </button>
          );
        })}
      </div>

      <div className="shrink-0 border-t border-[var(--border-subtle)] p-2">
        <Button variant="secondary" size="sm" className="w-full" onClick={() => setAddOpen(true)}>
          <Plus className="size-3.5" strokeWidth={1.7} />
          添加自定义平台
        </Button>
      </div>

      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent ariaLabel="添加自定义模型平台" width="max-w-md" className="p-5">
          <DialogTitle>添加自定义平台</DialogTitle>
          <DialogDescription className="mt-1">接入自建网关或本地模型服务。</DialogDescription>
          <form className="mt-4 space-y-3" onSubmit={(e) => void handleAdd(e)} noValidate>
            <div>
              <Label htmlFor="custom-provider-name" className="mb-1">
                平台名称
              </Label>
              <Field id="custom-provider-name" placeholder="例如：内网网关" {...register('name')} />
              {errors.name ? (
                <p role="alert" className="mt-1 text-meta text-[var(--danger-ink)]">
                  {errors.name.message}
                </p>
              ) : null}
            </div>
            <div>
              <Label className="mb-1">协议类型</Label>
              <Select
                value={protocolValue}
                onValueChange={(v) => setValue('protocol', v as LlmProtocol)}
                ariaLabel="选择协议类型"
                options={PROTOCOL_OPTIONS}
                className="w-full"
              />
            </div>
            <div>
              <Label htmlFor="custom-provider-url" className="mb-1">
                API 地址
              </Label>
              <Field
                id="custom-provider-url"
                placeholder="https://api.example.com/v1"
                className="font-mono-code text-dense"
                {...register('baseUrl')}
              />
              {errors.baseUrl ? (
                <p role="alert" className="mt-1 text-meta text-[var(--danger-ink)]">
                  {errors.baseUrl.message}
                </p>
              ) : null}
            </div>
            <div>
              <Label htmlFor="custom-provider-model" className="mb-1">
                默认模型 ID
              </Label>
              <Field
                id="custom-provider-model"
                placeholder="deepseek-chat"
                className="font-mono-code text-dense"
                {...register('defaultModel')}
              />
              {errors.defaultModel ? (
                <p role="alert" className="mt-1 text-meta text-[var(--danger-ink)]">
                  {errors.defaultModel.message}
                </p>
              ) : null}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="ghost" size="md" onClick={() => setAddOpen(false)}>
                取消
              </Button>
              <Button type="submit" variant="primary" size="md" loading={isSubmitting}>
                添加
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </aside>
  );
};
