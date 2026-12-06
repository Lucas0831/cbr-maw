import type { EvidenceItem, RoleId } from '@cbr-maw/contracts';
import { Alert, Badge, Button, RiskBadge, Select, Tooltip, cn, riskMeta } from '@cbr-maw/design-system';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Play,
  ShieldAlert,
  Square,
  XCircle,
} from 'lucide-react';
import React, { useState } from 'react';
import {
  addAnnotation,
  addReview,
  createAgentSession,
  fetchAnnotations,
  fetchInvestigation,
  fetchInvestigationSnapshots,
  fetchRunEvents,
  submitHitl,
} from '../../lib/api';
import { useSetSpace } from '../../lib/nav';
import type { Search } from '../../router';
import { useAgentSessionStore } from '../../store/agentSession';
import { useCaseStore } from '../../store/case';
import { useChatStore } from '../../store/chat';
import { useRegisterPageActions } from '../../store/pageActions';
import { useRegisterPageContext, useRegisterViewContext } from '../../store/pageContext';
import { useRunStore } from '../../store/run';
import { EvidenceDrawer } from './EvidenceDrawer';
import { ModulePopover } from './ModulePopover';
import { ProcessBoard } from './ProcessBoard';
import {
  ActorPanel,
  AnnotationPanel,
  ConfidencePanel,
  ConflictPanel,
  CoveragePanel,
  EvidencePanel,
  ReviewPanel,
  VerificationPanel,
} from './panels';

const MODE_OPTIONS = [
  { value: 'collaborative', label: '三主体协同', hint: '各自分析，再对证据出联合结论' },
  { value: 'independent', label: '三主体独立对照', hint: '各自出卡，不做冲突仲裁' },
  { value: 'single', label: '单智能体基准', hint: '实验对照，不做协同' },
] as const;

type PanelKey = 'actor' | 'conflict' | 'confidence' | 'verification' | 'coverage' | 'annotation' | 'review' | 'evidence';

const PANEL_TITLE: Record<PanelKey, string> = {
  actor: '主体结论',
  conflict: '跨主体分歧',
  confidence: '置信度分解',
  verification: '核验清单',
  coverage: '损失与覆盖',
  annotation: '研判标注',
  review: '复核签批',
  evidence: '证据清单',
};

/** 摘要条芯片：所有档案模块都从这里或画布节点打开。 */
const Chip: React.FC<{
  label: string;
  value?: string;
  tone?: 'neutral' | 'ok' | 'warn' | 'danger' | 'info';
  onClick?: () => void;
  active?: boolean;
}> = ({ label, value, tone = 'neutral', onClick, active }) => (
  <button
    type="button"
    onClick={onClick}
    className={cn(
      'inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-meta transition-colors duration-[var(--dur-fast)]',
      tone === 'ok'
        ? 'border-[var(--ok-border)] bg-[var(--ok-tint)] text-[var(--ok-ink)]'
        : tone === 'warn'
          ? 'border-[var(--warn-border)] bg-[var(--warn-tint)] text-[var(--warn-ink)]'
          : tone === 'danger'
            ? 'border-[var(--danger-border)] bg-[var(--danger-tint)] text-[var(--danger-ink)]'
            : tone === 'info'
              ? 'border-[var(--info-border)] bg-[var(--info-tint)] text-[var(--info-ink)]'
              : 'border-[var(--border-default)] bg-[var(--surface-inset)] text-[var(--text-secondary)]',
      active ? 'border-[var(--border-strong)] ring-1 ring-[var(--focus-ring)]' : 'hover:border-[var(--border-strong)]',
    )}
  >
    <span>{label}</span>
    {value ? <span className="font-mono-code tabular-nums">{value}</span> : null}
  </button>
);

export const InvestigationView: React.FC = () => {
  const setSpace = useSetSpace();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const { asOf, setAsOf, analysisMode, setAnalysisMode, currentCard, setCurrentCard, inspectedEvidence, setInspectedEvidence } =
    useCaseStore();

  const sessionId = useAgentSessionStore((s) => s.activeSessionId);
  const startInvestigation = useChatStore((s) => s.startInvestigation);
  const stopChat = useChatStore((s) => s.stop);

  const {
    isRunning,
    runEvents,
    snapshots,
    roleStreams,
    hoverRole,
    focusRole,
    setRunEvents,
    setSnapshots,
    setHoverRole,
    setFocusRole,
  } = useRunStore();

  const search = useSearch({ strict: false }) as Partial<Search>;

  const [runError, setRunError] = useState<string | null>(null);
  const [annBusy, setAnnBusy] = useState(false);
  const [reviewComment, setReviewComment] = useState('');
  const [hitlBusy, setHitlBusy] = useState(false);
  const [hitlMsg, setHitlMsg] = useState<string | null>(null);
  const [openPanel, setOpenPanel] = useState<PanelKey | null>(null);
  const [actorRole, setActorRole] = useState<RoleId>('regulator');

  const runId = currentCard?.run_id;
  const resumeStage = runEvents[runEvents.length - 1]?.stage ?? null;

  useRegisterPageContext(
    'investigation',
    currentCard ? `研判 ${currentCard.run_id.slice(-8)}` : '协同研判',
    currentCard
      ? [
          { label: '定级', value: riskMeta(currentCard.risk_level).short },
          {
            label: 'CFSI',
            value: typeof currentCard.cfsi_value === 'number' ? currentCard.cfsi_value.toFixed(1) : '—',
          },
          { label: '冲突', value: String(currentCard.verification.unresolved_conflicts) },
          { label: '证据', value: String(currentCard.evidence.length) },
          {
            label: '模式',
            value: MODE_OPTIONS.find((option) => option.value === analysisMode)?.label ?? analysisMode,
          },
        ]
      : [{ label: '时点', value: new Date(asOf).toLocaleDateString('zh-CN') }],
  );

  useRegisterViewContext({
    resources: currentCard ? [`run://${currentCard.run_id}`] : [],
    selection: inspectedEvidence ? { kind: 'evidence', uri: `ev://${inspectedEvidence.evidence_id}` } : null,
  });

  const { data: annData } = useQuery({
    queryKey: ['annotations', runId],
    queryFn: () => fetchAnnotations(runId as string),
    enabled: Boolean(runId),
  });
  const annList = annData?.annotations ?? [];

  const { data: linkedCard } = useQuery({
    queryKey: ['investigation', search.run],
    queryFn: () => fetchInvestigation(search.run as string),
    enabled: Boolean(search.run) && currentCard?.run_id !== search.run,
  });
  React.useEffect(() => {
    if (linkedCard) setCurrentCard(linkedCard);
  }, [linkedCard, setCurrentCard]);

  // 历史回放：事件与阶段快照分开取，快照只含阶段产物。
  const { data: historicalEvents } = useQuery({
    queryKey: ['run-events', search.run],
    queryFn: () => fetchRunEvents(search.run as string),
    enabled: Boolean(search.run) && !isRunning,
    staleTime: 60_000,
  });
  React.useEffect(() => {
    if (historicalEvents && !isRunning) setRunEvents(historicalEvents);
  }, [historicalEvents, isRunning, setRunEvents]);

  const { data: historicalSnapshots } = useQuery({
    queryKey: ['run-snapshots', search.run],
    queryFn: () => fetchInvestigationSnapshots(search.run as string),
    enabled: Boolean(search.run) && !isRunning,
    staleTime: 60_000,
  });
  React.useEffect(() => {
    if (historicalSnapshots && !isRunning) setSnapshots(historicalSnapshots);
  }, [historicalSnapshots, isRunning, setSnapshots]);

  React.useEffect(() => {
    if (!currentCard?.run_id) return;
    if (search.run === currentCard.run_id) return;
    void navigate({
      to: '/$space',
      params: { space: 'investigation' },
      search: (prev: Partial<Search>) => ({ ...prev, run: currentCard.run_id }),
      replace: true,
    });
  }, [currentCard?.run_id, search.run, navigate]);

  /** 页面按钮只触发隐藏 run：不产生可见用户消息，研判块出现在对话流里。 */
  const handleStart = async () => {
    setRunError(null);
    let id = sessionId;
    if (!id) {
      const created = await createAgentSession(`研判 ${new Date(asOf).toLocaleDateString('zh-CN')}`);
      useAgentSessionStore.getState().setActiveSessionId(created.id);
      id = created.id;
    }
    await startInvestigation(id, { asOf, mode: analysisMode });
  };

  const handleStop = () => {
    if (!sessionId) return;
    void stopChat(sessionId);
  };

  const handleAddAnnotation = async (text: string): Promise<boolean> => {
    if (!currentCard || !text.trim()) return false;
    setAnnBusy(true);
    try {
      const res = await addAnnotation(currentCard.run_id, {
        target: 'card',
        target_id: currentCard.run_id,
        text: text.trim(),
      });
      if (res.ok) {
        await queryClient.invalidateQueries({ queryKey: ['annotations', currentCard.run_id] });
        return true;
      }
      setRunError(res.error ?? '标注保存失败');
      return false;
    } finally {
      setAnnBusy(false);
    }
  };

  const handleHitl = async (status: 'approved' | 'rejected' | 'overridden'): Promise<string> => {
    if (!currentCard) return '当前没有可复核的研判';
    setHitlBusy(true);
    setHitlMsg(null);
    try {
      await addReview(currentCard.run_id, { decision: status, comment: reviewComment });
      const res = await submitHitl(currentCard.run_id, status);
      if ('error' in res) {
        setHitlMsg(res.error);
        return `裁决失败：${res.error}`;
      }
      setCurrentCard(res);
      setHitlMsg('裁决已记录');
      return `裁决已记录：${status}`;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setHitlMsg(message);
      return `裁决失败：${message}`;
    } finally {
      setHitlBusy(false);
    }
  };

  useRegisterPageActions([
    {
      id: 'page.investigation.start',
      label: '开始协同研判',
      risk: 'L1',
      enabled: !isRunning,
      run: () => handleStart().then(() => '已发起协同研判'),
    },
    {
      id: 'page.investigation.mode.collaborative',
      label: '切换到三主体协同',
      risk: 'L1',
      run: () => {
        setAnalysisMode('collaborative');
        return '已切换到三主体协同';
      },
    },
    {
      id: 'page.investigation.mode.independent',
      label: '切换到三主体独立对照',
      risk: 'L1',
      run: () => {
        setAnalysisMode('independent');
        return '已切换到三主体独立对照';
      },
    },
    {
      id: 'page.investigation.mode.single',
      label: '切换到单智能体基准',
      risk: 'L1',
      run: () => {
        setAnalysisMode('single');
        return '已切换到单智能体基准';
      },
    },
    {
      id: 'page.investigation.approve',
      label: '通过并归档研判',
      risk: 'L1',
      enabled: currentCard?.hitl_status === 'pending' && !hitlBusy,
      run: () => handleHitl('approved'),
    },
    {
      id: 'page.investigation.reject',
      label: '驳回研判',
      risk: 'L1',
      enabled: currentCard?.hitl_status === 'pending' && !hitlBusy,
      run: () => handleHitl('rejected'),
    },
    {
      id: 'page.investigation.request_evidence',
      label: '要求补证',
      risk: 'L1',
      enabled: currentCard?.hitl_status === 'pending' && !hitlBusy,
      run: () => handleHitl('overridden'),
    },
  ]);

  const pending: Array<{ key: string; label: string; panel: PanelKey }> = [];
  if (currentCard) {
    if (currentCard.hitl_status === 'pending') pending.push({ key: 'hitl', label: '人工裁决待办', panel: 'review' });
    if (currentCard.verification.unresolved_conflicts > 0)
      pending.push({
        key: 'conflicts',
        label: `${currentCard.verification.unresolved_conflicts} 项冲突未解决`,
        panel: 'conflict',
      });
    if (!currentCard.verification.passed) pending.push({ key: 'verification', label: '核验未通过', panel: 'verification' });
    if (currentCard.coverage && currentCard.coverage.tier !== 'official')
      pending.push({
        key: 'coverage',
        label: `${currentCard.coverage.dims_covered}/${currentCard.coverage.dims_total} 维覆盖`,
        panel: 'coverage',
      });
  }

  const panelOf = (key: PanelKey) => {
    if (!currentCard) return null;
    switch (key) {
      case 'actor':
        return <ActorPanel card={currentCard} role={actorRole} onInspectEvidence={setInspectedEvidence} />;
      case 'conflict':
        return <ConflictPanel card={currentCard} />;
      case 'confidence':
        return <ConfidencePanel card={currentCard} />;
      case 'verification':
        return (
          <VerificationPanel
            card={currentCard}
            onRerun={() => void handleStart()}
            onGoSettings={() => setSpace('settings')}
          />
        );
      case 'coverage':
        return (
          <CoveragePanel
            card={currentCard}
            onGoLibrary={() => setSpace('library')}
            onOpenResearch={() => setSpace('experiments')}
          />
        );
      case 'annotation':
        return <AnnotationPanel annotations={annList} annBusy={annBusy} onAdd={handleAddAnnotation} />;
      case 'review':
        return (
          <ReviewPanel
            card={currentCard}
            reviewComment={reviewComment}
            setReviewComment={setReviewComment}
            hitlBusy={hitlBusy}
            hitlMsg={hitlMsg}
            onHitl={(status) => void handleHitl(status)}
            onRerun={() => void handleStart()}
          />
        );
      case 'evidence':
        return <EvidencePanel card={currentCard} />;
      default:
        return null;
    }
  };

  const panelAnchor = (key: PanelKey, node: React.ReactNode, width = 380) => (
    <ModulePopover
      open={openPanel === key}
      onClose={() => setOpenPanel(null)}
      title={PANEL_TITLE[key]}
      anchor={node}
      width={key === 'review' ? 420 : width}
      side="bottom"
      align="end"
    >
      {panelOf(key)}
    </ModulePopover>
  );

  const primaryLabel = isRunning ? '停止研判' : currentCard?.hitl_status === 'pending' ? '复核签批' : currentCard ? '重新研判' : '开始协同研判';
  const onPrimary = () => {
    if (isRunning) {
      handleStop();
      return;
    }
    if (currentCard?.hitl_status === 'pending') {
      setOpenPanel('review');
      return;
    }
    void handleStart();
  };

  return (
    <section aria-label="研判工作台" className="relative flex h-full w-full flex-col overflow-hidden">
      {/* 上下文条：时点与协作模式 */}
      <div
        data-tutorial="investigation-context"
        className="flex shrink-0 flex-wrap items-center gap-2 border-b border-[var(--border-subtle)] bg-[var(--surface-base)] px-3 py-1.5"
      >
        <span className="text-meta text-[var(--text-tertiary)]">时点</span>
        <span className="text-dense tabular-nums text-[var(--text-secondary)]">
          {new Date(asOf).toLocaleString('zh-CN', { dateStyle: 'medium', timeStyle: 'short' })}
        </span>
        <Tooltip content="把分析时点拨回现在；刷新只重取当前时点" side="bottom">
          <Button variant="ghost" size="sm" className="h-6 px-1.5 text-meta" onClick={() => setAsOf(new Date().toISOString())}>
            回到当前
          </Button>
        </Tooltip>
        <span className="mx-0.5 h-4 w-px bg-[var(--border-subtle)]" aria-hidden />
        <span className="text-meta text-[var(--text-tertiary)]">协作模式</span>
        <Select
          value={analysisMode}
          onValueChange={(v) => setAnalysisMode(v as typeof analysisMode)}
          ariaLabel="协作模式"
          size="sm"
          options={MODE_OPTIONS.map((o) => ({ value: o.value, label: o.label, hint: o.hint }))}
        />
        <span className="ml-auto text-meta text-[var(--text-tertiary)]">
          {isRunning ? '侧边工作台正在协同思考，画布实时更新' : '研判过程即主视图；模块明细点开浮层查看'}
        </span>
      </div>

      {/* 摘要条：结论、概率、置信度、核验、待处理与唯一主操作 */}
      <div
        data-tutorial="investigation-summary"
        className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-[var(--border-subtle)] bg-[var(--surface-base)] px-3 py-2"
      >
        {currentCard ? (
          <>
            <RiskBadge level={currentCard.risk_level} />
            <span className="min-w-0 max-w-[46ch] truncate text-dense font-medium text-[var(--text-primary)]" title={currentCard.headline}>
              {currentCard.headline}
            </span>
            <span className="font-mono-code text-meta text-[var(--text-tertiary)]">
              CFSI {currentCard.cfsi_value?.toFixed(1) ?? '—'}
            </span>
            <span className="font-mono-code text-meta text-[var(--text-tertiary)]">提前期 {currentCard.lead_time_days} 日</span>
            <div className="flex items-center gap-1">
              {(
                [
                  ['5 日', currentCard.horizon_probs.h5],
                  ['10 日', currentCard.horizon_probs.h10],
                  ['20 日', currentCard.horizon_probs.h20],
                ] as const
              ).map(([label, v]) => (
                <span
                  key={label}
                  className="rounded bg-[var(--surface-inset)] px-1.5 py-0.5 text-meta text-[var(--text-secondary)]"
                >
                  {label} <span className="font-mono-code tabular-nums text-[var(--text-primary)]">{typeof v === 'number' ? `${(v * 100).toFixed(1)}%` : '—'}</span>
                </span>
              ))}
            </div>

            {panelAnchor(
              'confidence',
              <span className="inline-flex">
                <Chip
                  label="置信度"
                  value={currentCard.confidence.toFixed(2)}
                  tone={currentCard.confidence >= 0.75 ? 'ok' : currentCard.confidence >= 0.5 ? 'warn' : 'danger'}
                  active={openPanel === 'confidence'}
                  onClick={() => setOpenPanel(openPanel === 'confidence' ? null : 'confidence')}
                />
              </span>,
            )}

            {panelAnchor(
              'coverage',
              <span className="inline-flex">
                <Chip
                  label={currentCard.coverage ? currentCard.coverage.label : '覆盖'}
                  value={
                    currentCard.coverage
                      ? `${currentCard.coverage.dims_covered}/${currentCard.coverage.dims_total}`
                      : undefined
                  }
                  tone={
                    currentCard.coverage?.tier === 'official'
                      ? 'ok'
                      : currentCard.coverage?.tier === 'reference'
                        ? 'warn'
                        : 'danger'
                  }
                  active={openPanel === 'coverage'}
                  onClick={() => setOpenPanel(openPanel === 'coverage' ? null : 'coverage')}
                />
              </span>,
            )}

            {panelAnchor(
              'verification',
              <span className="inline-flex flex-wrap gap-1">
                {(
                  [
                    ['PIT 泄漏', currentCard.verification.pit_leakage_count === 0, String(currentCard.verification.pit_leakage_count)],
                    [
                      'LLM 自产数值',
                      currentCard.verification.numeric_consistency_ok,
                      currentCard.verification.numeric_consistency_ok ? '0' : '见核验',
                    ],
                    [
                      '证据绑定',
                      currentCard.verification.citation_ok,
                      currentCard.verification.citation_ok ? '100%' : '未达标',
                    ],
                    ['越权', currentCard.verification.permission_violations === 0, String(currentCard.verification.permission_violations)],
                  ] as const
                ).map(([label, ok, value]) => (
                  <span
                    key={label}
                    className={cn(
                      'inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-meta',
                      ok
                        ? 'border-[var(--ok-border)] bg-[var(--ok-tint)] text-[var(--ok-ink)]'
                        : 'border-[var(--danger-border)] bg-[var(--danger-tint)] text-[var(--danger-ink)]',
                    )}
                    title={`${label}：${value}`}
                  >
                    {ok ? <CheckCircle2 className="size-2.5" strokeWidth={2} /> : <XCircle className="size-2.5" strokeWidth={2} />}
                    {label} {value}
                  </span>
                ))}
              </span>,
            )}

            {panelAnchor(
              'annotation',
              <span className="inline-flex">
                <Chip
                  label="标注"
                  value={String(annList.length)}
                  active={openPanel === 'annotation'}
                  onClick={() => setOpenPanel(openPanel === 'annotation' ? null : 'annotation')}
                />
              </span>,
            )}

            {pending.length > 0 ? (
              <button
                type="button"
                onClick={() => setOpenPanel(pending[0]?.panel ?? null)}
                className="inline-flex items-center gap-1 rounded-md border border-[var(--warn-border)] bg-[var(--warn-tint)] px-1.5 py-0.5 text-meta text-[var(--warn-ink)] transition-colors duration-[var(--dur-fast)] hover:border-[var(--border-strong)]"
                title={pending.map((item) => item.label).join('；')}
              >
                <AlertTriangle className="size-2.5" strokeWidth={2} />
                待处理 {pending.length}
                <ChevronDown className="size-2.5" strokeWidth={2} />
              </button>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-md border border-[var(--ok-border)] bg-[var(--ok-tint)] px-1.5 py-0.5 text-meta text-[var(--ok-ink)]">
                <CheckCircle2 className="size-2.5" strokeWidth={2} />
                无待处理项
              </span>
            )}

            {panelAnchor('actor', <span aria-hidden className="inline-block size-0" />, 420)}
            {panelAnchor('conflict', <span aria-hidden className="inline-block size-0" />, 400)}
            {panelAnchor('evidence', <span aria-hidden className="inline-block size-0" />, 400)}
          </>
        ) : (
          <span className="text-dense text-[var(--text-tertiary)]">
            {isRunning ? '正在协同研判…' : '尚无决策档案。点击「开始协同研判」，过程会实时显示在画布与右侧对话里。'}
          </span>
        )}

        <div className="ml-auto flex shrink-0 items-center gap-2">
          {isRunning ? (
            <Badge tone="info" pill={false}>
              运行中
            </Badge>
          ) : null}
          <Button
            variant={isRunning ? 'danger' : 'primary'}
            size="md"
            onClick={onPrimary}
            data-tutorial="investigation-run"
          >
            {isRunning ? <Square className="size-3" strokeWidth={2} /> : <Play className="size-3" strokeWidth={1.8} />}
            {primaryLabel}
          </Button>
        </div>
      </div>

      {runError ? (
        <Alert
          tone="danger"
          className="mx-3 mt-2 shrink-0"
          icon={<ShieldAlert className="size-4" strokeWidth={1.6} />}
          title={runError}
          action={
            <Button variant="secondary" size="sm" onClick={() => void handleStart()}>
              {resumeStage ? `从 ${resumeStage} 重跑` : '重试'}
            </Button>
          }
        />
      ) : null}

      <div data-tutorial="investigation-process" className="min-h-0 flex-1 overflow-hidden p-3">
        <ProcessBoard
          events={runEvents}
          card={currentCard}
          isRunning={isRunning}
          snapshots={snapshots}
          roleStreams={roleStreams}
          hoverRole={hoverRole}
          focusRole={focusRole}
          onHoverRole={setHoverRole}
          onSelectActor={(role) => {
            setActorRole(role);
            setFocusRole(role);
            setOpenPanel('actor');
          }}
          onSelectStage={(panel) => setOpenPanel(panel as PanelKey)}
          onSelectConflict={() => setOpenPanel('conflict')}
          resumeStage={resumeStage}
          onResume={!isRunning ? () => void handleStart() : undefined}
        />
      </div>

      <EvidenceDrawer evidence={inspectedEvidence as EvidenceItem | null} onClose={() => setInspectedEvidence(null)} />
    </section>
  );
};
