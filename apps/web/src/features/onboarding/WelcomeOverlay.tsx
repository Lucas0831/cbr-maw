import React, { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { ArrowRight, CircleDot, KeyRound, Loader2, Play, SkipForward, Sparkles } from 'lucide-react';
import { Badge, Button, Divider, Kbd } from '@cbr-maw/design-system';
import { fetchInitStatus, startTutorialSession, verifyLlmKey } from '../../lib/api';
import { useAppStore } from '../../store/useAppStore';

/**
 * 首次启动欢迎页 + 引导分叉。
 *
 * 产品决策：
 * - **全仿真教程只有第一次**（独立 demo 库，结束即删）；之后教程降级为轻量指引。
 * - 真实数据优先：不导入任何历史情景，直接进入「今日监测」。
 * - 动效只用 motion（不引视频/外部素材），保证离线可用与体积可控。
 *
 * 高级感来自节奏而非堆料：极简排版、等宽字细节、克制的逐项渐入、
 * 以及`prefers-reduced-motion` 下完全静态。
 */

type Phase = 'welcome' | 'key' | 'branch' | 'tutorial_loading';

const EASE = [0.22, 1, 0.36, 1] as const;

const container = {
  hidden: {},
  show: { transition: { staggerChildren: 0.06, delayChildren: 0.08 } },
};

const item = {
  hidden: { opacity: 0, y: 10 },
  show: { opacity: 1, y: 0, transition: { duration: 0.45, ease: EASE } },
};

export const WelcomeOverlay: React.FC = () => {
  const reduce = useReducedMotion();
  const {
    welcomeOpen,
    setWelcomeOpen,
    completeOnboarding,
    setSpace,
    tutorialMode,
    startTutorial: startSpotlightTutorial,
  } = useAppStore();

  const [phase, setPhase] = useState<Phase>('welcome');
  const [apiKey, setApiKey] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [verifyMsg, setVerifyMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [tutorialError, setTutorialError] = useState<string | null>(null);

  useEffect(() => {
    if (!welcomeOpen) setPhase('welcome');
  }, [welcomeOpen]);

  if (!welcomeOpen) return null;

  const hasKeyFromEnv = async () => {
    try {
      const s = await fetchInitStatus();
      return Boolean(s.llm_configured);
    } catch {
      return false;
    }
  };

  const handleVerify = async () => {
    setVerifying(true);
    setVerifyMsg(null);
    try {
      if (apiKey.trim()) {
        const res = await verifyLlmKey({ apiKey: apiKey.trim() });
        if (res.ok) {
          setVerifyMsg({ ok: true, text: `连通成功 · ${res.model} · ${res.latencyMs}ms` });
          setTimeout(() => setPhase('branch'), 420);
        } else {
          setVerifyMsg({ ok: false, text: res.error ?? '密钥校验失败' });
        }
      } else if (await hasKeyFromEnv()) {
        setVerifyMsg({ ok: true, text: '已检测到环境中的密钥，可直接继续' });
        setTimeout(() => setPhase('branch'), 300);
      } else {
        setVerifyMsg({ ok: false, text: '请填入模型密钥，或在 .env 中配置 DEEPSEEK_API_KEY' });
      }
    } catch (err) {
      setVerifyMsg({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setVerifying(false);
    }
  };

  const startTutorial = async () => {
    // 全仿真只在首次可用。之后重看引导为轻量模式：
    // 直接在真实数据上展示 5 步聚光灯，不切换演示库（避免反复装载/删除数据）。
    if (tutorialMode === 'light') {
      completeOnboarding({ mode: 'skip' });
      setWelcomeOpen(false);
      setSpace('monitor');
      startSpotlightTutorial();
      return;
    }
    setPhase('tutorial_loading');
    setTutorialError(null);
    try {
      const res = await startTutorialSession();
      if (!res.ok) {
        setTutorialError(res.error ?? '教程数据装载失败');
        setPhase('branch');
        return;
      }
      completeOnboarding({ mode: 'tutorial' });
      setWelcomeOpen(false);
      setSpace('investigation');
    } catch (err) {
      setTutorialError(err instanceof Error ? err.message : String(err));
      setPhase('branch');
    }
  };

  const skipToReal = () => {
    completeOnboarding({ mode: 'skip' });
    setWelcomeOpen(false);
    setSpace('monitor');
  };

  const motionProps = reduce
    ? {}
    : { variants: container, initial: 'hidden', animate: 'show' };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--surface-sunken)]">
      {/* 背景：细网格 + 径向渐隐，不使用图片素材 */}
      <div aria-hidden className="bg-grid-hairline pointer-events-none absolute inset-0 opacity-[0.35]" />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(60% 50% at 50% 0%, color-mix(in oklab, var(--surface-elevated) 70%, transparent) 0%, transparent 70%)',
        }}
      />

      <motion.div
        {...motionProps}
        className="relative w-full max-w-[680px] px-6"
      >
        {/* 品牌行 */}
        <motion.div variants={item} className="flex items-center gap-2">
          <span className="inline-flex h-5 w-5 items-center justify-center rounded-[5px] bg-[var(--accent-primary)]">
            <CircleDot className="h-3 w-3 text-[var(--accent-ink)]" strokeWidth={2.2} />
          </span>
          <span className="text-[13px] font-semibold tracking-tight text-[var(--text-primary)]">CBR-MAW</span>
          <span className="font-mono-code text-[10px] uppercase tracking-[0.18em] text-[var(--text-tertiary)]">
            cross-border risk terminal
          </span>
        </motion.div>

        {phase === 'welcome' && (
          <>
            <motion.h1
              variants={item}
              className="mt-10 text-[34px] font-semibold leading-[1.15] tracking-tight text-[var(--text-primary)]"
            >
              跨境金融风险
              <br />
              <span className="text-[var(--text-tertiary)]">不是看报告，是盯变化。</span>
            </motion.h1>

            <motion.p variants={item} className="mt-4 max-w-[46ch] text-[13px] leading-relaxed text-[var(--text-secondary)]">
              三主体协同研判 · 确定性量化内核 · 证据可溯源。
              系统每天在固定时刻自动巡检，只有出现<strong className="font-medium text-[var(--text-primary)]">实质变化</strong>时才打扰你。
            </motion.p>

            <motion.div variants={item} className="mt-7 flex flex-wrap items-center gap-2">
              <Button variant="primary" size="lg" onClick={() => setPhase('key')}>
                开始配置
                <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.8} />
              </Button>
              <span className="font-mono-code text-[10px] text-[var(--text-tertiary)]">
                数据全部保存在本地 <span className="text-[var(--text-secondary)]">~/.cbr</span>
              </span>
            </motion.div>

            <motion.div variants={item} className="mt-10">
              <Divider />
              <div className="mt-3 grid grid-cols-3 gap-3">
                {[
                  { k: '内核', v: 'DuckDB + 9 个确定性工具' },
                  { k: '协同', v: '监管 / 机构 / 投资者' },
                  { k: '成本', v: '1 秒闸门，仅跨档才跑完整协同' },
                ].map((x) => (
                  <div key={x.k}>
                    <div className="text-[10px] uppercase tracking-wider text-[var(--text-tertiary)]">{x.k}</div>
                    <div className="mt-0.5 text-[11px] leading-snug text-[var(--text-secondary)]">{x.v}</div>
                  </div>
                ))}
              </div>
            </motion.div>
          </>
        )}

        {phase === 'key' && (
          <>
            <motion.h2 variants={item} className="mt-8 text-[22px] font-semibold tracking-tight text-[var(--text-primary)]">
              接入模型
            </motion.h2>
            <motion.p variants={item} className="mt-2 text-[12px] leading-relaxed text-[var(--text-secondary)]">
              研判结论由三主体模型生成，必须由你的密钥授权。密钥经系统钥匙串加密后仅存本地。
            </motion.p>

            <motion.div variants={item} className="mt-5">
              <label className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-secondary)]">
                <KeyRound className="h-3 w-3" strokeWidth={1.8} />
                API 密钥
              </label>
              <div className="flex items-center gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--surface-base)] px-3 py-2 focus-within:border-[var(--border-strong)]">
                <input
                  type="password"
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleVerify();
                  }}
                  placeholder="sk-..."
                  autoFocus
                  className="w-full bg-transparent font-mono-code text-xs text-[var(--text-primary)] outline-none placeholder:text-[var(--text-tertiary)]"
                />
                <Button variant="primary" size="sm" onClick={() => void handleVerify()} disabled={verifying}>
                  {verifying ? <Loader2 className="h-3 w-3 animate-spin" strokeWidth={1.8} /> : null}
                  验证
                </Button>
              </div>
              {verifyMsg ? (
                <div
                  className={`mt-2 text-[11px] ${verifyMsg.ok ? 'text-[var(--ok-ink)]' : 'text-[var(--danger-ink)]'}`}
                >
                  {verifyMsg.text}
                </div>
              ) : null}
            </motion.div>

            <motion.div variants={item} className="mt-6 flex items-center justify-between">
              <button
                type="button"
                onClick={() => setPhase('welcome')}
                className="text-[11px] text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
              >
                返回
              </button>
              <button
                type="button"
                onClick={() => setPhase('branch')}
                className="text-[11px] text-[var(--text-tertiary)] hover:text-[var(--text-secondary)]"
              >
                稍后配置，先看看界面
              </button>
            </motion.div>
          </>
        )}

        {phase === 'branch' && (
          <>
            <motion.h2 variants={item} className="mt-8 text-[22px] font-semibold tracking-tight text-[var(--text-primary)]">
              怎么开始？
            </motion.h2>
            <motion.p variants={item} className="mt-2 text-[12px] text-[var(--text-secondary)]">
              两种方式都会进入同一个工作台，区别只是数据来源。
            </motion.p>

            <motion.div variants={item} className="mt-5 grid gap-2.5 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => void startTutorial()}
                className="group rounded-lg border border-[var(--border-default)] bg-[var(--surface-base)] p-4 text-left transition-colors hover:border-[var(--border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]"
              >
                <div className="flex items-center gap-1.5 text-[12px] font-medium text-[var(--text-primary)]">
                  <Sparkles className="h-3.5 w-3.5" strokeWidth={1.8} />
                  {tutorialMode === 'light' ? '快速指引' : '全仿真教程'}
                  <Badge tone={tutorialMode === 'light' ? 'neutral' : 'info'} className="ml-auto">
                    {tutorialMode === 'light' ? '轻量' : '仅首次'}
                  </Badge>
                </div>
                <p className="mt-1.5 text-[11px] leading-relaxed text-[var(--text-tertiary)]">
                  {tutorialMode === 'light'
                    ? '在真实数据上逐项介绍研判、证据与决策卡，不加载演示库。'
                    : '用完整历史数据完整体验三主体协同、证据溯源与决策卡，不写入你的工作区。'}
                </p>
              </button>

              <button
                type="button"
                onClick={skipToReal}
                className="group rounded-lg border border-[var(--border-default)] bg-[var(--surface-base)] p-4 text-left transition-colors hover:border-[var(--border-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-primary)]"
              >
                <div className="flex items-center gap-1.5 text-[12px] font-medium text-[var(--text-primary)]">
                  <Play className="h-3.5 w-3.5" strokeWidth={1.8} />
                  直接开始
                </div>
                <p className="mt-1.5 text-[11px] leading-relaxed text-[var(--text-tertiary)]">
                  立即采集真实数据并进入今日监测。覆盖不全时如实标注为参考级。
                </p>
              </button>
            </motion.div>

            {tutorialError ? (
              <div className="mt-3 rounded-md border border-[var(--danger-border)] bg-[var(--danger-tint)] px-2.5 py-1.5 text-[11px] text-[var(--danger-ink)]">
                {tutorialError}
              </div>
            ) : null}

            <motion.p variants={item} className="mt-5 flex items-center gap-1.5 text-[10px] text-[var(--text-tertiary)]">
              <SkipForward className="h-3 w-3" strokeWidth={1.8} />
              之后可在设置中重看引导（届时为轻量模式）
              <Kbd className="ml-auto">Esc</Kbd>
            </motion.p>
          </>
        )}

        {phase === 'tutorial_loading' && (
          <motion.div variants={item} className="mt-10 flex flex-col items-center gap-3 py-10">
            <Loader2 className="h-5 w-5 animate-spin text-[var(--text-tertiary)]" strokeWidth={1.8} />
            <div className="text-[12px] text-[var(--text-secondary)]">正在装载教程演示库…</div>
            <div className="font-mono-code text-[10px] text-[var(--text-tertiary)]">
              预构建库拷贝，通常 2 秒内完成
            </div>
          </motion.div>
        )}
      </motion.div>
    </div>
  );
};
