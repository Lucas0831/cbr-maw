import { Button, IconButton } from '@cbr-maw/design-system';
import { useNavigate, useRouterState } from '@tanstack/react-router';
import { ArrowRight, Compass, X } from 'lucide-react';
import type React from 'react';
import { useEffect, useRef } from 'react';
import { useUiStore } from '../../store/ui';

/**
 * 新手引导：在真实数据上走完一次完整任务闭环。
 *
 * 演练使用用户自己工作区的六维、研判与证据，不加载演示库，
 * 学到的操作可以直接复用。步骤进度写入 localStorage，下次可从断点继续。
 */
const TUTORIAL_STEPS = [
  {
    target: 'situation',
    title: '读六维压力',
    body: '态势页的雷达图分股票、债券、信用、汇率、跨境资金与全球传导六块。先看整体形状，再看哪一块最尖。',
  },
  {
    target: 'situation',
    title: '找到异常',
    body: '右栏按压力从高到低排。哪个维度在恶化、哪个数据缺了，都会直接标出来。缺的数据不会被填成 0。',
  },
  {
    target: 'investigation',
    title: '发起研判',
    body: '进入研判页，先在顶部确认档案、数据截止日和协作模式，再点「开始协同研判」。',
  },
  {
    target: 'investigation',
    title: '看过程',
    body: '左上是过程板：监管、机构、投资者先各自独立分析，再一起对证据、找分歧、出结论。六列对应六个阶段。',
  },
  {
    target: 'investigation',
    title: '核查证据',
    body: '点开任意证据编号，右侧抽屉从摘要到来源再到校验信息逐层展开，能一直追到原文片段和哈希。',
  },
  {
    target: 'investigation',
    title: '给出结论',
    body: '结论需要人确认时，右侧决策档案底部会出现裁决区。批准、修改或驳回都会记入本地审计记录。',
  },
] as const;

export const TutorialSpotlight: React.FC = () => {
  const { tutorialActive, tutorialStep, nextTutorialStep, stopTutorial } = useUiStore();
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const nextRef = useRef<HTMLButtonElement>(null);

  const current = TUTORIAL_STEPS[tutorialStep] ?? TUTORIAL_STEPS[0];

  useEffect(() => {
    if (!tutorialActive) return;
    if (pathname !== `/${current.target}`) {
      void navigate({ to: '/$space', params: { space: current.target }, search: {} });
    }
  }, [tutorialActive, current.target, navigate, pathname]);

  // 引导打开时把焦点交给「下一步」，键盘用户不必重新找位置。
  useEffect(() => {
    if (tutorialActive) nextRef.current?.focus();
  }, [tutorialActive]);

  if (!tutorialActive) return null;

  const isLast = tutorialStep === TUTORIAL_STEPS.length - 1;

  return (
    <div
      role="dialog"
      aria-label="新手引导"
      aria-live="polite"
      className="pointer-events-none fixed bottom-16 right-5 z-[var(--z-overlay)] w-[min(21rem,calc(100vw-2.5rem))]"
    >
      <div className="pointer-events-auto rounded-xl border border-[var(--border-strong)] bg-[var(--surface-overlay)] p-3.5 shadow-[var(--shadow-e3)]">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-meta font-medium text-[var(--info-ink)]">
            <Compass className="size-3" strokeWidth={1.7} />
            新手引导 {tutorialStep + 1}/{TUTORIAL_STEPS.length}
          </span>
          <IconButton label="退出引导" onClick={stopTutorial}>
            <X className="size-4" strokeWidth={1.7} />
          </IconButton>
        </div>

        <div className="mt-2 flex gap-1" aria-hidden>
          {TUTORIAL_STEPS.map((_, i) => (
            <span
              key={i}
              className={`h-0.5 flex-1 rounded-full ${
                i <= tutorialStep ? 'bg-[var(--info-solid)]' : 'bg-[var(--border-default)]'
              }`}
            />
          ))}
        </div>

        <h2 className="mt-2.5 text-xs font-semibold text-pretty text-[var(--text-primary)]">
          {current.title}
        </h2>
        <p className="mt-1 text-dense leading-relaxed text-pretty text-[var(--text-secondary)]">
          {current.body}
        </p>

        <div className="mt-3 flex items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-2.5">
          <Button variant="ghost" size="sm" onClick={stopTutorial}>
            跳过
          </Button>
          <Button ref={nextRef} variant="primary" size="sm" onClick={nextTutorialStep}>
            {isLast ? '完成' : '下一步'}
            <ArrowRight className="size-3" strokeWidth={1.8} />
          </Button>
        </div>
      </div>
    </div>
  );
};
