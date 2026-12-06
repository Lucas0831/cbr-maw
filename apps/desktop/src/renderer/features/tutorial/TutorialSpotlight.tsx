import { Badge, Button, IconButton } from '@cbr-maw/design-system';
import { useNavigate, useRouterState } from '@tanstack/react-router';
import { ArrowRight, Compass, X } from 'lucide-react';
import type React from 'react';
import { useEffect, useMemo } from 'react';
import { EVENTS, type Placement, type Step, type TooltipRenderProps, useJoyride } from 'react-joyride';
import { useUiStore } from '../../store/ui';

/**
 * 新手引导：跟着真实控件走一遍日工作流。
 *
 * 每一步锚定页面上带 `data-tutorial` 的真实元素，遮罩挖洞、洞内可直接点。
 * 阅读步骤点「下一步」前进；可交互步骤要求真的点到高亮控件。
 * 数据全部来自用户自己的工作区，不加载演示库。
 */
type TutorialSpace = 'situation' | 'investigation' | 'experiments';

interface TutorialStepDef {
  target: string;
  space: TutorialSpace;
  title: string;
  body: string;
  /** read：点下一步；click：必须点到高亮控件才前进。 */
  kind: 'read' | 'click';
  placement?: Placement;
  /** 依赖接口数据的目标，多等一会儿再判定找不到。 */
  waitMs?: number;
}

const TUTORIAL_STEPS: TutorialStepDef[] = [
  {
    target: 'situation-today',
    space: 'situation',
    title: '今天的态势',
    body: '顶部三块先回答三个问题：压力在什么位置、未来几天进入高压的概率、今天需要你处理什么。',
    kind: 'read',
  },
  {
    target: 'situation-dims',
    space: 'situation',
    title: '六维压力结构',
    body: '雷达看形状，右栏看排序。哪一维在恶化、哪一维缺数据都会直接标出，缺数据不会被填成 0。',
    kind: 'read',
  },
  {
    target: 'situation-start',
    space: 'situation',
    title: '从这里发起研判',
    body: '点高亮按钮进入研判。整条流程使用今天的数据，不会加载演示库。',
    kind: 'click',
    placement: 'bottom-end',
  },
  {
    target: 'investigation-context',
    space: 'investigation',
    title: '确认时点与模式',
    body: '先看数据截止时点和协作模式。三主体协同让监管、机构、投资者各自独立分析，再一起对证据。',
    kind: 'read',
  },
  {
    target: 'investigation-run',
    space: 'investigation',
    title: '开始协同研判',
    body: '点高亮按钮跑一次，过程会实时出现在左侧。想先看流程，也可以点下一步。',
    kind: 'click',
    placement: 'bottom-end',
  },
  {
    target: 'investigation-process',
    space: 'investigation',
    title: '看懂过程板',
    body: '六列对应六个阶段：收集、独立分析、交叉质证、分歧收敛、结论、复核。每一格都能点开。',
    kind: 'read',
    placement: 'right',
  },
  {
    target: 'investigation-dossier',
    space: 'investigation',
    title: '复核与裁决',
    body: '右侧是决策档案。结论需要人确认时，底部出现裁决区；批准、修改或驳回都会写入本地审计记录。',
    kind: 'read',
    placement: 'left',
  },
  {
    target: 'research-validation',
    space: 'experiments',
    title: '验证结论',
    body: '研究页把研判放进策略验证：命中率、误报率和分期限表现。缺数据时回资料库补齐，再回来重算。',
    kind: 'read',
    waitMs: 12000,
  },
];

const TutorialTooltip: React.FC<TooltipRenderProps> = ({ index, size, step, tooltipProps }) => {
  const nextTutorialStep = useUiStore((s) => s.nextTutorialStep);
  const prevTutorialStep = useUiStore((s) => s.prevTutorialStep);
  const stopTutorial = useUiStore((s) => s.stopTutorial);

  const isLast = index + 1 === size;
  const canBack = index > 0;
  const isClickStep = (step.data as { kind?: string } | undefined)?.kind === 'click';

  return (
    <div
      key={index}
      {...tooltipProps}
      role="dialog"
      aria-modal={false}
      aria-live="polite"
      className="tutorial-tooltip-enter w-[min(20rem,calc(100vw-2rem))] rounded-xl border border-[var(--border-strong)] bg-[var(--surface-overlay)] p-3.5 shadow-[var(--shadow-e3)]"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-meta font-medium text-[var(--info-ink)]">
          <Compass className="size-3" strokeWidth={1.7} />
          新手引导 {index + 1}/{size}
        </span>
        <div className="flex items-center gap-1.5">
          {isClickStep ? <Badge tone="info">点高亮处</Badge> : null}
          <IconButton label="退出引导" onClick={stopTutorial}>
            <X className="size-4" strokeWidth={1.7} />
          </IconButton>
        </div>
      </div>

      <div className="mt-2 flex gap-1" aria-hidden>
        {Array.from({ length: size }, (_, i) => ({ id: `progress-${i + 1}`, done: i <= index })).map(
          (item) => (
            <span
              key={item.id}
              className={`h-0.5 flex-1 rounded-full ${
                item.done ? 'bg-[var(--info-solid)]' : 'bg-[var(--border-default)]'
              }`}
            />
          ),
        )}
      </div>

      <h2 className="mt-2.5 text-dense font-semibold text-pretty text-[var(--text-primary)]">{step.title}</h2>
      <p className="mt-1 text-dense leading-relaxed text-pretty text-[var(--text-secondary)]">
        {step.content}
      </p>

      <div className="mt-3 flex items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-2.5">
        <div className="flex items-center gap-1">
          {canBack ? (
            <Button variant="ghost" size="sm" onClick={prevTutorialStep}>
              上一步
            </Button>
          ) : null}
          <Button variant="ghost" size="sm" onClick={stopTutorial}>
            跳过
          </Button>
        </div>
        <Button variant="primary" size="sm" onClick={isLast ? stopTutorial : nextTutorialStep}>
          {isLast ? '完成' : '下一步'}
          {isLast ? null : <ArrowRight className="size-3" strokeWidth={1.8} />}
        </Button>
      </div>
    </div>
  );
};

export const TutorialSpotlight: React.FC = () => {
  const tutorialActive = useUiStore((s) => s.tutorialActive);
  const tutorialStep = useUiStore((s) => s.tutorialStep);
  const nextTutorialStep = useUiStore((s) => s.nextTutorialStep);

  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });

  const steps = useMemo<Step[]>(
    () =>
      TUTORIAL_STEPS.map((def) => ({
        target: `[data-tutorial="${def.target}"]`,
        title: def.title,
        content: def.body,
        placement: def.placement ?? 'bottom',
        data: { kind: def.kind },
        spotlightPadding: 6,
        targetWaitTimeout: def.waitMs ?? 6000,
      })),
    [],
  );

  const { Tour } = useJoyride({
    run: tutorialActive,
    continuous: true,
    stepIndex: tutorialStep,
    steps,
    tooltipComponent: TutorialTooltip,
    floatingOptions: { hideArrow: true },
    options: {
      overlayColor: 'var(--surface-scrim)',
      overlayClickAction: false,
      blockTargetInteraction: false,
      dismissKeyAction: false,
      disableFocusTrap: true,
      spotlightPadding: 6,
      spotlightRadius: 10,
      zIndex: 60,
      offset: 12,
      scrollDuration: 240,
      scrollOffset: 48,
      targetWaitTimeout: 6000,
    },
    onEvent: (data) => {
      // 导航还没把目标渲染出来时跳过这一步，避免引导卡在加载态。
      if (data.type === EVENTS.TARGET_NOT_FOUND) nextTutorialStep();
    },
  });

  // 每一步都保证落在自己的空间；目标元素由 Joyride 轮询等待出现。
  useEffect(() => {
    if (!tutorialActive) return;
    const def = TUTORIAL_STEPS[tutorialStep];
    if (!def) return;
    if (pathname === `/${def.space}`) return;
    void navigate({ to: '/$space', params: { space: def.space }, search: {} });
  }, [tutorialActive, tutorialStep, pathname, navigate]);

  // 可交互步骤：真正点到高亮控件后，等真实动作跑起来再前进一步。
  useEffect(() => {
    if (!tutorialActive) return;
    const def = TUTORIAL_STEPS[tutorialStep];
    if (def?.kind !== 'click') return;
    const onClick = (event: MouseEvent) => {
      const node = event.target;
      if (!(node instanceof Element)) return;
      if (!node.closest(`[data-tutorial="${def.target}"]`)) return;
      window.setTimeout(nextTutorialStep, 0);
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [tutorialActive, tutorialStep, nextTutorialStep]);

  return Tour;
};
