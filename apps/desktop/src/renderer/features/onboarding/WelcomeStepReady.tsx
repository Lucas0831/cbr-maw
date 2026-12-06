import type { MarketColorConvention } from '@cbr-maw/contracts';
import { Alert, Badge, Button } from '@cbr-maw/design-system';
import { Check, ListChecks, Play } from 'lucide-react';
import type React from 'react';
import type { ThemePreference } from '../../store/ui';

export type StartMode = 'checklist' | 'skip';

interface WelcomeStepReadyProps {
  themePreference: ThemePreference;
  colorConvention: MarketColorConvention;
  llmConfigured: boolean;
  llmProvider?: string;
  llmModel?: string;
  lockModels?: boolean;
  obsCount: number;
  seriesCount: number;
  startMode: StartMode;
  onSelectStartMode: (mode: StartMode) => void;
  onJumpStep: (step: 'appearance' | 'key') => void;
}

const THEME_LABEL: Record<ThemePreference, string> = {
  dark: '暗色',
  light: '浅色',
  system: '跟随系统',
};

const CONVENTION_LABEL: Record<MarketColorConvention, string> = {
  cn: '红涨绿跌',
  intl: '绿涨红跌',
  mono: '单色',
};

export const WelcomeStepReady: React.FC<WelcomeStepReadyProps> = ({
  themePreference,
  colorConvention,
  llmConfigured,
  llmProvider,
  llmModel,
  lockModels,
  obsCount,
  seriesCount,
  startMode,
  onSelectStartMode,
  onJumpStep,
}) => (
  <div className="grid w-full grid-cols-1 gap-8 text-left lg:grid-cols-2 lg:items-start">
    <div className="rounded-xl border border-[var(--border-default)] bg-[var(--surface-base)] p-5">
      <div className="text-dense font-semibold text-[var(--text-primary)]">当前配置</div>
      <dl className="mt-3 divide-y divide-[var(--border-subtle)] text-dense">
        <div className="flex items-center justify-between gap-3 py-2.5">
          <dt className="text-[var(--text-tertiary)]">外观主题</dt>
          <dd className="flex items-center gap-2 text-[var(--text-primary)]">
            <span>{THEME_LABEL[themePreference]}</span>
            <Button variant="ghost" size="sm" onClick={() => onJumpStep('appearance')}>
              更改
            </Button>
          </dd>
        </div>
        <div className="flex items-center justify-between gap-3 py-2.5">
          <dt className="text-[var(--text-tertiary)]">涨跌配色</dt>
          <dd className="flex items-center gap-2 text-[var(--text-primary)]">
            <span>{CONVENTION_LABEL[colorConvention]}</span>
            <Button variant="ghost" size="sm" onClick={() => onJumpStep('appearance')}>
              更改
            </Button>
          </dd>
        </div>
        <div className="flex items-center justify-between gap-3 py-2.5">
          <dt className="text-[var(--text-tertiary)]">模型接入</dt>
          <dd className="flex items-center gap-2 text-[var(--text-primary)]">
            <span className="truncate font-mono-code">
              {llmConfigured
                ? `${llmProvider ?? 'deepseek'} / ${llmModel ?? 'deepseek-chat'}${lockModels === false ? '（按环节分工）' : ''}`
                : '暂未配置'}
            </span>
            <Button variant="ghost" size="sm" onClick={() => onJumpStep('key')}>
              更改
            </Button>
          </dd>
        </div>
        <div className="flex items-center justify-between gap-3 py-2.5">
          <dt className="text-[var(--text-tertiary)]">工作区数据</dt>
          <dd className="font-mono-code text-[var(--text-primary)]">
            {obsCount > 0 ? `${obsCount} 条观测 · ${seriesCount} 序列` : '暂未导入'}
          </dd>
        </div>
      </dl>

      {obsCount === 0 ? (
        <Alert tone="info" className="mt-3">
          当前工作区还没有数据。进入后去资料库导入或刷新采集。
        </Alert>
      ) : null}
    </div>

    <fieldset aria-label="进入方式" className="m-0 space-y-3 border-0 p-0">
      <button
        type="button"
        aria-pressed={startMode === 'checklist'}
        onClick={() => onSelectStartMode('checklist')}
        className={`flex w-full flex-col gap-2 rounded-xl border p-4 text-left transition-[border-color,background-color] duration-[var(--dur-fast)] ${
          startMode === 'checklist'
            ? 'border-[var(--accent-primary)] bg-[var(--surface-base)] ring-1 ring-[var(--accent-primary)]'
            : 'border-[var(--border-default)] bg-[var(--surface-inset)] hover:border-[var(--border-strong)]'
        }`}
      >
        <div className="flex w-full items-center gap-2 text-dense font-semibold text-[var(--text-primary)]">
          <ListChecks className="size-4" strokeWidth={1.7} />
          <span>带上手清单进入</span>
          <Badge tone="info">推荐</Badge>
          {startMode === 'checklist' ? (
            <Check className="ml-auto size-4 text-[var(--text-primary)]" strokeWidth={2.2} />
          ) : null}
        </div>
        <p className="text-dense leading-relaxed text-[var(--text-tertiary)]">
          左侧保留 5 步清单，点哪一项高亮哪一项。
        </p>
      </button>

      <button
        type="button"
        aria-pressed={startMode === 'skip'}
        onClick={() => onSelectStartMode('skip')}
        className={`flex w-full flex-col gap-2 rounded-xl border p-4 text-left transition-[border-color,background-color] duration-[var(--dur-fast)] ${
          startMode === 'skip'
            ? 'border-[var(--accent-primary)] bg-[var(--surface-base)] ring-1 ring-[var(--accent-primary)]'
            : 'border-[var(--border-default)] bg-[var(--surface-inset)] hover:border-[var(--border-strong)]'
        }`}
      >
        <div className="flex w-full items-center gap-2 text-dense font-semibold text-[var(--text-primary)]">
          <Play className="size-4" strokeWidth={1.7} />
          <span>直接进入工作台</span>
          {startMode === 'skip' ? (
            <Check className="ml-auto size-4 text-[var(--text-primary)]" strokeWidth={2.2} />
          ) : null}
        </div>
        <p className="text-dense leading-relaxed text-[var(--text-tertiary)]">不显示清单，直接打开态势页。</p>
      </button>
    </fieldset>
  </div>
);
