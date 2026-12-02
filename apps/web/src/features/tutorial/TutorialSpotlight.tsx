import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, Compass, Loader2, X } from 'lucide-react';
import { finishTutorialSession, startTutorialSession } from '../../lib/api';
import { useAppStore } from '../../store/useAppStore';

const TUTORIAL_STEPS = [
  {
    title: '01 · 锁定历史时点（防前视偏差）',
    body: '顶部状态栏已将分析时点锁定在危机爆发当日。系统底层严格过滤所有未来才发布的数据与新闻，确保回放可作为学术实证。',
  },
  {
    title: '02 · 启动三主体协同研判',
    body: '点击「开始协同研判」，监管、机构、投资者三大智能体将并行调用确定性量化工具与知识库，并在中间面板实时展示五步推理链。',
  },
  {
    title: '03 · 点击任意证据编号溯源',
    body: '所有数字与文本判断都强制绑定证据编号（如 [ev_xxx]）。点击任意编号，右侧将滑出原始文本切片、计算公式与哈希凭据。',
  },
  {
    title: '04 · 3 秒读懂右侧 R5 综合决策卡',
    body: '右侧面板集中呈现四级预警等级、三主体离散行动（如 Watch / Hedge / Sell）、分歧仲裁结果与行动损失，并支持一键导出研报。',
  },
  {
    title: '05 · 自由追问与拖拽上传资料',
    body: '底部输入框支持自然语言追问（将流式渲染 A2UI 交互卡片），也支持直接拖入 Excel / CSV / PDF 让 Agent 自动清洗解析。',
  },
];

export const TutorialSpotlight: React.FC = () => {
  const { tutorialActive, tutorialStep, nextTutorialStep, stopTutorial } = useAppStore();
  const [demoState, setDemoState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [demoError, setDemoError] = useState<string | null>(null);
  const sessionStarted = useRef(false);

  // 教程使用独立 demo 库（完整历史切片），退出时切回真实工作区并删除 demo 库。
  useEffect(() => {
    if (!tutorialActive) {
      if (sessionStarted.current) {
        sessionStarted.current = false;
        void finishTutorialSession();
      }
      return;
    }
    if (sessionStarted.current || demoState !== 'idle') return;
    sessionStarted.current = true;
    setDemoState('loading');
    startTutorialSession()
      .then((res) => {
        if (res.ok) {
          setDemoState('ready');
        } else {
          setDemoState('error');
          setDemoError(res.error ?? '教程数据装载失败');
          sessionStarted.current = false;
        }
      })
      .catch((err: unknown) => {
        setDemoState('error');
        setDemoError(err instanceof Error ? err.message : String(err));
        sessionStarted.current = false;
      });
  }, [tutorialActive, demoState]);

  if (!tutorialActive) return null;

  const current = TUTORIAL_STEPS[tutorialStep] ?? TUTORIAL_STEPS[0];

  return (
    <div className="pointer-events-none fixed bottom-20 right-6 z-40 w-80">
      <div className="pointer-events-auto rounded-xl border border-[var(--border-strong)] bg-[var(--surface-elevated)] p-4 shadow-2xl">
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--info-ink)]">
            <Compass className="h-3.5 w-3.5" strokeWidth={1.5} />
            新手推演引导 · {tutorialStep + 1} / {TUTORIAL_STEPS.length}
          </span>
          <button
            type="button"
            onClick={stopTutorial}
            aria-label="退出引导"
            className="rounded p-0.5 text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.5} />
          </button>
        </div>

        <h4 className="mt-2 text-xs font-semibold text-[var(--text-primary)]">{current.title}</h4>
        <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-secondary)]">{current.body}</p>

        {demoState === 'loading' && (
          <div className="mt-2 flex items-center gap-1.5 rounded-md bg-[var(--surface-inset)] px-2 py-1.5 text-[11px] text-[var(--text-tertiary)]">
            <Loader2 className="h-3 w-3 animate-spin" strokeWidth={1.5} />
            <span>正在装载教程演示库（完整历史切片，首次约 3 分钟）…</span>
          </div>
        )}
        {demoState === 'error' && (
          <div className="mt-2 rounded-md border border-[var(--danger-border)] bg-[var(--danger-tint)] px-2 py-1.5 text-[11px] text-[var(--danger-ink)]">
            {demoError}
          </div>
        )}

        <div className="mt-3 flex items-center justify-between border-t border-[var(--border-subtle)] pt-2.5">
          <button
            type="button"
            onClick={stopTutorial}
            className="text-[11px] text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
          >
            跳过引导
          </button>
          <button
            type="button"
            onClick={nextTutorialStep}
            className="inline-flex items-center gap-1 rounded-md bg-[var(--accent-primary)] px-2.5 py-1 text-[11px] font-medium text-[var(--accent-ink)] tactile-press"
          >
            <span>{tutorialStep === TUTORIAL_STEPS.length - 1 ? '完成通关' : '下一步'}</span>
            <ArrowRight className="h-3 w-3" strokeWidth={1.5} />
          </button>
        </div>
      </div>
    </div>
  );
};
