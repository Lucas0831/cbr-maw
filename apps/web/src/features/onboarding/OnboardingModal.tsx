import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { motion } from 'motion/react';
import { CheckCircle2, Cpu, KeyRound, Play, ShieldCheck, Sparkles, X } from 'lucide-react';
import { activateCampaign, fetchCampaigns, fetchInitStatus, verifyLlmKey } from '../../lib/api';
import { useAppStore } from '../../store/useAppStore';
import { EChartBox } from '../../components/EChartBox';

export const OnboardingModal: React.FC = () => {
  const { onboardingOpen, setOnboardingOpen, setActiveCampaign, startTutorial, setRunMode } = useAppStore();
  const [step, setStep] = useState<'init' | 'campaigns'>('init');
  const [apiKey, setApiKey] = useState('');
  const [provider, setProvider] = useState('deepseek');
  const [verifying, setVerifying] = useState(false);
  const [verifyMsg, setVerifyMsg] = useState<string | null>(null);
  const [activatingId, setActivatingId] = useState<string | null>(null);

  const { data: status, refetch: refetchStatus } = useQuery({
    queryKey: ['init-status'],
    queryFn: fetchInitStatus,
    enabled: onboardingOpen,
  });

  const { data: campaigns = [] } = useQuery({
    queryKey: ['campaigns'],
    queryFn: fetchCampaigns,
    enabled: onboardingOpen,
  });

  if (!onboardingOpen) return null;

  const handleVerify = async () => {
    setVerifying(true);
    setVerifyMsg(null);
    const res = await verifyLlmKey({ apiKey: apiKey || undefined, provider });
    setVerifying(false);
    if (res.ok) {
      setVerifyMsg(`连通成功 · ${res.model} (${res.latencyMs}ms)`);
      await refetchStatus();
      setTimeout(() => setStep('campaigns'), 450);
    } else {
      setVerifyMsg(res.error ?? '密钥校验失败，请检查后重试');
    }
  };

  const handleSelectCampaign = async (c: (typeof campaigns)[number]) => {
    setActivatingId(c.id);
    await activateCampaign(c.id);
    setActiveCampaign(c);
    setRunMode('campaign');
    setActivatingId(null);
    setOnboardingOpen(false);
    startTutorial();
  };

  return (
    <div className="bg-grid-hairline fixed inset-0 z-50 flex items-center justify-center bg-[var(--surface-sunken)]/95 p-4">
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2 }}
        className="relative w-full max-w-4xl rounded-xl border border-[var(--border-strong)] bg-[var(--surface-base)] p-6 shadow-2xl"
      >
        <button
          type="button"
          onClick={() => setOnboardingOpen(false)}
          aria-label="关闭开局引导"
          className="absolute right-4 top-4 rounded-md p-1.5 text-[var(--text-tertiary)] hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]"
        >
          <X className="h-4 w-4" strokeWidth={1.5} />
        </button>

        {step === 'init' ? (
          <div className="grid grid-cols-1 gap-8 md:grid-cols-12">
            <div className="md:col-span-5 flex flex-col justify-between border-b border-[var(--border-subtle)] pb-6 md:border-b-0 md:border-r md:pb-0 md:pr-6">
              <div>
                <div className="inline-flex items-center gap-2 rounded-full border border-[var(--border-default)] bg-[var(--surface-inset)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)]">
                  <Sparkles className="h-3 w-3" strokeWidth={1.5} />
                  <span>CBR-MAW · X-AlertAgent</span>
                </div>
                <h1 className="mt-4 text-xl font-semibold tracking-tight text-[var(--text-primary)]">
                  跨境金融风险协同预警工作台
                </h1>
                <p className="mt-2 text-xs leading-relaxed text-[var(--text-secondary)]">
                  专为金融学者设计的本地可审计研究终端。无需编写代码，填入一个模型密钥即可唤醒本地量化内核，从经典历史危机推演开始上手。
                </p>
              </div>

              <div className="mt-6 space-y-2.5">
                <div className="flex items-center justify-between rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 py-2 text-xs">
                  <span className="flex items-center gap-2 text-[var(--text-secondary)]">
                    <KeyRound className="h-3.5 w-3.5" strokeWidth={1.5} />
                    <span>01 · 模型连接校验</span>
                  </span>
                  <span className={status?.llm_configured ? 'text-[var(--ok-ink)]' : 'text-[var(--text-tertiary)]'}>
                    {status?.llm_configured ? `已就绪 (${status.llm_masked_key})` : '待配置'}
                  </span>
                </div>
                <div className="flex items-center justify-between rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 py-2 text-xs">
                  <span className="flex items-center gap-2 text-[var(--text-secondary)]">
                    <Cpu className="h-3.5 w-3.5" strokeWidth={1.5} />
                    <span>02 · 本地量化内核</span>
                  </span>
                  <span className={status?.kernel_ready ? 'text-[var(--ok-ink)]' : 'text-[var(--warn-ink)]'}>
                    {status?.kernel_ready ? '已唤醒' : '按需启动'}
                  </span>
                </div>
                <div className="flex items-center justify-between rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 py-2 text-xs">
                  <span className="flex items-center gap-2 text-[var(--text-secondary)]">
                    <ShieldCheck className="h-3.5 w-3.5" strokeWidth={1.5} />
                    <span>03 · 历史危机档案</span>
                  </span>
                  <span className="text-[var(--ok-ink)]">5 关真实数据就绪</span>
                </div>
              </div>
            </div>

            <div className="md:col-span-7 flex flex-col justify-center">
              <label className="text-xs font-medium text-[var(--text-primary)]">选择模型服务商</label>
              <select
                value={provider}
                onChange={(e) => setProvider(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-[var(--border-default)] bg-[var(--surface-inset)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--border-strong)]"
              >
                <option value="deepseek">DeepSeek（默认推荐）</option>
                <option value="openai">OpenAI 兼容接口</option>
                <option value="qwen">通义千问 DashScope</option>
                <option value="glm">智谱 GLM</option>
                <option value="siliconflow">SiliconFlow</option>
              </select>

              <label className="mt-4 text-xs font-medium text-[var(--text-primary)]">
                API 密钥 {status?.llm_configured ? `（已检测到 ${status.llm_masked_key}，留空则沿用）` : ''}
              </label>
              <input
                type="password"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder={status?.llm_configured ? '已配置本地密钥，可直接点击下方验证启动' : 'sk-...'}
                className="mt-1.5 w-full rounded-lg border border-[var(--border-default)] bg-[var(--surface-inset)] px-3 py-2 font-mono-code text-xs text-[var(--text-primary)] outline-none focus:border-[var(--border-strong)]"
              />

              {verifyMsg && (
                <div className="mt-3 flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                  <CheckCircle2 className="h-3.5 w-3.5 text-[var(--ok-ink)]" strokeWidth={1.5} />
                  <span>{verifyMsg}</span>
                </div>
              )}

              <div className="mt-6 flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setStep('campaigns')}
                  className="text-xs text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
                >
                  跳过校验，先浏览历史危机档案 →
                </button>
                <button
                  type="button"
                  disabled={verifying}
                  onClick={handleVerify}
                  className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent-primary)] px-4 py-2 text-xs font-medium text-[var(--accent-ink)] tactile-press disabled:opacity-50"
                >
                  {verifying ? '正在握手校验...' : '验证并进入危机档案室'}
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div>
            <div className="flex items-baseline justify-between border-b border-[var(--border-subtle)] pb-3 pr-8">
              <div>
                <h2 className="text-base font-semibold text-[var(--text-primary)]">选择首局历史危机推演档案</h2>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                  全部采用真实历史时点市场序列与政策文本（零 Mock），通关后可一键切换至实时市场监测。
                </p>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
              {campaigns.map((c, idx) => (
                <div
                  key={c.id}
                  className={`surface-card flex flex-col justify-between p-3.5 transition-colors hover:border-[var(--border-strong)] ${
                    idx === 0 ? 'md:col-span-2' : ''
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="font-mono-code text-[11px] text-[var(--text-tertiary)]">{c.date}</span>
                      <span className="rounded-full border border-[var(--border-default)] bg-[var(--surface-inset)] px-2 py-0.5 text-[10px] text-[var(--text-secondary)]">
                        {c.tag}
                      </span>
                    </div>
                    <h3 className="mt-2 text-sm font-semibold text-[var(--text-primary)]">{c.title}</h3>
                    <p className="mt-1 line-clamp-2 text-xs text-[var(--text-secondary)]">{c.narrative}</p>
                  </div>

                  {c.sparkline.length > 0 && (
                    <div className="mt-2 h-14 w-full">
                      <EChartBox
                        className="h-14 w-full"
                        option={{
                          grid: { left: 2, right: 2, top: 4, bottom: 2 },
                          xAxis: { type: 'category', show: false, data: c.sparkline.map((p) => p.date) },
                          yAxis: { type: 'value', show: false, min: 'dataMin', max: 'dataMax' },
                          series: [
                            {
                              type: 'line',
                              data: c.sparkline.map((p) => p.value),
                              smooth: true,
                              showSymbol: false,
                              lineStyle: { width: 1.5, color: '#60a5fa' },
                              areaStyle: { color: 'rgba(96, 165, 250, 0.08)' },
                            },
                          ],
                        }}
                      />
                    </div>
                  )}

                  <div className="mt-3 flex items-center justify-between border-t border-[var(--border-subtle)] pt-2.5">
                    <span className="font-mono-code text-[11px] text-[var(--text-tertiary)]">
                      {c.obs_count} 条观测 · {c.docs_count} 篇文本
                    </span>
                    <button
                      type="button"
                      disabled={activatingId === c.id}
                      onClick={() => handleSelectCampaign(c)}
                      className="inline-flex items-center gap-1.5 rounded-md bg-[var(--accent-primary)] px-2.5 py-1 text-xs font-medium text-[var(--accent-ink)] tactile-press"
                    >
                      <Play className="h-3 w-3" strokeWidth={1.5} />
                      {activatingId === c.id ? '装载中...' : '开启推演'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </motion.div>
    </div>
  );
};
