import type { MarketColorConvention } from '@cbr-maw/contracts';
import { Badge, formatSignedChange, Kbd } from '@cbr-maw/design-system';
import { Check } from 'lucide-react';
import type React from 'react';
import type { ThemePreference } from '../../store/ui';

interface WelcomeStepAppearanceProps {
  themePreference: ThemePreference;
  onSelectTheme: (pref: ThemePreference) => void;
  colorConvention: MarketColorConvention;
  onSelectConvention: (c: MarketColorConvention) => void;
}

const THEME_OPTIONS: ReadonlyArray<{ id: ThemePreference; label: string; keyHint: string }> = [
  { id: 'dark', label: '暗色', keyHint: '1' },
  { id: 'light', label: '浅色', keyHint: '2' },
  { id: 'system', label: '跟随系统', keyHint: '3' },
];

const CONVENTION_OPTIONS: ReadonlyArray<{
  value: MarketColorConvention;
  label: string;
  hint: string;
}> = [
  { value: 'cn', label: '红涨绿跌', hint: '中国惯例' },
  { value: 'intl', label: '绿涨红跌', hint: '国际惯例' },
  { value: 'mono', label: '单色', hint: '色觉无障碍' },
];

export const WelcomeStepAppearance: React.FC<WelcomeStepAppearanceProps> = ({
  themePreference,
  onSelectTheme,
  colorConvention,
  onSelectConvention,
}) => {
  const upSample = formatSignedChange(2.4, colorConvention, '%');
  const downSample = formatSignedChange(-1.15, colorConvention, '%');
  const flatSample = formatSignedChange(0, colorConvention, '%');

  return (
    <div className="grid w-full grid-cols-1 gap-8 text-left lg:grid-cols-[380px_minmax(0,1fr)] lg:items-start">
      <div className="space-y-6">
        <section>
          <div className="text-dense font-semibold text-[var(--text-primary)]">外观主题</div>
          <fieldset aria-label="外观主题" className="m-0 mt-2.5 grid grid-cols-3 gap-2.5 border-0 p-0">
            {THEME_OPTIONS.map((opt) => {
              const selected = themePreference === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => onSelectTheme(opt.id)}
                  className={`flex flex-col items-start gap-2 rounded-lg border p-3 text-left transition-[border-color,background-color] duration-[var(--dur-fast)] ${
                    selected
                      ? 'border-[var(--accent-primary)] bg-[var(--surface-elevated)] ring-1 ring-[var(--accent-primary)]'
                      : 'border-[var(--border-default)] bg-[var(--surface-base)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <div className="flex w-full items-center justify-between">
                    <Kbd>{opt.keyHint}</Kbd>
                    {selected ? (
                      <Check className="size-3.5 text-[var(--text-primary)]" strokeWidth={2.2} />
                    ) : null}
                  </div>
                  <span className="text-dense font-medium text-[var(--text-primary)]">{opt.label}</span>
                </button>
              );
            })}
          </fieldset>
        </section>

        <section>
          <div className="text-dense font-semibold text-[var(--text-primary)]">涨跌配色</div>
          <fieldset aria-label="涨跌配色" className="m-0 mt-2.5 space-y-2 border-0 p-0">
            {CONVENTION_OPTIONS.map((opt) => {
              const selected = colorConvention === opt.value;
              const up = formatSignedChange(1.85, opt.value, '%');
              const down = formatSignedChange(-0.92, opt.value, '%');
              return (
                <button
                  key={opt.value}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => onSelectConvention(opt.value)}
                  className={`flex w-full items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-left transition-[border-color,background-color] duration-[var(--dur-fast)] ${
                    selected
                      ? 'border-[var(--accent-primary)] bg-[var(--surface-elevated)] ring-1 ring-[var(--accent-primary)]'
                      : 'border-[var(--border-default)] bg-[var(--surface-base)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-dense font-medium text-[var(--text-primary)]">{opt.label}</div>
                    <div className="text-meta text-[var(--text-tertiary)]">{opt.hint}</div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2 font-mono-code text-meta tabular-nums">
                    <span className={up.colorClass}>{up.text}</span>
                    <span className={down.colorClass}>{down.text}</span>
                  </div>
                </button>
              );
            })}
          </fieldset>
        </section>
      </div>

      {/* 右侧实时效果预览舞台 */}
      <div className="rounded-xl border border-[var(--border-default)] bg-[var(--surface-base)] p-5 shadow-[var(--shadow-e2)]">
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
          <span className="text-dense font-semibold text-[var(--text-primary)]">预览</span>
          <Badge tone="neutral" pill={false}>
            示例
          </Badge>
        </div>

        <div className="mt-4 grid grid-cols-3 gap-3">
          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] p-3">
            <div className="text-meta text-[var(--text-tertiary)]">上行</div>
            <div
              className={`mt-1.5 font-mono-code text-subtitle font-semibold tabular-nums ${upSample.colorClass}`}
            >
              {upSample.text}
            </div>
          </div>
          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] p-3">
            <div className="text-meta text-[var(--text-tertiary)]">回落</div>
            <div
              className={`mt-1.5 font-mono-code text-subtitle font-semibold tabular-nums ${downSample.colorClass}`}
            >
              {downSample.text}
            </div>
          </div>
          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] p-3">
            <div className="text-meta text-[var(--text-tertiary)]">持平</div>
            <div
              className={`mt-1.5 font-mono-code text-subtitle font-semibold tabular-nums ${flatSample.colorClass}`}
            >
              {flatSample.text}
            </div>
          </div>
        </div>

        <div className="mt-4 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] p-3.5">
          <div className="flex items-center justify-between text-meta text-[var(--text-tertiary)]">
            <span>主体色标</span>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="rounded-md bg-[var(--role-regulator-tint)] px-2.5 py-1 text-meta font-medium text-[var(--role-regulator-ink)]">
              监管视角
            </span>
            <span className="rounded-md bg-[var(--role-institution-tint)] px-2.5 py-1 text-meta font-medium text-[var(--role-institution-ink)]">
              机构视角
            </span>
            <span className="rounded-md bg-[var(--role-investor-tint)] px-2.5 py-1 text-meta font-medium text-[var(--role-investor-ink)]">
              投资者视角
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
