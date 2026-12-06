import { Button, Dialog, DialogContent, DialogHiddenTitle, Kbd } from '@cbr-maw/design-system';
import { useQuery } from '@tanstack/react-query';
import { Check, CircleDot } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import type React from 'react';
import { useEffect, useState } from 'react';
import { WindowControls } from '../../components/WindowControls';
import { desktopBridge } from '../../lib/desktop';
import { useSetSpace } from '../../lib/nav';
import { orpcClient } from '../../lib/orpc';
import { useUiStore } from '../../store/ui';
import { ModelRegistryWorkbench } from '../models/ModelRegistryWorkbench';
import type { RegistryResponse } from '../models/types';
import { WelcomeStepAppearance } from './WelcomeStepAppearance';
import { WelcomeStepOverview } from './WelcomeStepOverview';
import { type StartMode, WelcomeStepReady } from './WelcomeStepReady';

type StepId = 'welcome' | 'appearance' | 'key' | 'branch';

const STEPS: ReadonlyArray<{ id: StepId; code: string; label: string; title: string; subtitle: string }> = [
  { id: 'welcome', code: '01', label: '概览', title: '', subtitle: '' },
  {
    id: 'appearance',
    code: '02',
    label: '外观',
    title: '外观与配色',
    subtitle: '',
  },
  {
    id: 'key',
    code: '03',
    label: '模型',
    title: '接入模型',
    subtitle: '配置任意平台密钥，或按研判环节分别指定模型。',
  },
  {
    id: 'branch',
    code: '04',
    label: '就绪',
    title: '准备就绪',
    subtitle: '',
  },
];

const EASE = [0.16, 1, 0.3, 1] as const;

export const WelcomeOverlay: React.FC = () => {
  const reduce = useReducedMotion();
  const {
    welcomeOpen,
    themePreference,
    setThemePreference,
    colorConvention,
    setColorConvention,
    completeOnboarding,
  } = useUiStore();
  const setSpace = useSetSpace();

  const [step, setStep] = useState<StepId>('welcome');
  const [startMode, setStartMode] = useState<StartMode>('checklist');

  const isMac = desktopBridge()?.platform === 'darwin';
  const stepIndex = STEPS.findIndex((s) => s.id === step);
  const currentMeta = STEPS[stepIndex] ?? STEPS[0];

  const {
    data: status,
    isFetching: statusFetching,
    refetch: refetchStatus,
  } = useQuery({
    queryKey: ['init-status'],
    queryFn: () => orpcClient.system.initStatus(),
    enabled: welcomeOpen,
  });

  const { data: registryRes } = useQuery({
    queryKey: ['llm-registry'],
    queryFn: () => orpcClient.system.llmRegistryGet() as Promise<RegistryResponse>,
    enabled: welcomeOpen,
  });

  useEffect(() => {
    if (!welcomeOpen) {
      setStep('welcome');
    }
  }, [welcomeOpen]);

  const finishOnboarding = () => {
    completeOnboarding({ mode: startMode });
    setSpace('situation');
  };

  const goNext = () => {
    if (step === 'welcome') setStep('appearance');
    else if (step === 'appearance') setStep('key');
    else if (step === 'key') setStep('branch');
    else finishOnboarding();
  };

  const goPrev = () => {
    if (step === 'appearance') setStep('welcome');
    else if (step === 'key') setStep('appearance');
    else if (step === 'branch') setStep('key');
  };

  useEffect(() => {
    if (!welcomeOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inEditable = Boolean(
        target?.closest('input, textarea, select, [role="dialog"]:not([aria-label="首次启动配置"])'),
      );
      if (inEditable) return;

      if (step === 'appearance') {
        if (e.key === '1') setThemePreference('dark');
        else if (e.key === '2') setThemePreference('light');
        else if (e.key === '3') setThemePreference('system');
      }

      if (e.key === 'Enter' && !target?.closest('button')) {
        e.preventDefault();
        goNext();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  if (!welcomeOpen) return null;

  const primaryLabel = step === 'welcome' ? '开始配置' : step === 'branch' ? '进入工作台' : '继续';

  return (
    <Dialog open={welcomeOpen}>
      <DialogContent
        variant="fullscreen"
        dismissible={false}
        ariaLabel="首次启动配置"
        className="flex flex-col overflow-hidden bg-[var(--surface-sunken)]"
      >
        <DialogHiddenTitle>首次启动配置</DialogHiddenTitle>

        {/* 顶部固定步进导航栏 */}
        <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-[var(--border-subtle)] bg-[var(--surface-base)] px-4 [-webkit-app-region:drag]">
          <div className={`flex items-center gap-2 ${isMac ? 'pl-20' : ''}`}>
            <span className="inline-flex size-5 items-center justify-center rounded-[5px] bg-[var(--accent-primary)]">
              <CircleDot className="size-3 text-[var(--accent-ink)]" strokeWidth={2.2} />
            </span>
            <span className="text-body font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
              CBR-MAW
            </span>
          </div>

          <nav
            aria-label="配置步骤"
            className="hidden items-center gap-1.5 [-webkit-app-region:no-drag] sm:flex"
          >
            {STEPS.map((s, idx) => {
              const active = s.id === step;
              const passed = idx < stepIndex;
              return (
                <div key={s.id} className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setStep(s.id)}
                    aria-current={active ? 'step' : undefined}
                    className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-dense transition-colors duration-[var(--dur-fast)] ${
                      active
                        ? 'bg-[var(--surface-elevated)] font-medium text-[var(--text-primary)]'
                        : passed
                          ? 'text-[var(--text-secondary)] hover:bg-[var(--surface-inset)] hover:text-[var(--text-primary)]'
                          : 'text-[var(--text-tertiary)] hover:bg-[var(--surface-inset)] hover:text-[var(--text-secondary)]'
                    }`}
                  >
                    <span
                      className={`inline-flex size-4 items-center justify-center rounded-full font-mono-code text-meta ${
                        active
                          ? 'bg-[var(--accent-primary)] text-[var(--accent-ink)]'
                          : passed
                            ? 'bg-[var(--ok-tint)] text-[var(--ok-ink)]'
                            : 'border border-[var(--border-default)] text-[var(--text-tertiary)]'
                      }`}
                    >
                      {passed ? <Check className="size-2.5" strokeWidth={2.4} /> : idx + 1}
                    </span>
                    <span>{s.label}</span>
                  </button>
                  {idx < STEPS.length - 1 ? (
                    <span aria-hidden className="h-px w-4 bg-[var(--border-subtle)]" />
                  ) : null}
                </div>
              );
            })}
          </nav>

          <div className="flex items-center [-webkit-app-region:no-drag]">
            <WindowControls />
          </div>
        </header>

        {/* 中部自适应全画布 */}
        <div className="min-h-0 flex-1 overflow-y-auto bg-[var(--surface-sunken)] bg-grid-hairline">
          <div className="mx-auto flex min-h-full w-full max-w-[1160px] flex-col justify-center px-6 py-7 lg:px-8">
            <AnimatePresence mode="wait">
              <motion.div
                key={step}
                initial={reduce ? { opacity: 0 } : { opacity: 0, y: 6 }}
                animate={reduce ? { opacity: 1 } : { opacity: 1, y: 0 }}
                exit={reduce ? { opacity: 0 } : { opacity: 0, y: -4 }}
                transition={{ duration: 0.18, ease: EASE }}
                className="w-full"
              >
                {currentMeta.title ? (
                  <div className="mb-5 text-left">
                    <h1 className="text-title font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
                      {currentMeta.title}
                    </h1>
                    {currentMeta.subtitle ? (
                      <p className="mt-1 text-dense text-[var(--text-tertiary)]">{currentMeta.subtitle}</p>
                    ) : null}
                  </div>
                ) : null}

                {step === 'welcome' ? (
                  <WelcomeStepOverview
                    status={status}
                    isFetching={statusFetching}
                    onRefreshStatus={() => void refetchStatus()}
                  />
                ) : null}

                {step === 'appearance' ? (
                  <WelcomeStepAppearance
                    themePreference={themePreference}
                    onSelectTheme={setThemePreference}
                    colorConvention={colorConvention}
                    onSelectConvention={setColorConvention}
                  />
                ) : null}

                {step === 'key' ? (
                  <div className="h-[min(560px,calc(100dvh-230px))] min-h-[420px]">
                    <ModelRegistryWorkbench />
                  </div>
                ) : null}

                {step === 'branch' ? (
                  <WelcomeStepReady
                    themePreference={themePreference}
                    colorConvention={colorConvention}
                    llmConfigured={Boolean(status?.llm_configured)}
                    llmProvider={status?.llm_provider}
                    llmModel={status?.llm_model}
                    lockModels={registryRes?.registry.lockModels}
                    obsCount={status?.workspace_obs_count ?? 0}
                    seriesCount={status?.workspace_series_count ?? 0}
                    startMode={startMode}
                    onSelectStartMode={setStartMode}
                    onJumpStep={(target) => setStep(target)}
                  />
                ) : null}
              </motion.div>
            </AnimatePresence>
          </div>
        </div>

        {/* 底部固定操作栏 */}
        <footer className="flex h-16 shrink-0 items-center justify-between gap-4 border-t border-[var(--border-subtle)] bg-[var(--surface-base)] px-6 lg:px-8">
          <div className="flex items-center gap-3">
            {step !== 'welcome' ? (
              <Button variant="ghost" size="md" onClick={goPrev}>
                上一步
              </Button>
            ) : null}
            <span className="hidden items-center gap-1.5 text-meta text-[var(--text-tertiary)] sm:inline-flex">
              <Kbd>Enter</Kbd>
              继续
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            {step === 'key' ? (
              <Button variant="ghost" size="md" onClick={() => setStep('branch')}>
                暂不配置
              </Button>
            ) : null}
            <Button variant="primary" size="lg" onClick={goNext}>
              {primaryLabel}
            </Button>
          </div>
        </footer>
      </DialogContent>
    </Dialog>
  );
};
