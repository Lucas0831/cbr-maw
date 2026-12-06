import type { MarketColorConvention } from '@cbr-maw/contracts';
import { Button, Dialog, DialogContent, DialogHiddenTitle, Kbd } from '@cbr-maw/design-system';
import { Check, CircleDot, Monitor, Moon, Sun } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import type React from 'react';
import { useEffect, useState } from 'react';
import { WindowControls } from '../../components/WindowControls';
import { useSetSpace } from '../../lib/nav';
import { type ThemePreference, useUiStore } from '../../store/ui';
import { WelcomeModelStep } from './WelcomeModelStep';

type StepId = 'welcome' | 'appearance' | 'model';

const STEPS: ReadonlyArray<{ id: StepId; label: string }> = [
  { id: 'welcome', label: '欢迎' },
  { id: 'appearance', label: '外观' },
  { id: 'model', label: '接入模型' },
];

const THEME_OPTIONS: ReadonlyArray<{
  id: ThemePreference;
  label: string;
  keyHint: string;
  icon: React.FC<{ className?: string; strokeWidth?: number }>;
}> = [
  { id: 'dark', label: '暗色', keyHint: '1', icon: Moon },
  { id: 'light', label: '浅色', keyHint: '2', icon: Sun },
  { id: 'system', label: '跟随系统', keyHint: '3', icon: Monitor },
];

const CONVENTION_OPTIONS: ReadonlyArray<{
  value: MarketColorConvention;
  label: string;
  upClass: string;
  downClass: string;
}> = [
  { value: 'cn', label: '红涨绿跌', upClass: 'text-[var(--danger-ink)]', downClass: 'text-[var(--ok-ink)]' },
  {
    value: 'intl',
    label: '绿涨红跌',
    upClass: 'text-[var(--ok-ink)]',
    downClass: 'text-[var(--danger-ink)]',
  },
  {
    value: 'mono',
    label: '单色',
    upClass: 'text-[var(--text-secondary)]',
    downClass: 'text-[var(--text-tertiary)]',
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

  useEffect(() => {
    if (!welcomeOpen) setStep('welcome');
  }, [welcomeOpen]);

  const finishOnboarding = () => {
    completeOnboarding({ mode: 'checklist' });
    setSpace('situation');
  };

  useEffect(() => {
    if (!welcomeOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('input, textarea, select')) return;

      if (step === 'appearance') {
        if (e.key === '1') setThemePreference('dark');
        else if (e.key === '2') setThemePreference('light');
        else if (e.key === '3') setThemePreference('system');
      }

      if (e.key === 'Enter' && !target?.closest('button')) {
        if (step === 'welcome') {
          e.preventDefault();
          setStep('appearance');
        } else if (step === 'appearance') {
          e.preventDefault();
          setStep('model');
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [welcomeOpen, step, setThemePreference]);

  if (!welcomeOpen) return null;

  return (
    <Dialog open={welcomeOpen}>
      <DialogContent
        variant="fullscreen"
        dismissible={false}
        ariaLabel="首次启动配置"
        className="bg-[var(--surface-base)]"
      >
        <DialogHiddenTitle>首次启动配置</DialogHiddenTitle>

        <div className="flex min-h-full flex-col items-center justify-center px-6 py-12">
          <div className="flex w-full max-w-[440px] flex-col items-center text-center">
            <div className="flex items-center gap-2">
              <span className="inline-flex size-5 items-center justify-center rounded-[5px] bg-[var(--accent-primary)]">
                <CircleDot className="size-3 text-[var(--accent-ink)]" strokeWidth={2.2} />
              </span>
              <span className="text-body font-semibold tracking-[-0.01em] text-[var(--text-primary)]">
                CBR-MAW
              </span>
            </div>

            <AnimatePresence mode="wait">
              <motion.div
                key={step}
                initial={reduce ? { opacity: 0 } : { opacity: 0, y: 6 }}
                animate={reduce ? { opacity: 1 } : { opacity: 1, y: 0 }}
                exit={reduce ? { opacity: 0 } : { opacity: 0, y: -4 }}
                transition={{ duration: 0.16, ease: EASE }}
                className="flex w-full flex-col items-center"
              >
                {step === 'welcome' ? (
                  <>
                    <h1 className="mt-8 text-display font-semibold leading-[1.18] tracking-[-0.025em] text-balance text-[var(--text-primary)]">
                      跨境金融风险
                      <br />
                      <span className="text-[var(--text-tertiary)]">看清每天的变化</span>
                    </h1>
                    <Button
                      variant="primary"
                      size="lg"
                      className="mt-10 w-full max-w-[220px]"
                      onClick={() => setStep('appearance')}
                    >
                      开始配置
                    </Button>
                  </>
                ) : null}

                {step === 'appearance' ? (
                  <>
                    <h1 className="mt-7 text-title font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
                      选择外观
                    </h1>

                    <fieldset
                      aria-label="外观主题"
                      className="m-0 mt-7 grid w-full grid-cols-3 gap-2.5 border-0 p-0"
                    >
                      {THEME_OPTIONS.map((opt) => {
                        const selected = themePreference === opt.id;
                        const Icon = opt.icon;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            aria-pressed={selected}
                            onClick={() => setThemePreference(opt.id)}
                            className={`flex flex-col items-start gap-2.5 rounded-lg border p-3 text-left transition-[border-color,background-color] duration-[var(--dur-fast)] ${
                              selected
                                ? 'border-[var(--accent-primary)] bg-[var(--surface-elevated)] ring-1 ring-[var(--accent-primary)]'
                                : 'border-[var(--border-default)] bg-[var(--surface-inset)] hover:border-[var(--border-strong)]'
                            }`}
                          >
                            <div className="flex w-full items-center justify-between">
                              <Icon className="size-4 text-[var(--text-secondary)]" strokeWidth={1.6} />
                              {selected ? (
                                <Check className="size-3.5 text-[var(--text-primary)]" strokeWidth={2.2} />
                              ) : (
                                <Kbd>{opt.keyHint}</Kbd>
                              )}
                            </div>
                            <span className="text-dense font-medium text-[var(--text-primary)]">
                              {opt.label}
                            </span>
                          </button>
                        );
                      })}
                    </fieldset>

                    <div className="mt-5 w-full text-left">
                      <span className="text-meta text-[var(--text-tertiary)]">涨跌配色</span>
                      <fieldset
                        aria-label="涨跌配色"
                        className="m-0 mt-1.5 grid grid-cols-3 gap-1 rounded-lg border border-[var(--border-default)] bg-[var(--surface-inset)] p-1"
                      >
                        {CONVENTION_OPTIONS.map((opt) => {
                          const selected = colorConvention === opt.value;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              aria-pressed={selected}
                              onClick={() => setColorConvention(opt.value)}
                              className={`flex items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-dense transition-colors duration-[var(--dur-fast)] ${
                                selected
                                  ? 'bg-[var(--surface-base)] font-medium text-[var(--text-primary)] shadow-[var(--shadow-e1)]'
                                  : 'text-[var(--text-tertiary)] hover:text-[var(--text-primary)]'
                              }`}
                            >
                              <span>{opt.label}</span>
                              <span className="text-meta" aria-hidden>
                                <span className={opt.upClass}>▲</span>
                                <span className={opt.downClass}>▼</span>
                              </span>
                            </button>
                          );
                        })}
                      </fieldset>
                    </div>

                    <Button
                      variant="primary"
                      size="lg"
                      className="mt-8 w-full max-w-[220px]"
                      onClick={() => setStep('model')}
                    >
                      继续
                    </Button>
                  </>
                ) : null}

                {step === 'model' ? (
                  <>
                    <h1 className="mt-7 text-title font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
                      接入模型
                    </h1>
                    <div className="mt-6 w-full">
                      <WelcomeModelStep onComplete={finishOnboarding} />
                    </div>
                  </>
                ) : null}
              </motion.div>
            </AnimatePresence>

            <nav aria-label="引导步骤" className="mt-10 flex items-center justify-center gap-1">
              {STEPS.map((s, idx) => {
                const active = s.id === step;
                return (
                  <button
                    key={s.id}
                    type="button"
                    aria-label={`第 ${idx + 1} 步：${s.label}`}
                    aria-current={active ? 'step' : undefined}
                    onClick={() => setStep(s.id)}
                    className="inline-flex items-center justify-center rounded-full p-1.5 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--focus-ring)]"
                  >
                    <span
                      aria-hidden
                      className={`block h-1.5 rounded-full transition-[width,background-color] duration-[var(--dur-base)] ease-[var(--ease-out)] ${
                        active
                          ? 'w-6 bg-[var(--accent-primary)]'
                          : 'w-1.5 bg-[var(--border-strong)] hover:bg-[var(--text-tertiary)]'
                      }`}
                    />
                  </button>
                );
              })}
            </nav>
          </div>
        </div>

        <div aria-hidden className="fixed inset-x-0 top-0 h-12 [-webkit-app-region:drag]" />
        <WindowControls className="fixed right-0 top-0 z-50" />
      </DialogContent>
    </Dialog>
  );
};
