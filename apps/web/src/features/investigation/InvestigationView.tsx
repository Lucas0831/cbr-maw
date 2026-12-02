import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  FileUp,
  Play,
  Send,
  ShieldAlert,
  X,
} from 'lucide-react';
import { A2uiSurfaceRenderer, useA2uiStore } from '@cbr-maw/a2ui-react';
import {
  addAnnotation,
  addReview,
  briefUrl,
  caseFileUrl,
  fetchAnnotations,
  fetchDataCards,
  type DataCard,
  fetchInvestigation,
  fetchInvestigations,
  runInvestigationStream,
  streamScholarChat,
  submitA2uiAction,
  submitHitl,
  uploadDroppedFile,
} from '../../lib/api';
import { useAppStore } from '../../store/useAppStore';

const RISK_STYLE: Record<string, { label: string; cls: string }> = {
  low: { label: '蓝色低风险', cls: 'border-[var(--ok-border)] bg-[var(--ok-tint)] text-[var(--ok-ink)]' },
  medium: { label: '黄色中度风险', cls: 'border-[var(--warn-border)] bg-[var(--warn-tint)] text-[var(--warn-ink)]' },
  high: { label: '橙色高风险', cls: 'border-[var(--warn-border)] bg-[var(--warn-tint)] text-[var(--warn-ink)]' },
  critical: { label: '红色极高风险', cls: 'border-[var(--danger-border)] bg-[var(--danger-tint)] text-[var(--danger-ink)]' },
};

export const InvestigationView: React.FC = () => {
  const {
    asOf,
    activeCampaign,
    analysisMode,
    isRunning,
    setIsRunning,
    runEvents,
    pushRunEvent,
    clearRunEvents,
    currentCard,
    setCurrentCard,
    inspectedEvidence,
    setInspectedEvidence,
    chatTurns,
    addChatTurn,
    appendToLastAssistant,
    setSpace,
  } = useAppStore();

  const applyA2ui = useA2uiStore((s) => s.applyMessage);
  const [chainExpanded, setChainExpanded] = useState(true);
  const [input, setInput] = useState('');
  const [dragging, setDragging] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);
  const [panelTab, setPanelTab] = useState<'card' | 'data' | 'history'>('card');
  const [dataCards, setDataCards] = useState<DataCard[]>([]);
  const [dataCardsError, setDataCardsError] = useState<string | null>(null);
  const [history, setHistory] = useState<Array<{ run_id: string; as_of: string; risk_level: string; headline: string }>>([]);
  const [annText, setAnnText] = useState('');
  const [annList, setAnnList] = useState<Array<{ id: string; text: string; created_at: string; author: string }>>([]);
  const [annBusy, setAnnBusy] = useState(false);
  const [reviewComment, setReviewComment] = useState('');
  const [hitlBusy, setHitlBusy] = useState(false);
  const [hitlMsg, setHitlMsg] = useState<string | null>(null);
  const runAbort = useRef<AbortController | null>(null);
  const chatAbort = useRef<AbortController | null>(null);

  const handleRunInvestigation = async () => {
    const controller = new AbortController();
    runAbort.current = controller;
    setIsRunning(true);
    setRunError(null);
    clearRunEvents();
    try {
      await runInvestigationStream({
        asOf,
        campaignId: activeCampaign?.id,
        mode: analysisMode,
        signal: controller.signal,
        onEvent: (ev) => pushRunEvent(ev),
        onCard: (card) => setCurrentCard(card),
        onError: (msg) => setRunError(msg),
      });
    } catch (err) {
      if (!controller.signal.aborted) {
        setRunError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      runAbort.current = null;
      setIsRunning(false);
    }
  };

  const loadDataCards = async () => {
    setDataCardsError(null);
    try {
      const res = await fetchDataCards(asOf);
      setDataCards(res.cards ?? []);
      if (res.error) setDataCardsError(res.error);
    } catch (err) {
      setDataCardsError(err instanceof Error ? err.message : String(err));
    }
  };

  const loadHistory = async () => {
    try {
      setHistory(await fetchInvestigations());
    } catch {
      setHistory([]);
    }
  };

  const handleCancelRun = () => {
    runAbort.current?.abort();
    runAbort.current = null;
    setIsRunning(false);
    setRunError('已取消本次研判（已产生的事件与证据保留）。');
  };

  const handleCancelChat = () => {
    chatAbort.current?.abort();
    chatAbort.current = null;
  };

  const loadAnnotations = async (runId: string) => {
    try {
      const res = await fetchAnnotations(runId);
      setAnnList(res.annotations ?? []);
    } catch {
      setAnnList([]);
    }
  };

  const handleAddAnnotation = async () => {
    if (!currentCard || !annText.trim()) return;
    setAnnBusy(true);
    try {
      const res = await addAnnotation(currentCard.run_id, {
        target: 'card',
        target_id: currentCard.run_id,
        text: annText.trim(),
      });
      if (res.ok) {
        setAnnText('');
        await loadAnnotations(currentCard.run_id);
      } else {
        setHitlMsg(res.error ?? '标注保存失败');
      }
    } finally {
      setAnnBusy(false);
    }
  };

  const handleHitl = async (status: 'approved' | 'rejected' | 'overridden') => {
    if (!currentCard) return;
    setHitlBusy(true);
    setHitlMsg(null);
    try {
      await addReview(currentCard.run_id, { decision: status, comment: reviewComment });
      const res = await submitHitl(currentCard.run_id, status);
      if ('error' in res) {
        setHitlMsg(res.error);
      } else {
        setCurrentCard(res);
        setHitlMsg(`裁决已记录：${status}`);
      }
    } catch (err) {
      setHitlMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setHitlBusy(false);
    }
  };

  const handleSendChat = async (questionText?: string) => {
    const q = (questionText ?? input).trim();
    if (!q) return;
    if (!questionText) setInput('');
    addChatTurn({ id: `u_${Date.now()}`, role: 'user', content: q });
    addChatTurn({ id: `a_${Date.now()}`, role: 'assistant', content: '' });

    let latestSurfaceId: string | undefined;
    const controller = new AbortController();
    chatAbort.current = controller;
    try {
      await streamScholarChat({
      question: q,
      contextCard: currentCard,
      history: chatTurns.map((t) => ({ role: t.role, content: t.content })),
      signal: controller.signal,
      onDelta: (d) => appendToLastAssistant(d),
      onA2ui: (msg) => {
        if (msg.type === 'createSurface') latestSurfaceId = msg.surfaceId;
        applyA2ui(msg);
        if (latestSurfaceId) appendToLastAssistant('', latestSurfaceId);
      },
      onError: (msg) => appendToLastAssistant(`\n[错误] ${msg}`),
      });
    } catch (err) {
      if (controller.signal.aborted) appendToLastAssistant('\n[已停止生成]');
      else appendToLastAssistant(`\n[错误] ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      chatAbort.current = null;
    }
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    addChatTurn({ id: `u_file_${Date.now()}`, role: 'user', content: `上传资料：《${file.name}》` });
    const res = await uploadDroppedFile(file);
    addChatTurn({
      id: `a_file_${Date.now()}`,
      role: 'assistant',
      content: res.summary ?? '文件已处理。',
    });
  };

  React.useEffect(() => {
    if (currentCard?.run_id) void loadAnnotations(currentCard.run_id);
    else setAnnList([]);
    // 标注只随研判编号变化而重新加载
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentCard?.run_id]);

  const riskBadge = currentCard ? RISK_STYLE[currentCard.risk_level] ?? RISK_STYLE.medium : null;

  return (
    <div
      className="relative flex h-full w-full overflow-hidden"
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={handleDrop}
    >
      {dragging && (
        <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center border-2 border-dashed border-[var(--info-solid)] bg-[var(--surface-sunken)]/85">
          <div className="flex flex-col items-center gap-2 text-sm font-medium text-[var(--info-ink)]">
            <FileUp className="h-8 w-8" strokeWidth={1.5} />
            <span>松开鼠标即可交由 Agent 自动清洗并入库（支持 CSV / Excel / PDF / 文本）</span>
          </div>
        </div>
      )}

      {/* 中间主区：Codex 推理链 + A2UI 对话流 + 底部输入框 */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--surface-base)] px-4 py-2.5">
          <div>
            <h2 className="text-xs font-semibold text-[var(--text-primary)]">
              {activeCampaign ? activeCampaign.title : '实时跨境金融风险协同研判'}
            </h2>
            <p className="font-mono-code text-[11px] text-[var(--text-tertiary)]">as_of = {asOf}</p>
          </div>
          <div className="flex items-center gap-2">
            {isRunning && (
              <button
                type="button"
                onClick={handleCancelRun}
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--danger-border)] px-3 py-1.5 text-xs font-medium text-[var(--danger-ink)] hover:bg-[var(--danger-tint)]"
              >
                <X className="h-3.5 w-3.5" strokeWidth={1.5} />
                <span>取消</span>
              </button>
            )}
            <button
              type="button"
              disabled={isRunning}
              onClick={handleRunInvestigation}
              className="inline-flex items-center gap-1.5 rounded-md bg-[var(--accent-primary)] px-3 py-1.5 text-xs font-medium text-[var(--accent-ink)] tactile-press disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5" strokeWidth={1.5} />
              <span>{isRunning ? '协同推演中...' : '开始协同研判'}</span>
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          {runError && (
            <div className="flex items-center justify-between rounded-lg border border-[var(--danger-border)] bg-[var(--danger-tint)] px-3.5 py-2.5 text-xs text-[var(--danger-ink)]">
              <div className="flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 shrink-0" strokeWidth={1.5} />
                <span>{runError}</span>
              </div>
              <button
                type="button"
                onClick={() => setSpace('settings')}
                className="rounded border border-[var(--danger-border)] px-2 py-0.5 text-[11px] font-medium hover:bg-[var(--danger-border)]/20"
              >
                前往设置
              </button>
            </div>
          )}

          {/* 五步协同推理链（Codex 折叠样式） */}
          <div className="surface-card overflow-hidden">
            <button
              type="button"
              onClick={() => setChainExpanded(!chainExpanded)}
              className="flex w-full items-center justify-between px-3.5 py-2.5 text-left hover:bg-[var(--surface-elevated)]/40"
            >
              <div className="flex items-center gap-2 text-xs font-medium text-[var(--text-primary)]">
                {chainExpanded ? <ChevronDown className="h-3.5 w-3.5" strokeWidth={1.5} /> : <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.5} />}
                <span>X-AlertAgent × R0–R5 协同推理链</span>
                <span className="font-mono-code text-[11px] text-[var(--text-tertiary)]">
                  {runEvents.length} 条事件
                </span>
              </div>
              {currentCard && (
                <span className="font-mono-code text-[11px] text-[var(--ok-ink)]">
                  已完成 · {(currentCard.total_latency_ms / 1000).toFixed(1)}s · {currentCard.total_tokens} tok
                </span>
              )}
            </button>

            {chainExpanded && (
              <div className="border-t border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3.5 py-2.5">
                {runEvents.length === 0 ? (
                  <p className="text-xs text-[var(--text-tertiary)]">
                    点击右上角「开始协同研判」，三主体将按严格时点约束并行取证并在此实时展示推理轨迹。
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {runEvents.map((ev, idx) => (
                      <div key={idx} className="flex items-start gap-2 text-xs">
                        <span className="mt-0.5 rounded bg-[var(--surface-elevated)] px-1.5 py-0.5 font-mono-code text-[10px] text-[var(--text-secondary)]">
                          {ev.stage}
                        </span>
                        <span className="text-[var(--text-secondary)]">{ev.message}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 推荐追问 Chips */}
          {activeCampaign?.suggested_prompts && chatTurns.length === 0 && (
            <div className="flex flex-wrap gap-2">
              {activeCampaign.suggested_prompts.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => handleSendChat(p)}
                  className="rounded-full border border-[var(--border-default)] bg-[var(--surface-base)] px-3 py-1 text-xs text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                >
                  {p}
                </button>
              ))}
            </div>
          )}

          {/* 对话流与严格 A2UI 渲染 */}
          <div className="space-y-3">
            {chatTurns.map((t) => (
              <div
                key={t.id}
                className={`rounded-lg p-3 text-xs leading-relaxed ${
                  t.role === 'user'
                    ? 'ml-12 border border-[var(--border-default)] bg-[var(--surface-elevated)] text-[var(--text-primary)]'
                    : 'mr-4 border border-[var(--border-subtle)] bg-[var(--surface-base)] text-[var(--text-secondary)]'
                }`}
              >
                <div className="whitespace-pre-wrap">{t.content || '...'}</div>
                {t.surfaceId && (
                  <A2uiSurfaceRenderer
                    surfaceId={t.surfaceId}
                    onAction={async (actionId, idempotencyKey) => {
                      const res = await submitA2uiAction(actionId, idempotencyKey);
                      addChatTurn({
                        id: `a_act_${Date.now()}`,
                        role: 'assistant',
                        content: res?.deduplicated
                          ? `动作 ${actionId} 已执行过（幂等键命中，未重复执行）。`
                          : `动作 ${actionId} 已执行。`,
                      });
                    }}
                  />
                )}
              </div>
            ))}
          </div>
        </div>

        {/* 底部 Codex 输入框 */}
        <div className="border-t border-[var(--border-default)] bg-[var(--surface-base)] p-3">
          <div className="flex items-center gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--surface-inset)] px-3 py-2 focus-within:border-[var(--border-strong)]">
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSendChat();
                }
              }}
              placeholder="追问任意结论、证据，或直接将 Excel / CSV / PDF 拖入窗口..."
              className="w-full bg-transparent text-xs text-[var(--text-primary)] outline-none placeholder:text-[var(--text-tertiary)]"
            />
            <button
              type="button"
              onClick={() => handleSendChat()}
              className="rounded-md bg-[var(--accent-primary)] p-1.5 text-[var(--accent-ink)] tactile-press"
              aria-label="发送"
            >
              <Send className="h-3.5 w-3.5" strokeWidth={1.5} />
            </button>
          </div>
        </div>
      </div>

      {/* 右侧固定 R5 综合决策面板 */}
      <aside className="hidden w-[420px] shrink-0 flex-col border-l border-[var(--border-default)] bg-[var(--surface-base)] lg:flex">
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-2.5">
          <div className="flex items-center gap-1">
            {(
              [
                ['card', '决策卡'],
                ['data', '数据卡'],
                ['history', '历史研判'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setPanelTab(id);
                  if (id === 'data') void loadDataCards();
                  if (id === 'history') void loadHistory();
                }}
                className={`rounded px-2 py-0.5 text-[11px] ${
                  panelTab === id
                    ? 'bg-[var(--surface-elevated)] font-medium text-[var(--text-primary)]'
                    : 'text-[var(--text-tertiary)] hover:text-[var(--text-secondary)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          {currentCard && (
            <div className="flex items-center gap-1">
              <Download className="h-3 w-3 text-[var(--text-tertiary)]" strokeWidth={1.5} />
              {(['md', 'json', 'jsonl'] as const).map((fmt) => (
                <a
                  key={fmt}
                  href={briefUrl(currentCard.run_id, fmt)}
                  download={`${currentCard.run_id}.${fmt}`}
                  className="rounded border border-[var(--border-default)] px-1.5 py-0.5 font-mono-code text-[10px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  {fmt}
                </a>
              ))}
              <a
                href={caseFileUrl(currentCard.run_id)}
                download={`${currentCard.run_id}.case.json`}
                title="自包含案卷：决策卡 + 原始观测 + 标注 + 哈希校验"
                className="rounded border border-[var(--info-border)] bg-[var(--info-tint)] px-1.5 py-0.5 font-mono-code text-[10px] text-[var(--info-ink)] hover:opacity-80"
              >
                案卷
              </a>
            </div>
          )}
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          {panelTab === 'data' && (
            <div className="space-y-2">
              {dataCardsError && (
                <div className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-tint)] px-3 py-2 text-[11px] text-[var(--danger-ink)]">
                  {dataCardsError}
                </div>
              )}
              {dataCards.length === 0 && !dataCardsError ? (
                <p className="text-xs text-[var(--text-tertiary)]">当前工作区尚无数据卡记录。</p>
              ) : (
                dataCards.map((c) => (
                  <div key={String(c.series_id)} className="surface-card p-2.5 text-[11px]">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-medium text-[var(--text-primary)]">{String(c.name ?? c.series_id)}</span>
                      <span className="shrink-0 font-mono-code text-[10px] text-[var(--text-tertiary)]">
                        {String(c.pit_grade ?? '')}
                      </span>
                    </div>
                    <div className="mt-1 font-mono-code text-[10px] text-[var(--text-tertiary)]">
                      {String(c.series_id)}
                    </div>
                    <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[var(--text-secondary)]">
                      <span>覆盖 {String(c.coverage_start ?? '—')} → {String(c.coverage_end ?? '—')}</span>
                      <span>发布滞后 {String(c.release_lag_days ?? '—')} 天</span>
                      <span>单位 {String(c.unit ?? '—')}</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {panelTab === 'history' && (
            <div className="space-y-2">
              {history.length === 0 ? (
                <p className="text-xs text-[var(--text-tertiary)]">暂无历史研判记录。</p>
              ) : (
                history.map((h) => (
                  <button
                    key={h.run_id}
                    type="button"
                    onClick={async () => {
                      try {
                        setCurrentCard(await fetchInvestigation(h.run_id));
                        setPanelTab('card');
                      } catch {
                        setRunError('加载历史研判失败');
                      }
                    }}
                    className="surface-card w-full p-2.5 text-left text-[11px] hover:border-[var(--border-strong)]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono-code text-[10px] text-[var(--text-tertiary)]">{h.as_of.slice(0, 10)}</span>
                      <span className="font-mono-code text-[10px] text-[var(--text-secondary)]">{h.risk_level}</span>
                    </div>
                    <div className="mt-1 line-clamp-2 text-[var(--text-secondary)]">{h.headline}</div>
                  </button>
                ))
              )}
            </div>
          )}

          {panelTab !== 'card' ? null : !currentCard ? (
            <div className="flex h-full flex-col items-center justify-center text-center text-xs text-[var(--text-tertiary)]">
              <p>运行协同研判后，此处将呈现：</p>
              <p className="mt-1">四级预警 · 三主体离散行动 · 冲突仲裁 · 证据溯源</p>
            </div>
          ) : (
            <>
              <div className="surface-card p-3">
                <div className="flex items-center justify-between">
                  <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${riskBadge?.cls}`}>
                    {riskBadge?.label}
                  </span>
                  <span className="font-mono-code text-xs tabular-nums text-[var(--text-secondary)]">
                    置信度 {currentCard.confidence}
                  </span>
                </div>
                <p className="mt-2 text-xs font-medium text-[var(--text-primary)]">{currentCard.headline}</p>
                <div className="mt-2 flex items-center gap-3 font-mono-code text-[11px] text-[var(--text-tertiary)]">
                  <span>CFSI: {currentCard.cfsi_value?.toFixed(2) ?? 'N/A'}</span>
                  <span>提前期: {currentCard.lead_time_days}日</span>
                  <span>L_action: {currentCard.loss.weighted_action_loss}</span>
                </div>
              </div>

              {/* 三主体离散行动 */}
              <div className="space-y-2">
                {currentCard.role_cards.map((rc) => (
                  <div key={rc.role} className="surface-card p-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-[var(--text-primary)]">{rc.display_name}</span>
                      <span className="rounded bg-[var(--surface-elevated)] px-2 py-0.5 font-mono-code text-[11px] text-[var(--text-primary)]">
                        {rc.action_label_zh} ({rc.recommended_action})
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-[var(--text-secondary)]">{rc.action_rationale}</p>
                    {rc.claims.length > 0 && (
                      <div className="mt-2 space-y-1 border-t border-[var(--border-subtle)] pt-2">
                        {rc.claims.slice(0, 3).map((cl) => (
                          <div key={cl.claim_id} className="flex items-start justify-between gap-2 text-[11px] text-[var(--text-secondary)]">
                            <span>{cl.text}</span>
                            <button
                              type="button"
                              onClick={() => {
                                const ev = currentCard.evidence.find((e) => e.evidence_id === cl.evidence_ids[0]);
                                if (ev) setInspectedEvidence(ev);
                              }}
                              className="shrink-0 font-mono-code text-[10px] text-[var(--info-ink)] hover:underline"
                            >
                              [{cl.evidence_ids[0]?.slice(0, 10)}]
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {/* 传导链 */}
              <div className="surface-card p-3">
                <div className="text-[11px] font-medium text-[var(--text-tertiary)]">跨市场风险传导链</div>
                <div className="mt-2 flex flex-wrap items-center gap-1">
                  {currentCard.transmission_chain.map((n, i) => (
                    <React.Fragment key={n}>
                      <span className="rounded bg-[var(--surface-inset)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)]">{n}</span>
                      {i < currentCard.transmission_chain.length - 1 && <ArrowRight className="h-3 w-3 text-[var(--text-tertiary)]" />}
                    </React.Fragment>
                  ))}
                </div>
              </div>

              {/* HITL 人工裁决：hitl_required 为真时必须有可操作入口 */}
              {currentCard.hitl_status === 'pending' && (
                <div className="rounded-lg border border-[var(--warn-border)] bg-[var(--warn-tint)] p-3">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--warn-ink)]">
                    <ShieldAlert className="h-3.5 w-3.5" strokeWidth={1.5} />
                    <span>需人工裁决（HITL）</span>
                  </div>
                  <ul className="mt-1.5 space-y-0.5 text-[11px] text-[var(--text-secondary)]">
                    {currentCard.hitl_reasons.map((r, i) => (
                      <li key={i}>· {r}</li>
                    ))}
                  </ul>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {(
                      [
                        ['approved', '批准'],
                        ['overridden', '覆盖'],
                        ['rejected', '驳回'],
                      ] as const
                    ).map(([status, label]) => (
                      <button
                        key={status}
                        type="button"
                        disabled={hitlBusy}
                        onClick={() => handleHitl(status)}
                        className="rounded-md border border-[var(--warn-border)] bg-[var(--surface-base)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] disabled:opacity-50"
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  {hitlMsg && <div className="mt-1.5 text-[11px] text-[var(--text-tertiary)]">{hitlMsg}</div>}
                </div>
              )}
              {currentCard.hitl_status !== 'none' && currentCard.hitl_status !== 'pending' && (
                <div className="surface-card px-3 py-2 text-[11px] text-[var(--text-secondary)]">
                  人工裁决状态：
                  <span className="font-mono-code font-medium text-[var(--text-primary)]">
                    {currentCard.hitl_status}
                  </span>
                </div>
              )}

              {/* 人工复核意见（审计链：只记录，不改写系统结论） */}
              {currentCard.hitl_status === 'pending' && (
                <input
                  value={reviewComment}
                  onChange={(e) => setReviewComment(e.target.value)}
                  placeholder="复核意见（可选，写入审计链）"
                  className="w-full rounded-md border border-[var(--border-default)] bg-[var(--surface-inset)] px-2.5 py-1.5 text-[11px] text-[var(--text-primary)] outline-none placeholder:text-[var(--text-tertiary)] focus:border-[var(--border-strong)]"
                />
              )}

              {/* 研判标注：长期留痕的核心 */}
              <div className="surface-card p-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-[var(--text-tertiary)]">研判标注</span>
                  <span className="font-mono-code text-[10px] text-[var(--text-tertiary)]">{annList.length} 条</span>
                </div>
                <div className="mt-2 flex items-center gap-1.5">
                  <input
                    value={annText}
                    onChange={(e) => setAnnText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        void handleAddAnnotation();
                      }
                    }}
                    placeholder="记录你的判断与理由（不影响系统结论）"
                    className="w-full rounded-md border border-[var(--border-default)] bg-[var(--surface-inset)] px-2.5 py-1.5 text-[11px] text-[var(--text-primary)] outline-none placeholder:text-[var(--text-tertiary)] focus:border-[var(--border-strong)]"
                  />
                  <button
                    type="button"
                    disabled={annBusy || !annText.trim()}
                    onClick={() => void handleAddAnnotation()}
                    className="shrink-0 rounded-md border border-[var(--border-default)] px-2 py-1 text-[10px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-40"
                  >
                    记录
                  </button>
                </div>
                {annList.length > 0 && (
                  <ul className="mt-2 space-y-1.5 border-t border-[var(--border-subtle)] pt-2">
                    {annList.slice(-5).reverse().map((a) => (
                      <li key={a.id} className="text-[11px] leading-relaxed text-[var(--text-secondary)]">
                        <span className="mr-1 font-mono-code text-[10px] text-[var(--text-tertiary)]">
                          {a.created_at.slice(5, 16).replace('T', ' ')}
                        </span>
                        {a.text}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* 5/10/20 日期限概率（PRD 5.1 要求分期限展示，不得混淆） */}
              <div className="surface-card p-3">
                <div className="text-[11px] font-medium text-[var(--text-tertiary)]">高压力状态概率（分期限）</div>
                <div className="mt-2 grid grid-cols-3 gap-2">
                  {(
                    [
                      ['5 日', currentCard.horizon_probs.h5],
                      ['10 日', currentCard.horizon_probs.h10],
                      ['20 日', currentCard.horizon_probs.h20],
                    ] as const
                  ).map(([label, v]) => (
                    <div key={label} className="rounded-md bg-[var(--surface-inset)] px-2 py-1.5">
                      <div className="text-[10px] text-[var(--text-tertiary)]">{label}</div>
                      <div className="mt-0.5 text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                        {typeof v === 'number' ? `${(v * 100).toFixed(1)}%` : '—'}
                      </div>
                    </div>
                  ))}
                </div>
                <div className="mt-2 flex items-center justify-between text-[10px] text-[var(--text-tertiary)]">
                  <span>
                    模态贡献 · 数值 {(() => {
                      const c = currentCard.modality_contrib;
                      return typeof c?.numeric === 'number' ? c.numeric.toFixed(2) : '—';
                    })()}
                    {' / '}文本 {(() => {
                      const c = currentCard.modality_contrib;
                      return typeof c?.text === 'number' ? c.text.toFixed(2) : '—';
                    })()}
                  </span>
                  <span>定量校验：{currentCard.quantitative_verified ? '已通过' : '未通过'}</span>
                </div>
              </div>

              {/* 驱动因素归因 */}
              <div className="surface-card p-3">
                <div className="text-[11px] font-medium text-[var(--text-tertiary)]">驱动因素归因</div>
                {currentCard.drivers && currentCard.drivers.length > 0 ? (
                  <ul className="mt-1.5 space-y-1 text-[11px] text-[var(--text-secondary)]">
                    {currentCard.drivers.map((d, i) => (
                      <li key={i} className="flex items-start justify-between gap-2">
                        <span>{d.name ?? String(d)}</span>
                        {typeof d.contribution === 'number' && (
                          <span className="shrink-0 font-mono-code text-[10px] tabular-nums text-[var(--text-tertiary)]">
                            {d.contribution.toFixed(3)}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-1.5 text-[11px] text-[var(--text-tertiary)]">
                    当前信号未提供驱动因素分解（kernel 返回 drivers 为空），如实留空而不填充占位值。
                  </p>
                )}
              </div>

              {/* 核验与系统限制 */}
              <div className="surface-card p-3 text-[11px] text-[var(--text-secondary)]">
                <div className="flex items-center gap-1.5 font-medium text-[var(--ok-ink)]">
                  <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.5} />
                  <span>PIT 泄漏: 0 · 越权拦截: {currentCard.verification.permission_violations}</span>
                </div>
                {currentCard.limitations.length > 0 && (
                  <ul className="mt-2 space-y-1 text-[var(--text-tertiary)]">
                    {currentCard.limitations.map((l, i) => (
                      <li key={i} className="flex items-start gap-1.5">
                        <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 text-[var(--warn-ink)]" />
                        <span>{l}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </>
          )}
        </div>
      </aside>

      {/* 证据溯源滑出抽屉 */}
      {inspectedEvidence && (
        <div className="fixed inset-y-0 right-0 z-40 w-96 border-l border-[var(--border-strong)] bg-[var(--surface-base)] p-4 shadow-2xl">
          <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-2.5">
            <span className="font-mono-code text-xs font-semibold text-[var(--text-primary)]">
              {inspectedEvidence.evidence_id}
            </span>
            <button
              type="button"
              onClick={() => setInspectedEvidence(null)}
              className="rounded p-1 text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
            >
              <X className="h-4 w-4" strokeWidth={1.5} />
            </button>
          </div>
          <div className="mt-3 space-y-2.5 text-xs">
            <div>
              <span className="text-[var(--text-tertiary)]">类型：</span>
              <span className="font-mono-code">{inspectedEvidence.kind}</span>
            </div>
            <div>
              <span className="text-[var(--text-tertiary)]">时点 (as_of)：</span>
              <span className="font-mono-code">{inspectedEvidence.as_of}</span>
            </div>
            {inspectedEvidence.value !== undefined && inspectedEvidence.value !== null && (
              <div>
                <span className="text-[var(--text-tertiary)]">确定性数值：</span>
                <span className="font-mono-code font-semibold text-[var(--text-primary)]">
                  {inspectedEvidence.value} {inspectedEvidence.unit}
                </span>
              </div>
            )}
            {inspectedEvidence.excerpt && (
              <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] p-3 text-[11px] leading-relaxed text-[var(--text-secondary)]">
                {inspectedEvidence.excerpt}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
