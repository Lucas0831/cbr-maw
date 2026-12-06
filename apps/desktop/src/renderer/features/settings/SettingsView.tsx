import {
  Alert,
  Badge,
  Button,
  Field,
  Label,
  Select,
  Spinner,
  StatusDot,
  Surface,
} from '@cbr-maw/design-system';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery } from '@tanstack/react-query';
import {
  CheckCircle2,
  ChevronRight,
  Compass,
  Database,
  KeyRound,
  Palette,
  Settings2,
  Sparkles,
  Stethoscope,
} from 'lucide-react';
import type React from 'react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { useSetSpace } from '../../lib/nav';
import { orpcClient } from '../../lib/orpc';
import { useUiStore } from '../../store/ui';
import { MonitorSettings } from './MonitorSettings';

type Section = 'preferences' | 'model' | 'data' | 'arena' | 'advanced';

const SECTIONS: Array<{ id: Section; label: string; hint: string; icon: React.ReactNode }> = [
  {
    id: 'preferences',
    label: '偏好',
    hint: '主题与显示约定',
    icon: <Palette className="size-4" strokeWidth={1.6} />,
  },
  {
    id: 'model',
    label: '模型与密钥',
    hint: '连接、密钥与连通性',
    icon: <KeyRound className="size-4" strokeWidth={1.6} />,
  },
  {
    id: 'data',
    label: '数据与采集',
    hint: '巡检节奏与告警',
    icon: <Database className="size-4" strokeWidth={1.6} />,
  },
  {
    id: 'arena',
    label: '演练场',
    hint: '历史危机关卡',
    icon: <Compass className="size-4" strokeWidth={1.6} />,
  },
  {
    id: 'advanced',
    label: '高级',
    hint: '诊断与本地状态',
    icon: <Settings2 className="size-4" strokeWidth={1.6} />,
  },
];

const Row: React.FC<{ label: string; hint?: React.ReactNode; children: React.ReactNode }> = ({
  label,
  hint,
  children,
}) => (
  <div className="flex items-center justify-between gap-4 border-t border-[var(--border-subtle)] py-2.5 first:border-t-0">
    <div className="min-w-0">
      <div className="text-dense font-medium text-[var(--text-primary)]">{label}</div>
      {hint ? (
        <div className="mt-0.5 text-meta leading-relaxed text-pretty text-[var(--text-tertiary)]">{hint}</div>
      ) : null}
    </div>
    <div className="shrink-0">{children}</div>
  </div>
);

const SectionHeader: React.FC<{ title: string; description?: string; action?: React.ReactNode }> = ({
  title,
  description,
  action,
}) => (
  <header className="mb-3 flex items-start justify-between gap-3">
    <div className="min-w-0">
      <h2 className="text-subtitle font-semibold tracking-[-0.01em] text-[var(--text-primary)]">{title}</h2>
      {description ? (
        <p className="mt-0.5 max-w-[62ch] text-dense leading-relaxed text-pretty text-[var(--text-tertiary)]">
          {description}
        </p>
      ) : null}
    </div>
    {action ? <div className="shrink-0">{action}</div> : null}
  </header>
);

export const SettingsView: React.FC = () => {
  const { theme, toggleTheme, colorConvention, setColorConvention, startTutorial } = useUiStore();
  const setSpace = useSetSpace();
  const [section, setSection] = useState<Section>('preferences');
  const [statusMsg, setStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const { data: status, refetch } = useQuery({
    queryKey: ['init-status'],
    queryFn: () => orpcClient.system.initStatus(),
  });
  const { data: campaigns = [] } = useQuery({
    queryKey: ['campaigns'],
    queryFn: () => orpcClient.campaigns.list(),
    enabled: section === 'arena',
  });

  const settingsKeySchema = z.object({ apiKey: z.string() });
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<{ apiKey: string }>({
    resolver: zodResolver(settingsKeySchema),
    defaultValues: { apiKey: '' },
  });

  const onSubmitKey = handleSubmit(async ({ apiKey }) => {
    setStatusMsg(null);
    const res = await orpcClient.system.verifyKey({ apiKey: apiKey.trim() || undefined });
    setStatusMsg({
      ok: res.ok,
      text: res.ok ? `密钥校验通过 · ${res.model} · ${res.latencyMs}ms` : (res.error ?? '校验失败'),
    });
    if (res.ok) reset();
    await refetch();
  });

  const startChapter = () => {
    setSpace('situation');
    startTutorial();
  };

  return (
    <div className="flex h-full overflow-hidden">
      <aside className="flex w-[204px] shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--surface-base)]">
        <div className="shrink-0 px-4 pb-3 pt-5">
          <h1 className="text-title font-semibold tracking-[-0.01em] text-[var(--text-primary)]">设置</h1>
        </div>
        <nav aria-label="设置分区" className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
          {SECTIONS.map((s) => {
            const active = section === s.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setSection(s.id)}
                aria-current={active ? 'page' : undefined}
                className={`flex w-full items-start gap-2.5 rounded-md px-2.5 py-2 text-left transition-colors duration-[var(--dur-fast)] ${
                  active
                    ? 'bg-[var(--surface-elevated)] text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]'
                }`}
              >
                <span className="mt-0.5 shrink-0">{s.icon}</span>
                <span className="min-w-0">
                  <span className="block text-dense font-medium">{s.label}</span>
                  <span className="block truncate text-meta text-[var(--text-tertiary)]">{s.hint}</span>
                </span>
              </button>
            );
          })}
        </nav>
        <div className="shrink-0 border-t border-[var(--border-subtle)] p-2">
          <Button
            variant="ghost"
            size="sm"
            className="w-full justify-start"
            onClick={() => setSpace('doctor')}
          >
            <Stethoscope className="size-3.5" strokeWidth={1.6} />
            打开诊断
            <ChevronRight className="ml-auto size-3" strokeWidth={1.8} />
          </Button>
        </div>
      </aside>

      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
        <div className="max-w-[680px]">
          {section === 'preferences' ? (
            <>
              <SectionHeader title="偏好" />
              <Surface>
                <Row label="外观主题">
                  <Button variant="secondary" size="sm" onClick={toggleTheme}>
                    {theme === 'dark' ? '深色' : '浅色'}
                    <span className="text-meta text-[var(--text-tertiary)]">切换</span>
                  </Button>
                </Row>
                <Row label="涨跌配色" hint="色觉障碍或黑白打印时选单色">
                  <Select
                    value={colorConvention}
                    onValueChange={(v) => setColorConvention(v as typeof colorConvention)}
                    ariaLabel="涨跌配色约定"
                    size="sm"
                    options={[
                      { value: 'cn', label: '红涨绿跌', hint: '中国惯例' },
                      { value: 'intl', label: '绿涨红跌', hint: '国际惯例' },
                      { value: 'mono', label: '单色', hint: '色觉无障碍' },
                    ]}
                  />
                </Row>
                <Row label="新手引导" hint="从态势到研判复核，8 步走一遍">
                  <Button variant="secondary" size="sm" onClick={startChapter}>
                    <Compass className="size-3" strokeWidth={1.6} />
                    重新开始
                  </Button>
                </Row>
              </Surface>
            </>
          ) : null}

          {section === 'model' ? (
            <>
              <SectionHeader
                title="模型与密钥"
                description="密钥加密后只存在本地。"
                action={
                  <StatusDot
                    tone={status?.llm_configured ? 'ok' : 'warn'}
                    label={status?.llm_configured ? '已配置' : '未配置'}
                  />
                }
              />
              <Surface>
                <div className="flex flex-wrap items-center gap-2 text-dense text-[var(--text-secondary)]">
                  <Badge tone="neutral">{status?.llm_provider ?? '未配置'}</Badge>
                  <Badge tone="neutral">{status?.llm_model ?? '未配置'}</Badge>
                  {status?.llm_masked_key ? (
                    <span className="meta font-mono-code">{status.llm_masked_key}</span>
                  ) : null}
                </div>

                <form className="mt-3 space-y-1.5" onSubmit={onSubmitKey} noValidate>
                  <Label htmlFor="api-key" hint="仅存本地，经系统钥匙串加密">
                    API 密钥
                  </Label>
                  <div className="flex gap-1.5">
                    <Field
                      id="api-key"
                      type="password"
                      autoComplete="off"
                      spellCheck={false}
                      placeholder="sk-…"
                      className="font-mono-code"
                      aria-invalid={Boolean(errors.apiKey)}
                      aria-describedby={errors.apiKey ? 'api-key-error' : undefined}
                      {...register('apiKey', {
                        validate: (v) =>
                          v.trim().length === 0 ||
                          /^[A-Za-z0-9_.-]{8,}$/.test(v.trim()) ||
                          '密钥里出现了不该有的字符，或长度不足 8 位',
                      })}
                    />
                    <Button
                      type="submit"
                      variant="primary"
                      size="md"
                      className="shrink-0"
                      loading={isSubmitting}
                    >
                      验证并保存
                    </Button>
                  </div>
                  {errors.apiKey ? (
                    <p id="api-key-error" role="alert" className="text-dense text-[var(--danger-ink)]">
                      {errors.apiKey.message}
                    </p>
                  ) : null}
                </form>

                {statusMsg ? (
                  <Alert
                    tone={statusMsg.ok ? 'ok' : 'danger'}
                    className="mt-2"
                    icon={statusMsg.ok ? <CheckCircle2 className="size-3.5" strokeWidth={1.7} /> : undefined}
                  >
                    {statusMsg.text}
                  </Alert>
                ) : null}
              </Surface>
            </>
          ) : null}

          {section === 'data' ? (
            <>
              <SectionHeader
                title="数据与采集"
                description="巡检节奏、差异阈值与告警通道。"
                action={
                  <Button variant="secondary" size="sm" onClick={() => setSpace('library')}>
                    打开资料库
                  </Button>
                }
              />
              <MonitorSettings />
            </>
          ) : null}

          {section === 'arena' ? (
            <>
              <SectionHeader
                title="演练场"
                description="历史危机演练，不影响正式研判。"
                action={
                  <Button variant="secondary" size="sm" onClick={startChapter}>
                    <Sparkles className="size-3" strokeWidth={1.8} />
                    从第一章开始
                  </Button>
                }
              />
              <div className="space-y-2">
                {campaigns.length === 0 ? (
                  <div className="flex items-center gap-2 text-dense text-[var(--text-tertiary)]">
                    <Spinner />
                    正在读取关卡…
                  </div>
                ) : (
                  campaigns.map((c, index) => (
                    <Surface key={c.id} padding="sm" className="flex items-start gap-3">
                      <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-md bg-[var(--surface-inset)] font-mono-code text-dense text-[var(--text-secondary)]">
                        {String(index + 1).padStart(2, '0')}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-dense font-medium text-[var(--text-primary)]">{c.title}</span>
                          <Badge tone="neutral">{c.difficulty}</Badge>
                          <span className="meta">{c.date}</span>
                        </div>
                        <p className="mt-1 text-dense leading-relaxed text-pretty text-[var(--text-tertiary)]">
                          {c.subtitle || c.narrative}
                        </p>
                      </div>
                      <Button variant="secondary" size="sm" className="shrink-0" onClick={startChapter}>
                        开始
                        <ChevronRight className="size-3" strokeWidth={1.8} />
                      </Button>
                    </Surface>
                  ))
                )}
              </div>
            </>
          ) : null}

          {section === 'advanced' ? (
            <>
              <SectionHeader
                title="高级"
                description="本地引擎与数据目录。"
                action={
                  <Button variant="primary" size="sm" onClick={() => setSpace('doctor')}>
                    <Stethoscope className="size-3" strokeWidth={1.8} />
                    打开诊断
                  </Button>
                }
              />
              <Surface>
                <dl className="grid grid-cols-[9rem_1fr] gap-y-1.5 text-dense">
                  <dt className="text-[var(--text-tertiary)]">内核</dt>
                  <dd className="text-[var(--text-secondary)]">{status?.kernel_ready ? 'ready' : 'down'}</dd>
                  <dt className="text-[var(--text-tertiary)]">采集器</dt>
                  <dd className="text-[var(--text-secondary)]">
                    {status?.collector_ready ? 'ready' : 'down'}
                  </dd>
                  <dt className="text-[var(--text-tertiary)]">向量检索</dt>
                  <dd className="text-[var(--text-secondary)]">{status?.embedding_mode ?? 'unknown'}</dd>
                  <dt className="text-[var(--text-tertiary)]">观测数</dt>
                  <dd className="font-mono-code text-[var(--text-secondary)]">
                    {status?.workspace_obs_count ?? 0}
                  </dd>
                  <dt className="text-[var(--text-tertiary)]">序列数</dt>
                  <dd className="font-mono-code text-[var(--text-secondary)]">
                    {status?.workspace_series_count ?? 0}
                  </dd>
                </dl>
              </Surface>
              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                <Badge tone="neutral">数据目录 ~/.cbr</Badge>
                <Badge tone="neutral">密钥本地加密</Badge>
                <Badge tone="neutral">渲染进程无 Node 权限</Badge>
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
};
