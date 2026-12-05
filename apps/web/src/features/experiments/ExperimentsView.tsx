import {
  Alert,
  Badge,
  Button,
  Checkbox,
  EmptyState,
  Label,
  Metric,
  PageHeader,
  RiskBadge,
  SegmentedControl,
  SelectField,
  StatusDot,
  Surface,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tabs,
  TabsList,
  TabsPanel,
  TabsTrigger,
} from '@cbr-maw/design-system';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import {
  AlertTriangle,
  ArrowUpRight,
  ChevronDown,
  Download,
  FlaskConical,
  Play,
  ShieldCheck,
  X,
} from 'lucide-react';
import type React from 'react';
import { useId, useMemo, useRef, useState } from 'react';
import {
  type ExperimentArmRow,
  type ExperimentReportResponse,
  experimentExportUrl,
  fetchBacktest,
  fetchCampaigns,
  fetchExperiments,
  runAblation,
} from '../../lib/api';
import { useSetSpace } from '../../lib/nav';
import { useCaseStore } from '../../store/case';
import { useRegisterPageContext, useRegisterViewContext } from '../../store/pageContext';
import { BacktestPanel } from './BacktestPanel';

type ExperimentsTab = 'ablation' | 'backtest';

const DEFAULT_DATES = ['2024-08-05', '2022-03-16', '2020-03-19'] as const;

const FALLBACK_DATE_LABELS: Record<string, string> = {
  '2024-08-05': '2024 日元套息逆转',
  '2022-03-16': '2022 美联储加息',
  '2020-03-19': '2020 全球疫情流动性',
  '2019-08-05': '2019 汇率破 7',
  '2018-06-19': '2018 贸易摩擦升级',
};

const BACKEND_LABEL: Record<ExperimentReportResponse['backend'], { label: string; tone: 'ok' | 'warn' }> = {
  real_llm: { label: 'real_llm', tone: 'ok' },
  deterministic_kernel: { label: 'deterministic_kernel', tone: 'ok' },
  partial: { label: 'partial（含降级/失败）', tone: 'warn' },
};

function findArm(rows: ExperimentArmRow[], keyword: string): ExperimentArmRow | undefined {
  return rows.find((r) => r.arm.includes(keyword));
}

function fmtSigned(value: number, digits = 4): string {
  const sign = value > 0 ? '+' : value < 0 ? '−' : '';
  return `${sign}${Math.abs(value).toFixed(digits)}`;
}

function fmtCi(ci: [number, number] | null): string {
  if (!ci) return '—';
  return `[${ci[0].toFixed(3)}, ${ci[1].toFixed(3)}]`;
}

export const ExperimentsView: React.FC = () => {
  const setSpace = useSetSpace();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const currentCard = useCaseStore((s) => s.currentCard);

  const [tab, setTab] = useState<ExperimentsTab>('ablation');
  const [preset, setPreset] = useState<'P1' | 'P2' | 'P3'>('P3');
  const [enableMiMemory, setEnableMiMemory] = useState(true);
  const [weakEvidence, setWeakEvidence] = useState(false);
  const [lockModels, setLockModels] = useState(true);
  const [dates, setDates] = useState<string[]>([...DEFAULT_DATES]);
  const [running, setRunning] = useState(false);
  const [selectedReportId, setSelectedReportId] = useState<string | null>(null);
  const [latestReport, setLatestReport] = useState<ExperimentReportResponse | null>(null);
  const [selectedArm, setSelectedArm] = useState<string | null>(null);
  const [runError, setRunError] = useState<string | null>(null);
  const runAbort = useRef<AbortController | null>(null);

  const tableCaptionId = useId();
  const miMemoryId = useId();
  const weakEvidenceId = useId();
  const lockModelsId = useId();
  const historySelectId = useId();

  const { data: campaigns = [] } = useQuery({
    queryKey: ['campaigns'],
    queryFn: fetchCampaigns,
    staleTime: 5 * 60_000,
  });

  const { data: sessionExperiments = [] } = useQuery({
    queryKey: ['experiments'],
    queryFn: fetchExperiments,
    staleTime: 30_000,
  });

  const backtestQuery = useQuery({
    queryKey: ['backtest'],
    queryFn: ({ signal }) => fetchBacktest(signal),
    enabled: false,
  });

  // 合并会话内刚跑完的报告与服务端缓存列表，避免切页后结果丢失
  const reports = useMemo(() => {
    const map = new Map<string, ExperimentReportResponse>();
    if (latestReport) map.set(latestReport.experiment_id, latestReport);
    for (const item of sessionExperiments) {
      if (!map.has(item.experiment_id)) map.set(item.experiment_id, item);
    }
    return [...map.values()];
  }, [latestReport, sessionExperiments]);

  const activeReport = useMemo(() => {
    if (reports.length === 0) return null;
    if (selectedReportId) {
      return reports.find((r) => r.experiment_id === selectedReportId) ?? reports[0] ?? null;
    }
    return reports[0] ?? null;
  }, [reports, selectedReportId]);

  const rows = activeReport?.results ?? [];
  const collabRow = findArm(rows, '协同') ?? findArm(rows, 'collaborative');
  const singleRow = findArm(rows, '单智能体') ?? findArm(rows, 'single');

  const dateChoices = useMemo(() => {
    const list: Array<{ date: string; label: string; isBaseline?: boolean }> = [];
    const seen = new Set<string>();
    for (const c of campaigns) {
      const d = c.date || c.as_of.slice(0, 10);
      if (d && !seen.has(d)) {
        seen.add(d);
        list.push({ date: d, label: c.title });
      }
    }
    if (list.length === 0) {
      for (const [d, label] of Object.entries(FALLBACK_DATE_LABELS)) {
        seen.add(d);
        list.push({ date: d, label });
      }
    }
    if (currentCard) {
      const cardDate = currentCard.as_of.slice(0, 10);
      if (cardDate && !seen.has(cardDate)) {
        seen.add(cardDate);
        list.unshift({ date: cardDate, label: '当前研判时点', isBaseline: true });
      }
    }
    return list;
  }, [campaigns, currentCard]);

  const toggleDate = (target: string) => {
    setDates((prev) => {
      if (prev.includes(target)) {
        if (prev.length <= 1) return prev;
        return prev.filter((d) => d !== target);
      }
      return [...prev, target];
    });
  };

  const applyPresetDates = (mode: 'core3' | 'all5') => {
    if (mode === 'core3') {
      setDates([...DEFAULT_DATES]);
      return;
    }
    const all = dateChoices.filter((d) => !d.isBaseline).map((d) => d.date);
    if (all.length > 0) setDates(all);
  };

  const handleRun = async () => {
    const controller = new AbortController();
    runAbort.current = controller;
    setRunning(true);
    setRunError(null);
    setSelectedArm(null);
    try {
      const data = await runAblation(
        {
          preset,
          arms: ['single', 'independent', 'collaborative'],
          weak_evidence: weakEvidence,
          enable_mi_memory: enableMiMemory,
          lock_models: lockModels,
          dates,
        },
        controller.signal,
      );
      if (data.error) {
        setRunError(data.error);
        return;
      }
      setLatestReport(data);
      setSelectedReportId(data.experiment_id);
      await queryClient.invalidateQueries({ queryKey: ['experiments'] });
    } catch (err) {
      if (!controller.signal.aborted) {
        setRunError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      runAbort.current = null;
      setRunning(false);
    }
  };

  const handleCancelRun = () => {
    runAbort.current?.abort();
    runAbort.current = null;
    setRunning(false);
    setRunError('已取消实验');
  };

  useRegisterPageContext(
    'experiments',
    tab === 'ablation' ? '研究 · 多主体消融' : '研究 · 历史危机回测',
    tab === 'ablation'
      ? activeReport
        ? [
            { label: '实验', value: activeReport.experiment_id },
            { label: '命题', value: activeReport.preset },
            { label: '协同 L_action', value: collabRow ? collabRow.l_action.toFixed(4) : '—' },
            { label: '单臂 L_action', value: singleRow ? singleRow.l_action.toFixed(4) : '—' },
          ]
        : [
            { label: '命题', value: preset },
            { label: '时点', value: `${dates.length} 个` },
            { label: '记忆', value: enableMiMemory ? '开' : '关' },
            { label: '状态', value: running ? '运行中' : '未运行' },
          ]
      : backtestQuery.data?.summary
        ? [
            {
              label: '样本',
              value: `${backtestQuery.data.summary.available}/${backtestQuery.data.summary.total}`,
            },
            { label: '当日高压', value: String(backtestQuery.data.summary.predicted_high) },
            {
              label: '命中率',
              value:
                backtestQuery.data.summary.hit_rate === null
                  ? '—'
                  : `${(backtestQuery.data.summary.hit_rate * 100).toFixed(0)}%`,
            },
          ]
        : [{ label: '档案', value: `${campaigns.length || 5} 场危机` }],
  );

  useRegisterViewContext({
    resources: activeReport ? [`experiment://${activeReport.experiment_id}`] : [],
    selection: selectedArm ? { kind: 'row', uri: `arm://${selectedArm}` } : null,
  });

  const totalRounds = rows.reduce((sum, r) => sum + r.runs_ok + r.runs_failed, 0);
  const okRounds = rows.reduce((sum, r) => sum + r.runs_ok, 0);
  const lDelta = collabRow && singleRow ? collabRow.l_action - singleRow.l_action : null;
  const costRatio =
    collabRow && singleRow && singleRow.coordination_cost > 0
      ? collabRow.coordination_cost / singleRow.coordination_cost
      : null;

  const currentCardDate = currentCard?.as_of.slice(0, 10) ?? null;
  const currentCardInDates = currentCardDate ? dates.includes(currentCardDate) : false;

  const activeArmDetail = selectedArm ? (rows.find((r) => r.arm === selectedArm) ?? null) : null;

  return (
    <Tabs
      value={tab}
      onValueChange={(v) => setTab(v as ExperimentsTab)}
      className="@container/experiments flex h-full flex-col overflow-hidden"
    >
      <div className="shrink-0 border-b border-[var(--border-subtle)] bg-[var(--surface-base)]">
        <div className="mx-auto w-full max-w-[1240px] px-6 pt-5">
          <PageHeader
            title="研究"
            description="在同源数据与工具下对照单臂、独立与协同，并回测历史危机。"
            badges={
              tab === 'ablation' ? (
                activeReport ? (
                  <Badge tone={BACKEND_LABEL[activeReport.backend].tone}>
                    {BACKEND_LABEL[activeReport.backend].label}
                    <span className="text-[var(--text-tertiary)]">·</span>
                    <span className="font-mono-code">{activeReport.experiment_id}</span>
                  </Badge>
                ) : (
                  <Badge tone="neutral">S / I / C 对照</Badge>
                )
              ) : (
                <Badge tone={backtestQuery.data ? 'ok' : 'neutral'}>
                  确定性 · 零 Token
                  {backtestQuery.data?.summary ? (
                    <>
                      <span className="text-[var(--text-tertiary)]">·</span>
                      {backtestQuery.data.summary.available}/{backtestQuery.data.summary.total} 场
                    </>
                  ) : null}
                </Badge>
              )
            }
            actions={
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="secondary" size="md" onClick={() => setSpace('investigation')}>
                  <FlaskConical className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
                  返回研判
                </Button>
                {tab === 'ablation' ? (
                  <>
                    {running ? (
                      <Button variant="danger" size="md" onClick={handleCancelRun}>
                        <X className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
                        取消
                      </Button>
                    ) : null}
                    <Button variant="primary" size="md" onClick={() => void handleRun()} loading={running}>
                      {!running && <Play className="size-3.5" strokeWidth={1.8} aria-hidden="true" />}
                      {running ? `运行中（${dates.length}×3 轮）` : '运行实验'}
                    </Button>
                  </>
                ) : (
                  <Button
                    variant="primary"
                    size="md"
                    onClick={() => void backtestQuery.refetch()}
                    loading={backtestQuery.isFetching}
                  >
                    {!backtestQuery.isFetching && (
                      <Play className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
                    )}
                    {backtestQuery.isFetching ? '计算中' : backtestQuery.data ? '重跑回测' : '运行回测'}
                  </Button>
                )}
              </div>
            }
          />

          <TabsList ariaLabel="研究模式" className="mt-4 border-b-0">
            <TabsTrigger value="ablation">多主体消融</TabsTrigger>
            <TabsTrigger value="backtest">历史危机回测</TabsTrigger>
          </TabsList>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain [scrollbar-gutter:stable]">
        <div className="mx-auto w-full max-w-[1240px] px-6 py-5">
          <TabsPanel value="backtest">
            <BacktestPanel
              data={backtestQuery.data}
              isLoading={backtestQuery.isLoading}
              isFetching={backtestQuery.isFetching}
              error={backtestQuery.error}
              campaigns={campaigns}
              onRun={() => void backtestQuery.refetch()}
            />
          </TabsPanel>

          <TabsPanel value="ablation" className="space-y-4">
            {runError ? (
              <Alert
                tone="danger"
                icon={<AlertTriangle className="size-4" strokeWidth={1.6} aria-hidden="true" />}
                title="实验运行失败"
              >
                {runError}
              </Alert>
            ) : null}

            {currentCard ? (
              <Surface padding="sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className="text-meta text-[var(--text-tertiary)]">研判基线</span>
                    <RiskBadge level={currentCard.risk_level} />
                    <span className="truncate text-dense font-medium text-[var(--text-primary)]">
                      {currentCard.headline}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {currentCardDate ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => toggleDate(currentCardDate)}
                        aria-pressed={currentCardInDates}
                      >
                        {currentCardInDates ? '已加入' : '加入实验'}
                      </Button>
                    ) : null}
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        void navigate({
                          to: '/$space',
                          params: { space: 'investigation' },
                          search: { run: currentCard.run_id },
                        });
                      }}
                    >
                      决策卡
                      <ArrowUpRight className="size-3.5" strokeWidth={1.6} aria-hidden="true" />
                    </Button>
                  </div>
                </div>
                <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-meta text-[var(--text-tertiary)]">
                  <span className="font-mono-code tabular-nums">
                    CFSI {currentCard.cfsi_value?.toFixed(1) ?? '—'}
                  </span>
                  <span className="font-mono-code tabular-nums">
                    置信度 {currentCard.confidence.toFixed(2)}
                  </span>
                  <span className="font-mono-code tabular-nums">
                    L_action {currentCard.loss.weighted_action_loss}
                  </span>
                  <span className="font-mono-code tabular-nums">{currentCard.as_of.slice(0, 10)}</span>
                </div>
              </Surface>
            ) : null}

            <section aria-label="消融实验配置">
              <Surface padding="sm" className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-2.5 text-dense">
                    <div className="flex items-center gap-2">
                      <span className="text-[var(--text-tertiary)]">命题组</span>
                      <SegmentedControl
                        ariaLabel="命题组"
                        value={preset}
                        onChange={setPreset}
                        options={[
                          { value: 'P1', label: 'P1' },
                          { value: 'P2', label: 'P2' },
                          { value: 'P3', label: 'P3' },
                        ]}
                      />
                    </div>

                    <Label
                      htmlFor={miMemoryId}
                      className="flex min-h-7 cursor-default items-center gap-2 font-normal"
                    >
                      <Checkbox
                        id={miMemoryId}
                        checked={enableMiMemory}
                        onChange={(e) => setEnableMiMemory(e.target.checked)}
                      />
                      三库记忆 (MI/LLR/HLR)
                    </Label>

                    <Label
                      htmlFor={weakEvidenceId}
                      className="flex min-h-7 cursor-default items-center gap-2 font-normal"
                    >
                      <Checkbox
                        id={weakEvidenceId}
                        checked={weakEvidence}
                        onChange={(e) => setWeakEvidence(e.target.checked)}
                      />
                      弱证据压力
                    </Label>

                    <Label
                      htmlFor={lockModelsId}
                      className="flex min-h-7 cursor-default items-center gap-2 font-normal"
                    >
                      <Checkbox
                        id={lockModelsId}
                        checked={lockModels}
                        onChange={(e) => setLockModels(e.target.checked)}
                      />
                      锁定同模型
                    </Label>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {reports.length > 1 ? (
                      <div className="flex items-center gap-1.5">
                        <label htmlFor={historySelectId} className="text-meta text-[var(--text-tertiary)]">
                          批次
                        </label>
                        <SelectField
                          id={historySelectId}
                          value={activeReport?.experiment_id ?? ''}
                          onChange={(e) => {
                            setSelectedReportId(e.target.value);
                            setSelectedArm(null);
                          }}
                          className="h-7 w-auto py-0 text-meta"
                        >
                          {reports.map((rep) => (
                            <option key={rep.experiment_id} value={rep.experiment_id}>
                              {rep.experiment_id} · {rep.preset} ({rep.config.dates.length} 日)
                            </option>
                          ))}
                        </SelectField>
                      </div>
                    ) : (
                      <StatusDot
                        tone={activeReport ? (activeReport.backend === 'partial' ? 'warn' : 'ok') : 'neutral'}
                        label={activeReport ? activeReport.backend : '未运行'}
                      />
                    )}

                    {activeReport ? (
                      <div className="flex items-center gap-1">
                        {(['md', 'csv', 'latex'] as const).map((fmt) => (
                          <a
                            key={fmt}
                            href={experimentExportUrl(activeReport.experiment_id, fmt)}
                            download={`${activeReport.experiment_id}.${fmt === 'latex' ? 'tex' : fmt}`}
                            className="inline-flex h-7 items-center gap-1 rounded-md border border-[var(--border-default)] px-2 font-mono-code text-meta text-[var(--text-secondary)] transition-colors duration-[var(--dur-fast)] hover:border-[var(--border-strong)] hover:bg-[var(--surface-elevated)] hover:text-[var(--text-primary)]"
                          >
                            <Download className="size-3" strokeWidth={1.7} aria-hidden="true" />
                            {fmt.toUpperCase()}
                          </a>
                        ))}
                      </div>
                    ) : null}
                  </div>
                </div>

                <div className="border-t border-[var(--border-subtle)] pt-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-meta">
                      <span className="text-[var(--text-tertiary)]">时点</span>
                      <span className="font-mono-code tabular-nums text-[var(--text-secondary)]">
                        {dates.length} 个 × 3 臂（{dates.length * 3} 轮）
                      </span>
                      {dates.length < 5 ? (
                        <span className="text-[var(--text-tertiary)]">（n &lt; 5 不算 p 值）</span>
                      ) : (
                        <Badge tone="ok" pill={false}>
                          n ≥ 5 可算 p 值
                        </Badge>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <Button variant="ghost" size="sm" onClick={() => applyPresetDates('core3')}>
                        3 场核心
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => applyPresetDates('all5')}>
                        全部 5 场
                      </Button>
                    </div>
                  </div>

                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {dateChoices.map((choice) => {
                      const active = dates.includes(choice.date);
                      return (
                        <button
                          key={choice.date}
                          type="button"
                          aria-pressed={active}
                          onClick={() => toggleDate(choice.date)}
                          className={`inline-flex min-h-7 items-center gap-1.5 rounded-md border px-2.5 py-1 text-meta transition-colors duration-[var(--dur-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] active:scale-[0.985] ${
                            active
                              ? 'border-[var(--border-strong)] bg-[var(--surface-elevated)] font-medium text-[var(--text-primary)]'
                              : 'border-[var(--border-subtle)] bg-[var(--surface-inset)] text-[var(--text-tertiary)] hover:border-[var(--border-default)] hover:text-[var(--text-secondary)]'
                          }`}
                        >
                          <span className="font-mono-code tabular-nums">{choice.date}</span>
                          <span className="text-[var(--text-tertiary)]">·</span>
                          <span>{choice.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </Surface>
            </section>

            {activeReport ? (
              <section aria-label="核心对比摘要">
                <div className="grid grid-cols-2 gap-3 @2xl/experiments:grid-cols-4">
                  <Metric
                    label="协同 L_action"
                    value={collabRow ? collabRow.l_action.toFixed(4) : '—'}
                    delta={lDelta !== null ? { value: lDelta, convention: 'intl' } : null}
                    subtext={
                      singleRow
                        ? `单臂 ${singleRow.l_action.toFixed(4)} · p = ${singleRow.p_value ?? '—'}`
                        : '暂无单臂对照'
                    }
                  />
                  <Metric
                    label="草稿拒绝率"
                    value={collabRow ? `${(collabRow.draft_rejection_rate * 100).toFixed(1)}%` : '—'}
                    subtext={
                      singleRow
                        ? `单臂 ${(singleRow.draft_rejection_rate * 100).toFixed(1)}%`
                        : '无据主张拦截比例'
                    }
                  />
                  <Metric
                    label="协同成本 μ·C"
                    value={collabRow ? collabRow.coordination_cost.toFixed(4) : '—'}
                    subtext={
                      costRatio !== null
                        ? `单臂 ${singleRow?.coordination_cost.toFixed(4)}（${costRatio.toFixed(2)}×）`
                        : singleRow
                          ? `单臂 ${singleRow.coordination_cost.toFixed(4)}`
                          : '耗时与 token 加权'
                    }
                  />
                  <Metric
                    label="完成轮次"
                    value={`${okRounds}/${totalRounds}`}
                    subtext={
                      activeReport.harness_fingerprint
                        ? `prompt ${activeReport.harness_fingerprint.prompt_registry_hash.slice(0, 8)} · PIT ${activeReport.harness_fingerprint.pit_strict ? '严格' : '宽松'}`
                        : '未锁定指纹'
                    }
                  />
                </div>
              </section>
            ) : null}

            {rows.length > 0 ? (
              <section
                aria-labelledby={tableCaptionId}
                className="surface-card max-h-[460px] overflow-auto overscroll-contain"
              >
                <Table>
                  <caption id={tableCaptionId} className="sr-only">
                    三臂消融实验核心指标与配对检验对照表
                  </caption>
                  <TableHeader sticky>
                    <TableRow>
                      <TableHead>实验臂</TableHead>
                      <TableHead align="right">L_action</TableHead>
                      <TableHead align="right">95% CI</TableHead>
                      <TableHead align="right">治理惩罚</TableHead>
                      <TableHead align="right">协同成本 μ·C</TableHead>
                      <TableHead align="right">旧 CBR 对照</TableHead>
                      <TableHead align="right">草稿拒绝率</TableHead>
                      <TableHead align="right">门槛完成率</TableHead>
                      <TableHead align="right">样本</TableHead>
                      <TableHead align="right">p 值</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rows.map((r) => {
                      const isSelected = selectedArm === r.arm;
                      return (
                        <TableRow
                          key={r.arm}
                          interactive
                          className={isSelected ? 'bg-[var(--surface-elevated)]' : undefined}
                        >
                          <TableCell rowHeader className="whitespace-nowrap">
                            <button
                              type="button"
                              aria-expanded={isSelected}
                              onClick={() => setSelectedArm(isSelected ? null : r.arm)}
                              className="inline-flex items-center gap-1.5 rounded-sm text-left font-medium text-[var(--text-primary)] transition-colors hover:text-[var(--info-ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
                            >
                              <ChevronDown
                                className={`size-3.5 text-[var(--text-tertiary)] transition-transform duration-[var(--dur-fast)] ${
                                  isSelected ? 'rotate-180 text-[var(--text-primary)]' : ''
                                }`}
                                strokeWidth={1.7}
                                aria-hidden="true"
                              />
                              <span>{r.arm}</span>
                            </button>
                          </TableCell>
                          <TableCell mono align="right" className="whitespace-nowrap">
                            {r.l_action.toFixed(4)}
                          </TableCell>
                          <TableCell mono align="right" muted className="whitespace-nowrap">
                            {fmtCi(r.ci_95)}
                          </TableCell>
                          <TableCell mono align="right" className="whitespace-nowrap">
                            {r.governance_penalty.toFixed(4)}
                          </TableCell>
                          <TableCell mono align="right" className="whitespace-nowrap">
                            {r.coordination_cost.toFixed(4)}
                          </TableCell>
                          <TableCell mono align="right" muted className="whitespace-nowrap">
                            {r.legacy_signal_loss.toFixed(4)}
                          </TableCell>
                          <TableCell mono align="right" className="whitespace-nowrap">
                            {(r.draft_rejection_rate * 100).toFixed(1)}%
                          </TableCell>
                          <TableCell mono align="right" className="whitespace-nowrap">
                            {r.evidence_gated_completion.toFixed(3)}
                          </TableCell>
                          <TableCell mono align="right" className="whitespace-nowrap">
                            {r.samples}
                            {r.runs_failed > 0 ? (
                              <span className="ml-1 text-[var(--warn-ink)]">({r.runs_failed} 失败)</span>
                            ) : null}
                          </TableCell>
                          <TableCell mono align="right" className="whitespace-nowrap">
                            {r.p_value !== null ? r.p_value.toFixed(4) : '—'}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </section>
            ) : (
              <section aria-label="三臂消融指标对照">
                <Surface>
                  <EmptyState
                    icon={<FlaskConical className="size-6" strokeWidth={1.5} />}
                    title="暂无实验结果"
                    description={`已选 ${dates.length} 个时点，点击运行单臂 (S)、独立 (I) 与协同 (C) 三组对照。`}
                    action={
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => void handleRun()}
                        loading={running}
                      >
                        运行（{dates.length}×3 轮）
                      </Button>
                    }
                  />
                </Surface>
              </section>
            )}

            {activeArmDetail ? (
              <Surface padding="sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-body font-semibold text-[var(--text-primary)]">
                      {activeArmDetail.arm}
                    </span>
                    <Badge tone={activeArmDetail.runs_failed > 0 ? 'warn' : 'ok'} pill={false}>
                      成功 {activeArmDetail.runs_ok} / 失败 {activeArmDetail.runs_failed}
                    </Badge>
                  </div>
                  <Button size="sm" variant="ghost" onClick={() => setSelectedArm(null)}>
                    收起
                  </Button>
                </div>
                <div className="mt-2.5 grid grid-cols-2 gap-2.5 @2xl/experiments:grid-cols-4">
                  <Metric
                    label="L_action"
                    value={activeArmDetail.l_action.toFixed(4)}
                    subtext={`95% CI ${fmtCi(activeArmDetail.ci_95)}`}
                  />
                  <Metric
                    label="旧 CBR 损失"
                    value={activeArmDetail.legacy_signal_loss.toFixed(4)}
                    subtext={`差值 ${fmtSigned(activeArmDetail.l_action - activeArmDetail.legacy_signal_loss)}`}
                  />
                  <Metric
                    label="草稿拒绝率"
                    value={`${(activeArmDetail.draft_rejection_rate * 100).toFixed(1)}%`}
                    subtext={`门槛完成 ${activeArmDetail.evidence_gated_completion.toFixed(3)}`}
                  />
                  <Metric
                    label="配对 p 值"
                    value={activeArmDetail.p_value !== null ? activeArmDetail.p_value.toFixed(4) : '—'}
                    subtext={activeArmDetail.samples < 5 ? '样本 < 5 不算显著性' : '相对协同臂（正态近似）'}
                  />
                </div>
              </Surface>
            ) : null}

            {activeReport ? (
              <Surface padding="sm" className="space-y-2 bg-[var(--surface-inset)]">
                <div className="flex flex-wrap items-center gap-2 text-meta text-[var(--text-secondary)]">
                  <ShieldCheck
                    className="size-3.5 text-[var(--ok-ink)]"
                    strokeWidth={1.7}
                    aria-hidden="true"
                  />
                  <span className="font-medium text-[var(--text-primary)]">运行说明</span>
                  {activeReport.harness_fingerprint ? (
                    <span className="font-mono-code text-[var(--text-tertiary)]">
                      tools={activeReport.harness_fingerprint.tool_registry_version} · jev=
                      {activeReport.harness_fingerprint.jev_version ?? 'off'} · pit_strict=
                      {String(activeReport.harness_fingerprint.pit_strict)}
                    </span>
                  ) : null}
                </div>
                <p className="text-meta leading-relaxed text-pretty text-[var(--text-tertiary)]">
                  {activeReport.honesty_note}
                </p>
              </Surface>
            ) : null}

            <details className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-3 py-2 text-meta text-[var(--text-secondary)]">
              <summary className="cursor-default select-none font-medium text-[var(--text-primary)]">
                口径说明
              </summary>
              <dl className="mt-2 grid grid-cols-1 gap-x-6 gap-y-1.5 border-t border-[var(--border-subtle)] pt-2 @2xl/experiments:grid-cols-2">
                <div>
                  <dt className="font-medium text-[var(--text-secondary)]">L_action 与旧对照</dt>
                  <dd className="mt-0.5 leading-relaxed text-[var(--text-tertiary)]">
                    按三主体离散行动计算加权损失，并保留旧信号损失列作对照。
                  </dd>
                </div>
                <div>
                  <dt className="font-medium text-[var(--text-secondary)]">草稿拒绝率</dt>
                  <dd className="mt-0.5 leading-relaxed text-[var(--text-tertiary)]">
                    统计覆写前因缺乏合法 evidence_id 被拦截的主张比例。
                  </dd>
                </div>
                <div>
                  <dt className="font-medium text-[var(--text-secondary)]">样本门槛与零结果</dt>
                  <dd className="mt-0.5 leading-relaxed text-[var(--text-tertiary)]">
                    n &lt; 5 时 p 值留空；降级或不显著均如实记录，不补默认值。
                  </dd>
                </div>
                <div>
                  <dt className="font-medium text-[var(--text-secondary)]">同模型锁定</dt>
                  <dd className="mt-0.5 leading-relaxed text-[var(--text-tertiary)]">
                    开启后三臂共用同一模型端点，只对照协同流程、记忆与证据开关。
                  </dd>
                </div>
              </dl>
            </details>
          </TabsPanel>
        </div>
      </div>
    </Tabs>
  );
};
