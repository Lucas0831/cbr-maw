import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  AblationFlagsSchema,
  type AgentCitation,
  type AgentMessage,
  type AgentMessagePart,
  type AgentRunSnapshot,
  type AgentToolTrace,
  type AnalysisMode,
  type CampaignMeta,
  CONTRACT_VERSION,
  type DecisionCard,
  type EvalPredictionResult,
  type InitStatus,
  type PendingAction,
  type RoleStreamEvent,
  type StageSnapshot,
} from '@cbr-maw/contracts';
import {
  AciGate,
  AnnotationStore,
  assessCoverage,
  BrainstormSandbox,
  buildCaseFile,
  computeHarnessFingerprint,
  computeHlrWeightUpdate,
  computeLedgerStats,
  computeMediaToneSeries,
  consolidate,
  createDecisionPort,
  createGatewayModel,
  DataPipeline,
  DEFAULT_NOTIFY_CONFIG,
  dispatchAlert,
  type ExperimentReport,
  ensureDataLayout,
  evaluateCards,
  evaluateMoeExperts,
  exportDecisionBriefMarkdown,
  exportExperimentReport,
  FileSecretStore,
  type HumanBridge,
  type HumanDecision,
  handleDroppedFile,
  InvestigationOrchestrator,
  InvestigationStoppedError,
  JevJudgeClient,
  loadRegistry,
  MonitorService,
  maskSecret,
  type NotifyConfig,
  ProposalInbox,
  parseOfflineFeaturePack,
  readJsonState,
  recall,
  resolveResearchUnit,
  runAblationExperiment,
  runExploreTurn,
  type SecretStore,
  SidecarSupervisor,
  SlotRouter,
  semanticize8Dimensions,
  ThreadStore,
  TrajectoryRecorder,
  writeJsonState,
} from '@cbr-maw/core';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { streamSSE } from 'hono/streaming';
import { AgentStore, newMessageId } from './agent/store.js';

/**
 * 允许访问本地 API 的来源：Electron 内置协议，或任意本机 dev 端口。
 * 远程网站（含 DNS 重绑定后的域名）仍然会被拒绝。
 */
function isAllowedOrigin(origin: string): boolean {
  if (origin === 'cbr-app://local') return true;
  try {
    const url = new URL(origin);
    return (
      (url.protocol === 'http:' || url.protocol === 'https:') &&
      (url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '[::1]')
    );
  } catch {
    return false;
  }
}
const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;

/** 上传文件名只保留基名与安全字符，避免 `../` 把文件写到收件箱之外。 */
function safeUploadName(raw: string): string {
  const base = path
    .basename(raw)
    .replace(/[^\w.\-()\u4e00-\u9fa5 ]+/g, '_')
    .trim();
  return base.slice(0, 120) || 'upload';
}

export interface CreateCbrAppOptions {
  repoRoot: string;
  dataHome: string;
  secretStore?: SecretStore;
  /** 桌面端注入：把告警交给 Electron 系统通知；服务端模式不提供。 */
  desktopNotifier?: (msg: { title: string; body: string; level: string; runId: string }) => void;
}

function zipRows(columns: string[] = [], rows: unknown[][] = []): Array<Record<string, unknown>> {
  return rows.map((r) => {
    const obj: Record<string, unknown> = {};
    columns.forEach((col, i) => {
      obj[col] = r[i];
    });
    return obj;
  });
}

/** Wilson 95% 区间；n=0 时返回 null，避免把「没有样本」写成 0%–100%。 */
function wilsonInterval(k: number, n: number): [number, number] | null {
  if (n <= 0) return null;
  const z = 1.96;
  const p = k / n;
  const denom = 1 + (z * z) / n;
  const center = (p + (z * z) / (2 * n)) / denom;
  const margin = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / denom;
  return [Math.max(0, center - margin), Math.min(1, center + margin)];
}

interface CrisisCaseResult {
  campaign_id: string;
  title: string;
  as_of: string;
  baseline: { level: string; cfsi: number } | null;
  first_warning_day: string | null;
  lead_time_days: number | null;
  hit: boolean | null;
  max_probability: number | null;
  horizons: Array<{
    h: number;
    dayOffset: number;
    level: string | null;
    reachedHigh: boolean | null;
  }>;
  unavailable_reason?: string;
}

/** 均值 95% 正态近似区间；n<2 或方差为 0 时返回 null。 */
function meanInterval(xs: number[]): [number, number] | null {
  if (xs.length < 2) return null;
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  const variance = xs.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, xs.length - 1);
  const sd = Math.sqrt(variance);
  if (!Number.isFinite(sd) || sd === 0) return null;
  const margin = (1.96 * sd) / Math.sqrt(xs.length);
  return [mean - margin, mean + margin];
}

export function createCbrApp(opts: CreateCbrAppOptions) {
  const { repoRoot, dataHome } = opts;
  const desktopNotifier = opts.desktopNotifier;
  const workspaceDir = path.join(dataHome, 'workspace');
  fs.mkdirSync(workspaceDir, { recursive: true });
  const workspaceDb = path.join(workspaceDir, 'cbr.duckdb');

  const ext = process.platform === 'win32' ? '.exe' : '';
  const kernelBin = path.join(repoRoot, 'build/bin', `cbr-kernel${ext}`);
  const collectorBin = path.join(repoRoot, 'build/bin', `cbr-collector${ext}`);

  const kernel = new SidecarSupervisor({
    name: 'kernel',
    binaryPath: kernelBin,
    args: ['--workspace', workspaceDb, '--data-home', dataHome, '--resource-home', repoRoot],
    workspace: workspaceDb,
    dataHome,
    resourceHome: repoRoot,
  });

  const collector = new SidecarSupervisor({
    name: 'collector',
    binaryPath: collectorBin,
    args: [
      '--workspace',
      workspaceDir,
      '--data-home',
      dataHome,
      '--resource-home',
      repoRoot,
      '--repo-root',
      repoRoot,
    ],
    workspace: workspaceDir,
    dataHome,
    resourceHome: repoRoot,
  });

  const secrets = opts.secretStore ?? new FileSecretStore(dataHome);
  const router = new SlotRouter(secrets, {
    provider: 'deepseek',
    baseUrl: process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com/v1',
    model: process.env.DEEPSEEK_MODEL || 'deepseek-chat',
    lockModels: true,
  });
  const jev = new JevJudgeClient(secrets);

  const rolesConfig = JSON.parse(fs.readFileSync(path.join(repoRoot, 'configs/roles.json'), 'utf8'));
  const promptsDir = path.join(repoRoot, 'configs/prompts');
  const promptRegistry = loadRegistry(promptsDir);

  // JEV 统一决策层：把实验性 DecisionModel 隔离在 DecisionPort 内，业务层只依赖自有接口。
  const decisionPort = createDecisionPort({
    secrets,
    baseUrl: process.env.JEV_BASE_URL,
    model: process.env.JEV_MODEL,
    cacheDir: path.join(dataHome, 'state', 'jev'),
    tracePath: path.join(dataHome, 'traces', 'jev-decisions.jsonl'),
  });

  // 论文可复现指纹：提示词注册表 + 模型槽位 + JEV 版本 + 工具注册表版本。
  const routerCfg = router.getConfig();
  const harnessFingerprint = computeHarnessFingerprint({
    promptsDir,
    modelSlots: {
      long_context_causal: { provider: routerCfg.provider, model: routerCfg.model },
      strict_tool_call: { provider: routerCfg.provider, model: routerCfg.model },
      multimodal_fast: { provider: routerCfg.provider, model: routerCfg.model },
      reflection: { provider: routerCfg.provider, model: routerCfg.model },
    },
    jevVersion: decisionPort.model,
    toolRegistryVersion: 'tools-v1',
    pitStrict: true,
  });

  const orchestrator = new InvestigationOrchestrator({
    kernel,
    router,
    jev,
    rolesConfig,
    promptsDir,
    dataHome,
    decisionPort,
    fingerprint: harnessFingerprint,
    trajectory: new TrajectoryRecorder({
      filePath: path.join(dataHome, 'traces', 'r0-trajectory.jsonl'),
    }),
  });
  const agentStore = new AgentStore(dataHome);

  /**
   * Agent 运行注册表。
   *
   * 关键点：run 与 HTTP 连接解耦。客户端切换会话、关闭侧舱或刷新都不会中止运行；
   * SSE 只负责把事件转发给「仍在线」的订阅者，订阅者断开时只注销监听，run 继续跑完并落盘。
   * 前端切换回来后通过 `GET /api/agent/runs` 拿快照，接续实时过程。
   */
  interface RunState {
    runId: string;
    sessionId: string;
    assistantId: string;
    userMessage: AgentMessage;
    controller: AbortController;
    phase: AgentRunSnapshot['phase'];
    statusText: string;
    startedAt: number;
    parts: AgentMessagePart[];
    content: string;
    retry: AgentRunSnapshot['retry'];
    error: string | null;
    /** 等待人工点击的页面动作；非空时 run 正挂起。 */
    pendingAction: PendingAction | null;
    listeners: Set<(event: string, data: unknown) => void>;
    done: Promise<void>;
    resolveDone: () => void;
  }
  const runs = new Map<string, RunState>();
  const sessionRun = new Map<string, string>();

  interface PendingWaiter {
    run: RunState;
    pending: PendingAction;
    timer: ReturnType<typeof setTimeout>;
    heartbeat: ReturnType<typeof setInterval>;
    resolve: (decision: HumanDecision) => void;
  }
  /** requestId → 正在等待人工点击的 run；进程重启会丢失，靠 session 快照提示重试。 */
  const pendingActions = new Map<string, PendingWaiter>();

  const snapshotOf = (run: RunState): AgentRunSnapshot => ({
    run_id: run.runId,
    session_id: run.sessionId,
    phase: run.phase,
    status_text: run.statusText,
    started_at: run.startedAt,
    user_message: run.userMessage,
    assistant_id: run.assistantId,
    parts: run.parts,
    content: run.content,
    retry: run.retry,
    error: run.error,
    pending_action: run.pendingAction,
  });

  const emit = (run: RunState, event: string, data: unknown) => {
    for (const listener of run.listeners) {
      try {
        listener(event, data);
      } catch {
        /* 单个订阅者写失败不影响 run 本身 */
      }
    }
  };

  const stopRun = (runId: string) => {
    const run = runs.get(runId);
    if (!run) return false;
    run.controller.abort();
    // 挂起等待人工点击时也要立即收尾，否则停止要等到超时才生效。
    for (const waiter of pendingActions.values()) {
      if (waiter.run === run) waiter.resolve({ decision: 'timeout', result: '运行已停止' });
    }
    return true;
  };
  const stopSessionRun = (sessionId: string) => {
    const runId = sessionRun.get(sessionId);
    return runId ? stopRun(runId) : false;
  };
  /** 停掉同会话的旧 run 并等它落盘，避免旧 run 的补写把新分支的 leaf 覆盖回去。 */
  const stopSessionRunAndWait = async (sessionId: string, timeoutMs = 2_000) => {
    const runId = sessionRun.get(sessionId);
    const old = runId ? runs.get(runId) : undefined;
    if (!old) return;
    old.controller.abort();
    await Promise.race([old.done, new Promise<void>((resolve) => setTimeout(resolve, timeoutMs))]);
  };

  const threads = new ThreadStore(dataHome);
  const aciGate = new AciGate({ roles: rolesConfig.roles });
  const inbox = new ProposalInbox({ dataHome, port: decisionPort });
  const brainstorm = new BrainstormSandbox({ inbox });
  const pipeline = new DataPipeline({ kernel, collector, dataHome, repoRoot });
  ensureDataLayout(dataHome);

  const monitorEvents: Array<{ title: string; body: string; runId: string; level: string; ts: string }> = [];
  const suggestionCache = new Map<string, { at: number; questions: string[] }>();

  // 告警配置：独立于监控状态，便于单独备份/迁移。
  const notifyConfigFile = path.join(dataHome, 'state', 'notify.config.json');
  let notifyConfig: NotifyConfig = {
    ...DEFAULT_NOTIFY_CONFIG,
    ...readJsonState<Partial<NotifyConfig>>(notifyConfigFile, {}),
  };

  // 监控编排：早间巡检 + 盘中两级闸门 + 命中台账。
  // 这里注入 runInvestigation，避免 core 反向依赖本文件的 orchestrator。
  const annotations = new AnnotationStore(kernel);

  const monitor = new MonitorService({
    dataHome,
    kernel,
    runInvestigation: async (asOf) =>
      orchestrator.run({ asOf, flags: AblationFlagsSchema.parse({ mode: 'collaborative' }) }),
    resolveCard: (runId) => {
      const p = path.join(dataHome, 'traces', `${runId}.json`);
      if (!fs.existsSync(p)) return null;
      try {
        return JSON.parse(fs.readFileSync(p, 'utf8')) as DecisionCard;
      } catch {
        return null;
      }
    },
    fetchSignal: async (asOf) => {
      const res = await kernel.request<{
        level?: string;
        value?: number;
        horizons?: { '5'?: number | null; '10'?: number | null; '20'?: number | null };
      }>('signal.compute', { as_of: asOf });
      return {
        level: res?.level ?? 'medium',
        horizons: {
          h5: res?.horizons?.['5'] ?? null,
          h10: res?.horizons?.['10'] ?? null,
          h20: res?.horizons?.['20'] ?? null,
        },
      };
    },
    // 补跑时锚定"有数据的最近日期"，避免周末/停更时算出空结论。
    resolveDataAsOf: async () => {
      // 锚点必须是"CFSI 真正可计算的最近日期"。
      // 不能靠 coverage_end 推断：各序列停更时间不同，最大日期往往只剩 1~2 个维度。
      // 做法：列出候选日期（各序列 coverage_end 降序去重），逐个用内核试算，
      // 第一个成功的即为锚点。sweep 每日一次，最多 8 次试算（每次约 1 秒）可接受。
      const candidates: string[] = [];
      try {
        const res = await kernel.request<{ columns?: string[]; rows?: unknown[][] }>('db.query', {
          view: 'series_catalog',
          as_of: '9999-12-31',
          limit: 500,
        });
        const cols = res?.columns ?? [];
        const iEnd = cols.indexOf('coverage_end');
        if (iEnd >= 0) {
          const set = new Set<string>();
          for (const r of res?.rows ?? []) {
            const d = String(r[iEnd] ?? '').slice(0, 10);
            if (/^\d{4}-\d{2}-\d{2}$/.test(d)) set.add(d);
          }
          candidates.push(...[...set].sort().reverse());
        }
      } catch {
        // 忽略：下面还有基于当前时刻的兜底
      }

      // 与覆盖度门禁保持一致：只接受"至少 3 个维度可用"的日期。
      // cfsi.compute 本身只需 2 维即可返回，若照单全收会锚定到
      // 一个随后被门禁拒绝的日期，导致每次巡检都失败。
      for (const day of candidates.slice(0, 12)) {
        try {
          const res = await kernel.request<{ dims?: Record<string, unknown> }>(
            'cfsi.compute',
            { as_of: `${day}T18:00:00+08:00` },
            30000,
          );
          const dims = Object.keys(res?.dims ?? {}).length;
          if (dims >= 3) return day;
        } catch {
          // 该日维度不足，继续往前找
        }
      }
      return null;
    },
    notify: async (payload) => {
      // 统一出口：原生通知（桌面端由 Electron 接手）+ webhook（企微/飞书/钉钉/通用）。
      // 只发送"实质变化"——由 MonitorService 在调用前用 delta.material 判定。
      monitorEvents.push({ ...payload, ts: new Date().toISOString() });
      if (monitorEvents.length > 100) monitorEvents.shift();
      const result = await dispatchAlert({
        message: {
          title: payload.title,
          body: payload.body,
          runId: payload.runId,
          level: payload.level,
        },
        config: notifyConfig,
        nativeSender: (msg) => {
          desktopNotifier?.(msg);
        },
      });
      if (result.skippedReason)
        monitorEvents.push({
          title: '未发送通知',
          body: result.skippedReason,
          runId: payload.runId,
          level: payload.level,
          ts: new Date().toISOString(),
        });
      for (const e of result.errors) {
        monitorEvents.push({
          title: '通知发送失败',
          body: e,
          runId: payload.runId,
          level: payload.level,
          ts: new Date().toISOString(),
        });
      }
    },
  });

  // --- Data Steward：常驻来源体检 ------------------------------------------
  // 桌面端不应「打开页面才开始探测来源」。这里用本地定时器按间隔体检，
  // 带白名单、超时、kill switch 与可追溯审计；只探测，不自动大规模抓取。
  interface StewardConfig {
    enabled: boolean;
    intervalMinutes: number;
    probeTimeoutS: number;
    /** 只体检这些来源；为空表示全部启用来源。 */
    allowlist: string[];
    /** 可选：体检通过后自动抓取。默认关闭，避免未经许可消耗外部站点与预算。 */
    autoCollect: boolean;
    /** 单轮自动抓取的来源数上限（预算闸门）。 */
    maxCollectPerRun: number;
  }
  const stewardDir = path.join(dataHome, 'steward');
  const stewardConfigFile = path.join(stewardDir, 'config.json');
  const stewardAuditFile = path.join(stewardDir, 'audit.jsonl');
  fs.mkdirSync(stewardDir, { recursive: true });
  let stewardConfig: StewardConfig = {
    enabled: true,
    intervalMinutes: 30,
    probeTimeoutS: 12,
    allowlist: [],
    autoCollect: false,
    maxCollectPerRun: 3,
    ...readJsonState<Partial<StewardConfig>>(stewardConfigFile, {}),
  };
  let stewardRunning = false;
  let stewardLastRunAt: string | null = null;
  const stewardLastResults: Array<Record<string, unknown>> = [];

  const stewardAudit = (record: Record<string, unknown>) => {
    try {
      fs.appendFileSync(stewardAuditFile, `${JSON.stringify(record)}\n`, 'utf8');
    } catch {
      /* 审计写失败不影响体检。 */
    }
  };

  const runStewardOnce = async (trigger: 'schedule' | 'manual' | 'startup') => {
    if (stewardRunning || !stewardConfig.enabled) return { ran: false, reason: 'disabled-or-running' };
    stewardRunning = true;
    const startedAt = new Date().toISOString();
    try {
      const list = await collector.request<{ sources?: Array<{ id: string; enabled?: boolean }> }>(
        'sources.list',
        { include_disabled: false },
      );
      const ids = (list?.sources ?? [])
        .filter((s) => s.enabled !== false)
        .map((s) => s.id)
        .filter((id) => stewardConfig.allowlist.length === 0 || stewardConfig.allowlist.includes(id));
      stewardLastResults.length = 0;
      const collectable: string[] = [];
      for (const id of ids) {
        const t0 = Date.now();
        try {
          const res = await collector.request('sources.probe', {
            source_id: id,
            timeout_s: stewardConfig.probeTimeoutS,
          });
          stewardLastResults.push({ source_id: id, ok: true, latency_ms: Date.now() - t0, result: res });
          stewardAudit({
            ts: new Date().toISOString(),
            trigger,
            source_id: id,
            ok: true,
            latency_ms: Date.now() - t0,
          });
          collectable.push(id);
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          stewardLastResults.push({ source_id: id, ok: false, latency_ms: Date.now() - t0, error: message });
          stewardAudit({
            ts: new Date().toISOString(),
            trigger,
            source_id: id,
            ok: false,
            latency_ms: Date.now() - t0,
            error: message,
          });
        }
        // 限速：来源之间留出间隔，避免同时打满外部站点。
        await new Promise((resolve) => setTimeout(resolve, 250));
      }

      // 自动抓取是可选项，且受单轮预算约束；默认关闭。
      if (stewardConfig.autoCollect && collectable.length) {
        const budget = Math.max(1, Math.min(stewardConfig.maxCollectPerRun, collectable.length));
        for (const id of collectable.slice(0, budget)) {
          const t0 = Date.now();
          try {
            const res = await collector.request('collect.run', { source_id: id, dry_run: false }, 120_000);
            stewardAudit({
              ts: new Date().toISOString(),
              trigger,
              action: 'collect',
              source_id: id,
              ok: true,
              latency_ms: Date.now() - t0,
              result: res,
            });
          } catch (err) {
            stewardAudit({
              ts: new Date().toISOString(),
              trigger,
              action: 'collect',
              source_id: id,
              ok: false,
              latency_ms: Date.now() - t0,
              error: err instanceof Error ? err.message : String(err),
            });
          }
          await new Promise((resolve) => setTimeout(resolve, 500));
        }
      }
      stewardLastRunAt = new Date().toISOString();
      return { ran: true, count: ids.length, started_at: startedAt };
    } catch (err) {
      return { ran: false, reason: err instanceof Error ? err.message : String(err) };
    } finally {
      stewardRunning = false;
    }
  };

  const stewardTimer = setInterval(() => {
    if (!stewardConfig.enabled || stewardRunning) return;
    const last = stewardLastRunAt ? Date.parse(stewardLastRunAt) : 0;
    if (Date.now() - last < stewardConfig.intervalMinutes * 60_000) return;
    void runStewardOnce('schedule');
  }, 60_000);
  // Electron 关闭窗口时定时器不应阻止进程退出。
  stewardTimer.unref?.();

  const app = new Hono();
  app.use('/api/*', async (c, next) => {
    const origin = c.req.header('origin');
    // 只接受本应用自己的来源；其他网页即使能访问 127.0.0.1 也读不到案件数据。
    if (origin && !isAllowedOrigin(origin)) return c.json({ error: 'forbidden origin' }, 403);
    if (c.req.header('sec-fetch-site') === 'cross-site') {
      return c.json({ error: 'forbidden cross-site request' }, 403);
    }
    await next();
  });
  app.use(
    '/api/*',
    cors({
      origin: (origin) => (isAllowedOrigin(origin) ? origin : ''),
      allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowHeaders: ['Content-Type', 'Last-Event-ID'],
      maxAge: 600,
    }),
  );

  app.get('/api/health', (c) => c.json({ ok: true, ts: new Date().toISOString() }));

  app.get('/api/init/status', async (c) => {
    const key = (await secrets.get('DEEPSEEK_API_KEY')) ?? (await secrets.get('CBR_API_KEY'));
    let wsInfo: Record<string, unknown> = {};
    let kernelReady = false;
    try {
      wsInfo = await kernel.request('workspace.info', {});
      kernelReady = true;
    } catch {
      kernelReady = false;
    }

    let collectorReady = false;
    try {
      await collector.ensureStarted();
      collectorReady = collector.isReady;
    } catch {
      collectorReady = false;
    }

    const status: InitStatus = {
      kernel_ready: kernelReady,
      collector_ready: collectorReady,
      llm_configured: Boolean(key),
      llm_masked_key: maskSecret(key),
      llm_provider: router.getConfig().provider,
      llm_model: router.getConfig().model,
      jev_available: await jev.isAvailable(),
      embedding_mode: 'fts_fallback',
      workspace_obs_count: Number(wsInfo.obs_count ?? 0),
      workspace_series_count: Number(wsInfo.series_count ?? 0),
      campaigns_ready: fs.existsSync(path.join(repoRoot, 'data/campaigns/manifest.json')),
    };
    return c.json(status);
  });

  app.post('/api/init/verify-key', async (c) => {
    const body = (await c.req.json()) as {
      apiKey?: string;
      provider?: string;
      baseUrl?: string;
      model?: string;
    };
    if (body.provider || body.baseUrl || body.model) {
      router.updateConfig({
        provider: body.provider ?? router.getConfig().provider,
        baseUrl: body.baseUrl ?? router.getConfig().baseUrl,
        model: body.model ?? router.getConfig().model,
      });
    }
    if (body.apiKey && body.apiKey.trim().length > 0) {
      await secrets.set('DEEPSEEK_API_KEY', body.apiKey.trim());
    }
    const res = await router.testConnection();
    return c.json(res);
  });

  app.get('/api/campaigns', (c) => {
    const p = path.join(repoRoot, 'data/campaigns/manifest.json');
    if (!fs.existsSync(p)) return c.json([]);
    return c.json(JSON.parse(fs.readFileSync(p, 'utf8')) as CampaignMeta[]);
  });

  app.post('/api/campaigns/:id/activate', async (c) => {
    const id = c.req.param('id');
    const obsPath = path.join(repoRoot, 'data/campaigns', id, 'obs.jsonl');
    if (!fs.existsSync(obsPath)) return c.json({ ok: false, error: '未找到该历史危机档案' }, 404);
    try {
      // 档案包内含派生序列（cgb_index / term_spread / cnh_cny_gap / cn_us_spread），
      // 内核拒绝直接写入，必须由 DataPipeline 剔除后落库。
      const outcome = await pipeline.activateCampaign(id);
      return c.json({ ok: true, campaign_id: id, ...outcome });
    } catch (err) {
      return c.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, 500);
    }
  });

  /**
   * 把一次协同研判写进 chat run 的「研判块」：
   * - 阶段快照与角色思考增量实时进入 `investigation` part；
   * - 同一批事件通过 SSE 让画布与对话同时更新；
   * - 结束后只落结构化结果，不存逐 token 流。
   */
  const executeInvestigationBlock = async (
    run: RunState,
    params: { asOf: string; mode: AnalysisMode; weakEvidence: boolean; scope?: string; note?: string },
    existing?: Extract<AgentMessagePart, { type: 'investigation' }>,
  ): Promise<DecisionCard | null> => {
    const block: Extract<AgentMessagePart, { type: 'investigation' }> = existing ?? {
      type: 'investigation',
      step: 0,
      run_id: '',
      status: 'running',
      snapshots: [],
      streams: [],
      card: null,
    };
    if (!existing) run.parts.push(block);
    emit(run, 'investigation_start', { block_id: run.assistantId });

    // 角色增量按 60–80ms 合并一次，避免逐字事件挤爆 SSE。
    let lastStreamAt = 0;
    const pendingStreams: RoleStreamEvent[] = [];
    const flushStreams = () => {
      if (pendingStreams.length === 0) return;
      const batch = pendingStreams.splice(0, pendingStreams.length);
      lastStreamAt = Date.now();
      for (const ev of batch) emit(run, 'role_stream', { block_id: run.assistantId, ...ev });
    };

    try {
      const card = await orchestrator.run({
        asOf: params.asOf,
        flags: AblationFlagsSchema.parse({ mode: params.mode, weak_evidence: params.weakEvidence }),
        abortSignal: run.controller.signal,
        onEvent: (ev) => {
          block.run_id = ev.run_id;
          try {
            const runDir = path.join(dataHome, 'runs');
            fs.mkdirSync(runDir, { recursive: true });
            fs.appendFileSync(path.join(runDir, `${ev.run_id}.jsonl`), `${JSON.stringify(ev)}\n`, 'utf8');
          } catch {
            /* 记录失败不应中断研判。 */
          }
          emit(run, 'run_event', { block_id: run.assistantId, ...ev });
        },
        onSnapshot: (snap: StageSnapshot) => {
          block.run_id = snap.run_id;
          const index = block.snapshots.findIndex((item) => item.stage === snap.stage);
          if (index >= 0) block.snapshots[index] = snap;
          else block.snapshots.push(snap);
          emit(run, 'stage_snapshot', { block_id: run.assistantId, snapshot: snap });
        },
        onRoleStream: (ev: RoleStreamEvent) => {
          block.run_id = ev.run_id;
          const existing = block.streams.find((item) => item.role === ev.role && item.field === ev.field);
          if (existing) existing.text += ev.delta;
          else block.streams.push({ role: ev.role, field: ev.field, text: ev.delta });
          pendingStreams.push(ev);
          if (Date.now() - lastStreamAt >= 60) flushStreams();
        },
      });
      flushStreams();
      block.status = 'done';
      block.card = card;
      block.run_id = card.run_id;
      // 阶段快照单独落盘：历史回看只读这部分，不含 token 流。
      try {
        fs.writeFileSync(
          path.join(dataHome, 'traces', `${card.run_id}.snapshots.json`),
          JSON.stringify({ run_id: card.run_id, snapshots: block.snapshots }, null, 2),
          'utf8',
        );
      } catch {
        /* 快照落盘失败不改变本次结论。 */
      }
      emit(run, 'investigation_done', {
        block_id: run.assistantId,
        run_id: card.run_id,
        status: 'done',
        card,
      });
      return card;
    } catch (err) {
      flushStreams();
      const stopped = err instanceof InvestigationStoppedError || run.controller.signal.aborted;
      block.status = stopped ? 'stopped' : 'failed';
      emit(run, 'investigation_done', {
        block_id: run.assistantId,
        run_id: block.run_id,
        status: block.status,
        card: null,
      });
      if (stopped) return null;
      throw err;
    }
  };

  app.post('/api/investigations/run', async (c) => {
    const body = (await c.req.json()) as {
      asOf: string;
      campaignId?: string;
      /** 断点续跑线程：同一 threadId 再次提交时从最近检查点继续。 */
      threadId?: string;
      mode?: AnalysisMode;
      weak_evidence?: boolean;
      flags?: unknown;
    };
    const flags = AblationFlagsSchema.parse({
      mode: body.mode ?? 'collaborative',
      weak_evidence: body.weak_evidence ?? false,
      ...(body.flags as Record<string, unknown> | undefined),
    });
    return streamSSE(c, async (stream) => {
      const snapshots: StageSnapshot[] = [];
      let runId = '';
      let lastStreamAt = 0;
      const pendingStreams: RoleStreamEvent[] = [];
      const flushStreams = () => {
        if (pendingStreams.length === 0) return;
        for (const ev of pendingStreams.splice(0, pendingStreams.length)) {
          void stream.writeSSE({ event: 'role_stream', data: JSON.stringify(ev) });
        }
        lastStreamAt = Date.now();
      };
      try {
        const card = await orchestrator.run({
          asOf: body.asOf,
          campaignId: body.campaignId,
          threadId: body.threadId,
          flags,
          abortSignal: c.req.raw.signal,
          onEvent: async (ev) => {
            runId = ev.run_id;
            // 先落盘再推送：桌面端崩溃/关窗后仍能回放整条过程链。
            try {
              const runDir = path.join(dataHome, 'runs');
              fs.mkdirSync(runDir, { recursive: true });
              fs.appendFileSync(path.join(runDir, `${ev.run_id}.jsonl`), `${JSON.stringify(ev)}\n`, 'utf8');
            } catch {
              /* 记录失败不应中断研判。 */
            }
            await stream.writeSSE({ event: 'run_event', data: JSON.stringify(ev) });
          },
          onSnapshot: async (snap) => {
            const index = snapshots.findIndex((item) => item.stage === snap.stage);
            if (index >= 0) snapshots[index] = snap;
            else snapshots.push(snap);
            await stream.writeSSE({ event: 'stage_snapshot', data: JSON.stringify(snap) });
          },
          onRoleStream: async (ev) => {
            pendingStreams.push(ev);
            if (Date.now() - lastStreamAt < 60) return;
            for (const item of pendingStreams.splice(0, pendingStreams.length)) {
              await stream.writeSSE({ event: 'role_stream', data: JSON.stringify(item) });
            }
            lastStreamAt = Date.now();
          },
        });
        flushStreams();
        try {
          fs.writeFileSync(
            path.join(dataHome, 'traces', `${card.run_id}.snapshots.json`),
            JSON.stringify({ run_id: card.run_id, snapshots }, null, 2),
            'utf8',
          );
        } catch {
          /* 快照落盘失败不改变本次结论。 */
        }
        await stream.writeSSE({ event: 'decision_card', data: JSON.stringify(card) });
      } catch (err) {
        const stopped = err instanceof InvestigationStoppedError;
        await stream.writeSSE({
          event: 'error',
          data: JSON.stringify({
            message: stopped ? '已停止，阶段快照保留' : err instanceof Error ? err.message : String(err),
            stopped,
            run_id: runId,
          }),
        });
      }
    });
  });

  app.get('/api/investigations', (c) => {
    const dir = path.join(dataHome, 'traces');
    if (!fs.existsSync(dir)) return c.json([]);
    const files = fs
      .readdirSync(dir)
      .filter((f) => f.endsWith('.json'))
      .sort()
      .reverse()
      .slice(0, 30);
    const list = files.map((f) => {
      const card = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) as DecisionCard;
      return {
        run_id: card.run_id,
        as_of: card.as_of,
        campaign_id: card.campaign_id,
        mode: card.mode,
        risk_level: card.risk_level,
        headline: card.headline,
        created_at: card.created_at,
      };
    });
    return c.json(list);
  });

  app.get('/api/investigations/:id', (c) => {
    const p = path.join(dataHome, 'traces', `${c.req.param('id')}.json`);
    if (!fs.existsSync(p)) return c.json({ error: '未找到研判记录' }, 404);
    return c.json(JSON.parse(fs.readFileSync(p, 'utf8')));
  });

  /** 阶段快照回放：只含各阶段产物，不含 token 流。 */
  app.get('/api/investigations/:id/snapshots', (c) => {
    const p = path.join(dataHome, 'traces', `${c.req.param('id')}.snapshots.json`);
    if (!fs.existsSync(p)) return c.json({ run_id: c.req.param('id'), snapshots: [] });
    try {
      const data = JSON.parse(fs.readFileSync(p, 'utf8')) as { snapshots?: StageSnapshot[] };
      return c.json({ run_id: c.req.param('id'), snapshots: data.snapshots ?? [] });
    } catch {
      return c.json({ run_id: c.req.param('id'), snapshots: [] });
    }
  });

  /** 过程板历史回放：读取落盘的 RunEvent 序列。 */
  app.get('/api/investigations/:id/events', (c) => {
    const p = path.join(dataHome, 'runs', `${c.req.param('id')}.jsonl`);
    if (!fs.existsSync(p)) return c.json({ events: [] });
    try {
      const events = fs
        .readFileSync(p, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line) as Record<string, unknown>)
        .slice(-5000);
      return c.json({ events });
    } catch {
      return c.json({ events: [] });
    }
  });

  app.post('/api/investigations/:id/hitl', async (c) => {
    const p = path.join(dataHome, 'traces', `${c.req.param('id')}.json`);
    if (!fs.existsSync(p)) return c.json({ error: '未找到研判记录' }, 404);
    const body = (await c.req.json()) as { status: 'approved' | 'rejected' | 'overridden' };
    const card = JSON.parse(fs.readFileSync(p, 'utf8')) as DecisionCard;
    card.hitl_status = body.status;
    fs.writeFileSync(p, JSON.stringify(card, null, 2), 'utf8');
    return c.json(card);
  });

  // -------------------------------------------------------------------------
  // Agent 工作台：会话持久化 + 研究单元 + ACI 双轨编排
  // -------------------------------------------------------------------------

  app.get('/api/agent/sessions', (c) => c.json({ sessions: agentStore.list() }));

  app.post('/api/agent/sessions', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { title?: string };
    return c.json({ session: agentStore.create(body.title) });
  });

  app.get('/api/agent/sessions/:id', (c) => {
    const id = c.req.param('id');
    const session = agentStore.get(id);
    if (!session) return c.json({ error: '未找到该会话' }, 404);
    // 进入会话即视为已读；只影响未读角标，不改变运行状态。
    const seen = agentStore.markSeen(id) ?? session;
    return c.json({
      session: seen,
      messages: agentStore.activeMessages(id),
      versions: agentStore.versions(id),
      events: agentStore.events(id),
    });
  });

  /** 切换活动分支（版本切换 / 编辑历史后回到某条）。 */
  app.post('/api/agent/sessions/:id/branch', async (c) => {
    const id = c.req.param('id');
    const body = (await c.req.json().catch(() => ({}))) as { message_id?: string };
    if (!body.message_id) return c.json({ error: '缺少 message_id' }, 400);
    const session = agentStore.setLeaf(id, body.message_id);
    if (!session) return c.json({ error: '未找到该会话' }, 404);
    return c.json({
      session,
      messages: agentStore.activeMessages(id),
      versions: agentStore.versions(id),
    });
  });

  /** 运行快照：前端切回会话时据此接续实时过程。 */
  app.get('/api/agent/runs', (c) => {
    const sessionId = c.req.query('session_id');
    const list = [...runs.values()]
      .filter((run) => !sessionId || run.sessionId === sessionId)
      .map(snapshotOf);
    return c.json({ runs: list });
  });

  app.post('/api/agent/runs/:id/stop', (c) => c.json({ ok: stopRun(c.req.param('id')) }));
  app.post('/api/agent/sessions/:id/stop', (c) => c.json({ ok: stopSessionRun(c.req.param('id')) }));

  /**
   * 页面按钮触发：把协同研判作为隐藏指令并入当前会话的同一 run。
   * 不经过模型二次决策，直接由编排器驱动；过程与画布共用同一事件源。
   */
  app.post('/api/agent/sessions/:id/investigate', async (c) => {
    const id = c.req.param('id');
    const session = agentStore.get(id);
    if (!session) return c.json({ error: '未找到该会话' }, 404);
    const body = (await c.req.json().catch(() => ({}))) as {
      asOf?: string;
      mode?: AnalysisMode;
      weak_evidence?: boolean;
      scope?: string;
      note?: string;
    };
    // 同一会话同时只允许一个 run：先停旧 run 并等它落盘。
    await stopSessionRunAndWait(id);

    const asOf = body.asOf ?? session.as_of ?? new Date().toISOString();
    const mode = body.mode ?? 'collaborative';
    const modeLabel = mode === 'independent' ? '三主体独立对照' : mode === 'single' ? '单智能体基准' : '三主体协同';
    const all = agentStore.messages(id);
    const parentId = session.leaf_message_id ?? all[all.length - 1]?.id ?? null;
    const userMessage: AgentMessage = {
      id: newMessageId(),
      session_id: id,
      role: 'user',
      content: `协同研判 ${asOf.slice(0, 10)} · ${modeLabel}`,
      created_at: new Date().toISOString(),
      citations: [],
      tools: [],
      surface_ids: [],
      parts: [],
      parent_id: parentId,
      stop_reason: 'done',
      hidden_user: true,
    };
    agentStore.append(userMessage);

    const assistantId = newMessageId();
    const runId = `run_${newMessageId()}`;
    const run: RunState = {
      runId,
      sessionId: id,
      assistantId,
      userMessage,
      controller: new AbortController(),
      phase: 'thinking',
      statusText: '协同研判中',
      startedAt: Date.now(),
      parts: [],
      content: '',
      retry: null,
      error: null,
      pendingAction: null,
      listeners: new Set(),
      done: Promise.resolve(),
      resolveDone: () => undefined,
    };
    run.done = new Promise<void>((resolve) => {
      run.resolveDone = resolve;
    });
    runs.set(runId, run);
    sessionRun.set(id, runId);
    agentStore.setRunStatus(id, 'running', { unread: false });

    return streamSSE(c, async (stream) => {
      const listener = (event: string, data: unknown) => {
        void stream.writeSSE({ event, data: JSON.stringify(data) }).catch(() => undefined);
      };
      run.listeners.add(listener);
      await stream.writeSSE({
        event: 'session',
        data: JSON.stringify({
          session: agentStore.get(id),
          run_id: runId,
          assistant_id: assistantId,
          user_message: userMessage,
        }),
      });
      try {
        const card = await executeInvestigationBlock(run, {
          asOf,
          mode,
          weakEvidence: body.weak_evidence ?? false,
          scope: body.scope,
          note: body.note,
        });
        const stopped = run.controller.signal.aborted || !card;
        const assistant: AgentMessage = {
          id: assistantId,
          session_id: id,
          role: 'assistant',
          content: card ? card.headline : '研判已停止，阶段快照已保留。',
          created_at: new Date().toISOString(),
          citations: card ? [{ id: `run://${card.run_id}`, kind: 'card', title: card.headline }] : [],
          tools: [],
          usage: card
            ? {
                tool_calls: card.role_cards.reduce((n, r) => n + r.tool_calls_count, 0),
                recall_hits: card.evidence.length,
                memory_writes: 0,
                latency_ms: card.total_latency_ms,
                total_tokens: card.total_tokens,
              }
            : undefined,
          surface_ids: [],
          parts: run.parts,
          context_note: `协同研判 · 时点 ${asOf.slice(0, 10)} · ${modeLabel}`,
          parent_id: userMessage.id,
          stop_reason: stopped ? 'stopped' : 'done',
        };
        agentStore.append(assistant);
        const status = stopped ? 'stopped' : 'done';
        agentStore.setRunStatus(id, status, { unread: true });
        run.phase = status;
        run.statusText = stopped ? '已停止' : '已完成';
        emit(run, status, { message: assistant, session: agentStore.get(id) });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        const stopped = err instanceof InvestigationStoppedError;
        const stopReason = stopped ? 'stopped' : 'failed';
        const assistant: AgentMessage = {
          id: assistantId,
          session_id: id,
          role: 'assistant',
          content: stopped ? '研判已停止，阶段快照已保留。' : `协同研判失败：${message}`,
          created_at: new Date().toISOString(),
          citations: [],
          tools: [],
          surface_ids: [],
          parts: run.parts,
          parent_id: userMessage.id,
          stop_reason: stopReason,
        };
        agentStore.append(assistant);
        agentStore.setRunStatus(id, stopReason, { unread: true });
        run.phase = stopReason;
        run.statusText = stopped ? '已停止' : '研判失败';
        emit(run, stopped ? 'stopped' : 'error', {
          message: stopped ? '已停止' : message,
          session: agentStore.get(id),
        });
      } finally {
        run.listeners.delete(listener);
        runs.delete(runId);
        if (sessionRun.get(id) === runId) sessionRun.delete(id);
        run.resolveDone();
      }
    });
  });

  app.patch('/api/agent/sessions/:id', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { title?: string; pinned?: boolean };
    const session = agentStore.update(c.req.param('id'), body);
    if (!session) return c.json({ error: '未找到该会话' }, 404);
    return c.json({ session });
  });

  app.delete('/api/agent/sessions/:id', (c) => {
    const id = c.req.param('id');
    const ok = agentStore.remove(id);
    if (!ok) return c.json({ error: '未找到该会话' }, 404);
    return c.json({ ok: true });
  });

  /** 当前 Agent 运行时。v2 起统一走 ai@7 ToolLoopAgent（无 Pi）。 */
  app.get('/api/agent/runtime', async (c) => {
    return c.json({
      harness: 'ai-sdk',
      ready: true,
      error: null,
      model: router.getConfig().model,
      active_sessions: agentStore.list().length,
    });
  });

  /** 研究单元：读取 / 更新会话的 scope、as_of、pit_strict 等字段。 */
  app.get('/api/agent/sessions/:id/research-unit', (c) => {
    const session = agentStore.get(c.req.param('id'));
    if (!session) return c.json({ error: '未找到该会话' }, 404);
    return c.json({ unit: resolveResearchUnit({ session, dataHome }) });
  });

  app.patch('/api/agent/sessions/:id/research-unit', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      as_of?: string;
      pit_strict?: boolean;
      recall_scope?: 'session' | 'domain' | 'global';
      scope?: { kind?: 'domain' | 'asset' | 'region' | 'topic'; subjects?: string[]; tags?: string[] };
      situation_snapshot_ref?: string | null;
    };
    const session = agentStore.updateResearchUnit(c.req.param('id'), body);
    if (!session) return c.json({ error: '未找到该会话' }, 404);
    return c.json({ session, unit: resolveResearchUnit({ session, dataHome }) });
  });

  /** 全局唯一只读态势快照。 */
  app.get('/api/situation/snapshot', async (c) => {
    const asOf = c.req.query('as_of') || new Date().toISOString();
    try {
      const cfsi = (await kernel.request('cfsi.compute', { as_of: asOf })) as {
        cfsi?: number | null;
        dims?: Record<string, unknown>;
        missing_dims?: string[];
        level?: string | null;
      };
      const coverage = assessCoverage({
        availableDims: Object.keys(cfsi?.dims ?? {}),
        missingDims: Array.isArray(cfsi?.missing_dims) ? cfsi.missing_dims : [],
      });
      const snapshot = {
        snapshot_id: `snap_${asOf.slice(0, 10)}_${String(cfsi?.cfsi ?? 'na')}`,
        as_of: asOf,
        data_version: String(
          ((await kernel.request('kernel.hash', {
            payload: { as_of: asOf },
            kind: 'evidence_hash',
          })) as unknown as string) ?? '',
        ),
        cfsi: typeof cfsi?.cfsi === 'number' ? cfsi.cfsi : null,
        dims: cfsi?.dims ?? {},
        missing_dims: cfsi?.missing_dims ?? [],
        coverage,
        level: cfsi?.level ?? null,
        computed_at: new Date().toISOString(),
      };
      return c.json({ snapshot });
    } catch (err) {
      return c.json(
        {
          snapshot: null,
          error: err instanceof Error ? err.message : String(err),
        },
        200,
      );
    }
  });

  /** 会话细化切面：确定性只读派生，强制写 derived_from。 */
  app.post('/api/situation/focus', async (c) => {
    const body = (await c.req.json()) as {
      session_id?: string;
      subjects?: string[];
      indicators?: string[];
      horizons?: number[];
      baseline?: string | null;
    };
    const session = body.session_id ? agentStore.get(body.session_id) : null;
    if (!session) return c.json({ error: '缺少有效会话' }, 400);
    const unit = resolveResearchUnit({ session, dataHome });
    const snapshotId = unit.situationSnapshotRef ?? `snap_${unit.asOf.slice(0, 10)}`;
    return c.json({
      focus: {
        subjects: body.subjects ?? unit.scope.subjects,
        indicators: body.indicators ?? [],
        horizons: body.horizons ?? [],
        baseline: body.baseline ?? null,
        derived_from: snapshotId,
      },
    });
  });

  /** 统一召回：Cmd+K、资料库、ACI find 共用同一条路径。 */
  app.post('/api/knowledge/recall', async (c) => {
    const body = (await c.req.json()) as {
      query?: string;
      scope?: 'session' | 'domain' | 'global';
      as_of?: string;
      pit_strict?: boolean;
      sources?: Array<
        'session' | 'memory' | 'kb' | 'wiki' | 'skills' | 'blackboard' | 'situation' | 'series'
      >;
      mode?: 'hybrid' | 'semantic' | 'keyword';
      limit?: number;
    };
    const query = (body.query ?? '').trim();
    if (!query) return c.json({ error: '缺少 query' }, 400);
    const hits = await recall(
      { kernel },
      {
        query,
        scope: body.scope ?? 'session',
        as_of: body.as_of ?? new Date().toISOString(),
        pit_strict: body.pit_strict ?? false,
        sources: body.sources ?? ['memory', 'kb', 'series'],
        mode: body.mode ?? 'hybrid',
        limit: Math.min(Math.max(body.limit ?? 10, 1), 50),
      },
    );
    return c.json({ hits });
  });

  /** ACI 动词直调（UI 侧如 read("view://current")）。 */
  app.post('/api/aci/invoke', async (c) => {
    const body = (await c.req.json()) as {
      verb?: string;
      session_id?: string;
      input?: Record<string, unknown>;
    };
    const session = body.session_id ? agentStore.get(body.session_id) : null;
    if (!session) return c.json({ error: '缺少有效会话' }, 400);
    const unit = resolveResearchUnit({ session, dataHome });
    const ctx = {
      sessionId: unit.sessionId,
      roleId: 'single',
      asOf: unit.asOf,
      pitStrict: unit.pitStrict,
      tainted: false,
      workspaceDir: unit.workspaceDir,
    };
    if (body.verb === 'read') {
      const { verbRead } = await import('@cbr-maw/core');
      const out = await verbRead({ kernel, gate: aciGate, workspaceDir: unit.workspaceDir, inbox }, ctx, {
        uri: String(body.input?.uri ?? ''),
        offset: Number(body.input?.offset ?? 0),
        limit: Number(body.input?.limit ?? 40),
      });
      return c.json(out.payload);
    }
    if (body.verb === 'propose') {
      const { verbPropose } = await import('@cbr-maw/core');
      const out = await verbPropose({ kernel, gate: aciGate, workspaceDir: unit.workspaceDir, inbox }, ctx, {
        target: String(body.input?.target ?? 'wiki') as 'blackboard' | 'wiki' | 'skill',
        kind: String(body.input?.kind ?? 'note'),
        payload: body.input?.payload ?? {},
        evidence_uris: Array.isArray(body.input?.evidence_uris)
          ? (body.input?.evidence_uris as string[])
          : [],
      });
      return c.json(out.payload);
    }
    return c.json(
      {
        ok: false,
        kind: 'E_INVALID_PARAMS',
        reason: `不支持的直调动词 ${body.verb}`,
        hint: '当前仅开放 read / propose。',
        retryable: false,
      },
      400,
    );
  });

  /** 本地待审收件箱：列表 / JEV 预分拣 / 批量审批 / 驳回 / 回滚。 */
  app.get('/api/inbox', (c) => {
    const status = c.req.query('status') as
      | 'candidate'
      | 'promoted'
      | 'conflict_kept'
      | 'rejected'
      | undefined;
    const target = c.req.query('target') as 'blackboard' | 'wiki' | 'skill' | undefined;
    return c.json({ proposals: inbox.list({ status, target }) });
  });

  app.post('/api/inbox/:id/triage', async (c) => {
    const proposal = await inbox.triage(c.req.param('id'));
    if (!proposal) return c.json({ error: '提案不存在' }, 404);
    return c.json(proposal);
  });

  app.post('/api/inbox/action', async (c) => {
    const body = (await c.req.json()) as {
      action?: 'approve' | 'reject' | 'rollback';
      ids?: string[];
      actor?: string;
    };
    const ids = Array.isArray(body.ids) ? body.ids : [];
    if (ids.length === 0) return c.json({ error: '缺少 ids' }, 400);
    const actor = body.actor ?? 'local-user';
    const changed =
      body.action === 'approve'
        ? inbox.approve(ids, actor)
        : body.action === 'rollback'
          ? inbox.rollback(ids, actor)
          : inbox.reject(ids, actor);
    return c.json({ changed });
  });

  /** 跨会话沉淀 consolidate：把候选结论提炼为待审提案（绝不直接写正式知识库）。 */
  app.post('/api/consolidate', async (c) => {
    const body = (await c.req.json()) as {
      session_id?: string;
      role?: string;
      as_of?: string;
      pit_strict?: boolean;
      triage?: boolean;
      candidates?: Array<{
        target?: 'blackboard' | 'wiki' | 'skill';
        kind?: string;
        content?: string;
        evidence_uris?: string[];
        max_source_as_of?: string;
      }>;
    };
    const session = body.session_id ? agentStore.get(body.session_id) : null;
    if (!session) return c.json({ error: '缺少有效会话' }, 400);
    const unit = resolveResearchUnit({ session, dataHome });
    const candidates = (body.candidates ?? [])
      .filter((x) => typeof x.content === 'string' && x.content.trim().length > 0)
      .map((x) => ({
        target: (x.target ?? 'wiki') as 'blackboard' | 'wiki' | 'skill',
        kind: x.kind ?? 'note',
        content: String(x.content),
        evidence_uris: Array.isArray(x.evidence_uris) ? x.evidence_uris : [],
        max_source_as_of: x.max_source_as_of ?? unit.asOf,
      }));
    const result = await consolidate(
      { inbox, triage: body.triage ?? true },
      {
        session_id: unit.sessionId,
        role: body.role ?? 'single',
        scope: unit.scope,
        as_of: unit.asOf,
        pit_strict: unit.pitStrict,
        candidates,
      },
    );
    return c.json(result);
  });

  /** Brainstorm 群聊：读共享、写沙箱。 */
  app.post('/api/brainstorm/threads', async (c) => {
    const body = (await c.req.json()) as {
      session_id?: string;
      topic?: string;
      max_turns?: number;
      max_tokens?: number;
    };
    const session = body.session_id ? agentStore.get(body.session_id) : null;
    if (!session) return c.json({ error: '缺少有效会话' }, 400);
    const unit = resolveResearchUnit({ session, dataHome });
    const thread = brainstorm.open({
      topic: (body.topic ?? '头脑风暴').slice(0, 120),
      scope: unit.scope,
      as_of: unit.asOf,
      pit_strict: unit.pitStrict,
      max_turns: body.max_turns,
      max_tokens: body.max_tokens,
    });
    return c.json({ thread });
  });

  app.post('/api/brainstorm/threads/:id/post', async (c) => {
    const body = (await c.req.json()) as {
      role?: string;
      source_session?: string;
      content?: string;
      evidence_uris?: string[];
    };
    const res = brainstorm.post(c.req.param('id'), {
      role: (body.role ?? 'proposer') as 'proposer' | 'challenger' | 'devils_advocate' | 'moderator',
      source_session: body.source_session ?? 'unknown',
      content: String(body.content ?? ''),
      evidence_uris: Array.isArray(body.evidence_uris) ? body.evidence_uris : [],
    });
    // 统一 200：`ok` 表达业务结果，避免把「沙箱收敛关闭」错当 HTTP 错误。
    return c.json(res, 200);
  });

  app.post('/api/brainstorm/threads/:id/promote', async (c) => {
    const body = (await c.req.json()) as { message_id?: string; role?: string };
    const res = brainstorm.promoteToProposal(c.req.param('id'), String(body.message_id ?? ''), {
      role: body.role ?? 'single',
    });
    return c.json(res, 200);
  });

  /** 记忆检索：与资料库共用同一份 kernel 记忆，单独接口便于工作台按会话时点查询。 */
  app.get('/api/agent/memory', async (c) => {
    const q = c.req.query('q') || '跨境金融风险';
    const asOf = c.req.query('as_of') || new Date().toISOString();
    const topK = Math.min(Math.max(Number(c.req.query('top_k') ?? 20), 1), 50);
    try {
      const res = await kernel.request('memory.search', { query: q, as_of: asOf, top_k: topK });
      const stats = await kernel.request('memory.stats', {});
      return c.json({ res, stats });
    } catch (err) {
      return c.json({
        res: { hits: [] },
        stats: {},
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  /** Dream：调用内核深层反思，回看历史预警与事后走势；不做任何伪造的去重数字。 */
  app.post('/api/agent/dream', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      as_of?: string;
      lookback_days?: number;
      horizon?: number;
      session_id?: string;
    };
    const started = Date.now();
    const lookback = Math.min(Math.max(body.lookback_days ?? 120, 10), 2000);
    const horizon = Math.min(Math.max(body.horizon ?? 20, 1), 120);
    const runReflection = (asOf: string) =>
      kernel.request<{
        window?: Record<string, unknown>;
        performance?: Record<string, unknown>;
        cases?: unknown[];
        limitations?: string[];
      }>('reflection.deep', { as_of: asOf, lookback_days: lookback, horizon }, 120_000);

    // 复盘需要「当日信号」存在。CFSI 会在概览页按需计算，但 signals 表只有
    // 真正跑过 signal.compute 才有记录；这里先补算一次，再复盘。
    const ensureSignal = async (asOf: string) => {
      try {
        await kernel.request('signal.compute', { as_of: asOf }, 60_000);
      } catch {
        /* 该日维度不足时交给 reflection 报出真实原因。 */
      }
    };

    /** 按工作日回填历史信号（并发 4），让首次 Dream 也有可复盘的窗口。 */
    const backfillSignals = async (anchor: string, days: number) => {
      const weekdays: string[] = [];
      const cursor = new Date(`${anchor}T00:00:00Z`);
      for (let i = 0; i < days * 2 && weekdays.length < days; i += 1) {
        cursor.setUTCDate(cursor.getUTCDate() - 1);
        const dow = cursor.getUTCDay();
        if (dow === 0 || dow === 6) continue;
        weekdays.push(cursor.toISOString().slice(0, 10));
      }
      let cursorIndex = 0;
      const workers = Array.from({ length: 4 }, async () => {
        while (cursorIndex < weekdays.length) {
          const day = weekdays[cursorIndex];
          cursorIndex += 1;
          await ensureSignal(day);
        }
      });
      await Promise.all(workers);
      return weekdays.length;
    };
    let backfilled = 0;

    try {
      const requested = body.as_of ?? new Date().toISOString();
      let res: Awaited<ReturnType<typeof runReflection>>;
      try {
        await ensureSignal(requested);
        res = await runReflection(requested);
      } catch {
        // 周末/停更时「今天」没有已计算信号：锚定到最后一个真正计算过 CFSI 的交易日。
        const hist = await kernel
          .request<{ columns?: string[]; rows?: unknown[][] }>('db.query', {
            view: 'cfsi_history',
            as_of: '9999-12-31',
            limit: 4000,
          })
          .catch(() => null);
        const cols = hist?.columns ?? [];
        const idx = cols.indexOf('as_of');
        let latest: string | null = null;
        if (idx >= 0) {
          for (const row of hist?.rows ?? []) {
            const day = String(row[idx] ?? '').slice(0, 10);
            if (/^\d{4}-\d{2}-\d{2}$/.test(day) && (!latest || day > latest)) latest = day;
          }
        }
        if (!latest) throw new Error('没有可用于复盘的已计算信号');
        await ensureSignal(latest);
        try {
          res = await runReflection(latest);
        } catch {
          // 复盘需要「窗口内每一天」都有信号。首次 Dream 时只补了锚点，
          // 这里按工作日回填 lookback 内的信号，再复盘一次。
          backfilled = await backfillSignals(latest, lookback);
          res = await runReflection(latest);
        }
      }
      if (body.session_id) {
        agentStore.appendEvent({
          ts: new Date().toISOString(),
          session_id: body.session_id,
          kind: 'dream',
          name: 'reflection.deep',
          status: 'ok',
          latency_ms: Date.now() - started,
          detail: { performance: res?.performance ?? {}, cases: res?.cases?.length ?? 0 },
        });
      }
      const stats = await kernel
        .request<Record<string, unknown>>('memory.stats', {})
        .catch(() => ({}) as Record<string, unknown>);
      return c.json({
        ok: true,
        window: res?.window ?? {},
        performance: res?.performance ?? {},
        cases: res?.cases?.length ?? 0,
        limitations: res?.limitations ?? [],
        backfilled_days: backfilled,
        stats,
      });
    } catch (err) {
      return c.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, 200);
    }
  });

  app.post('/api/agent/suggestions', async (c) => {
    const body = (await c.req.json()) as {
      asOf?: string;
      pageContext?: {
        space?: string;
        title?: string;
        facts?: Array<{ label?: string; value?: string }>;
      };
      contextCard?: DecisionCard | null;
    };

    const title = body.pageContext?.title?.trim() || '';
    const facts = (body.pageContext?.facts ?? [])
      .filter((fact) => fact?.label && fact?.value && fact.value !== '—' && fact.label !== '时点')
      .slice(0, 6) as Array<{ label: string; value: string }>;
    const card = body.contextCard ?? null;
    const asOf = body.asOf ?? new Date().toISOString();

    if (facts.length === 0 && !card) {
      return c.json({ ok: false, questions: [], error: '当前页面没有可用于生成问题的上下文' });
    }

    const key = JSON.stringify({
      title,
      facts,
      asOf: asOf.slice(0, 13),
      card: card
        ? {
            run_id: card.run_id,
            level: card.risk_level,
            cfsi: card.cfsi_value,
            conflicts: card.verification?.unresolved_conflicts ?? 0,
            headline: card.headline,
          }
        : null,
    });
    const cached = suggestionCache.get(key);
    if (cached && Date.now() - cached.at < 10 * 60_000) {
      return c.json({ ok: true, questions: cached.questions, cached: true });
    }

    const cardLine = card
      ? `当前研判：等级=${card.risk_level}，CFSI=${card.cfsi_value ?? 'N/A'}，未裁决冲突=${card.verification?.unresolved_conflicts ?? 0}，主题=${card.headline}`
      : '';
    // Prompt 是数据：统一走 Registry，禁止在此内联 system prompt。
    const system = promptRegistry.compose('suggest');
    const user = [
      title ? `页面：${title}` : '',
      `时点：${asOf.slice(0, 10)}`,
      facts.length ? `事实：\n${facts.map((fact) => `- ${fact.label} ${fact.value}`).join('\n')}` : '',
      cardLine,
      '请生成 3 个问题。',
    ]
      .filter(Boolean)
      .join('\n');

    try {
      const { json } = await router.generateJson({
        slot: 'multimodal_fast',
        system,
        user,
        maxTokens: 500,
      });
      const raw = Array.isArray(json.questions) ? json.questions : [];
      const cleaned = raw
        .filter((item): item is string => typeof item === 'string')
        .map((item) =>
          item
            .trim()
            .replace(/^\s*(\d+[.、)]|[-*•])\s*/, '')
            .replace(/^["'“”]+|["'“”]+$/g, '')
            .trim(),
        )
        .map((item) => (item.length > 24 ? `${item.slice(0, 24)}…` : item))
        .filter((item) => item.length >= 10);
      const questions = [...new Set(cleaned)].slice(0, 3);
      if (questions.length > 0) {
        suggestionCache.set(key, { at: Date.now(), questions });
        if (suggestionCache.size > 200) {
          const oldest = [...suggestionCache.entries()].sort((a, b) => a[1].at - b[1].at)[0];
          if (oldest) suggestionCache.delete(oldest[0]);
        }
      }
      return c.json({ ok: true, questions });
    } catch (err) {
      return c.json(
        { ok: false, questions: [], error: err instanceof Error ? err.message : String(err) },
        200,
      );
    }
  });

  /**
   * 工具轨迹的展示口径：中文动作名 + 可读摘要。
   * 只做展示映射，不改 ACI 的 name（契约仍以动词名为准）。
   */
  const TOOL_LABELS: Record<string, string> = {
    find: '检索资源',
    read: '读取内容',
    fetch: '外部抓取',
    note: '写入工作区',
    cite: '引用核验',
    propose: '提交提案',
    ask_human: '请求人工',
    tool_search: '发现工具',
    risk_measure: '风险度量',
    systemic_risk: '系统性风险',
    capital_flow: '资金流',
    funding_cost: '融资成本',
    scenario: '情景推演',
    forecast: '预测',
    knowledge_search: '知识检索',
    dimension_dispersion: '维度离散度',
    capital_linkage: '资本关联',
  };

  const toolLabel = (name: string) => TOOL_LABELS[name] ?? name;

  const summarizeToolOutput = (output: unknown): string => {
    if (typeof output === 'string') return output.slice(0, 220);
    if (!output || typeof output !== 'object') return '完成';
    const r = output as Record<string, unknown>;
    if (r.ok === false) {
      const kind = typeof r.kind === 'string' ? r.kind : '工具失败';
      const reason = typeof r.reason === 'string' ? r.reason : '';
      return reason ? `${kind}：${reason}` : kind;
    }
    if (typeof r.summary === 'string' && r.summary.trim()) return r.summary;
    if (typeof r.filtered === 'boolean' && r.filtered) return '内容相关性偏低，已过滤';
    return '已返回结果';
  };

  const handleOf = (output: unknown): string | null => {
    if (!output || typeof output !== 'object') return null;
    const handle = (output as Record<string, unknown>).handle;
    return typeof handle === 'string' && handle.length > 0 ? handle : null;
  };

  const citationKind = (handle: string): AgentCitation['kind'] => {
    if (handle.startsWith('kb://')) return 'kb';
    if (handle.startsWith('mem://')) return 'memory';
    return 'card';
  };

  /**
   * 从工具返回里抽取可展示的引用。
   * `find` 返回 `hits[]`（无 handle），`read` 等返回 `handle`；两条路径都收，
   * 但 `view://current` 是页面上下文而非证据，一律过滤。
   */
  const collectCitations = (output: unknown): AgentCitation[] => {
    if (!output || typeof output !== 'object') return [];
    const result: AgentCitation[] = [];
    const record = output as Record<string, unknown>;
    const handle = handleOf(output);
    const summary = summarizeToolOutput(output);
    if (handle && !handle.startsWith('view://')) {
      result.push({
        id: handle,
        kind: citationKind(handle),
        title: summary.slice(0, 60) || handle,
        excerpt: summary.slice(0, 220),
        source: handle,
        score: null,
      });
    }
    const hits = Array.isArray(record.hits) ? record.hits : [];
    for (const hit of hits.slice(0, 3)) {
      if (!hit || typeof hit !== 'object') continue;
      const item = hit as Record<string, unknown>;
      const uri = typeof item.uri === 'string' ? item.uri : '';
      if (!uri || uri.startsWith('view://')) continue;
      const kind = typeof item.kind === 'string' ? item.kind : '';
      result.push({
        id: uri,
        kind: kind === 'memory' ? 'memory' : kind === 'kb' ? 'kb' : citationKind(uri),
        title: typeof item.title === 'string' ? item.title.slice(0, 60) : uri,
        excerpt: typeof item.excerpt === 'string' ? item.excerpt.slice(0, 220) : undefined,
        source: uri,
        score: typeof item.score === 'number' ? item.score : null,
      });
    }
    return result;
  };

  app.post('/api/agent/chat', async (c) => {
    const body = (await c.req.json()) as {
      sessionId?: string;
      question: string;
      contextCard?: DecisionCard | null;
      asOf?: string;
      pageContext?: {
        space?: string;
        title?: string;
        facts?: Array<{ label?: string; value?: string }>;
      };
      viewContext?: {
        space?: string;
        route?: string;
        title?: string;
        as_of?: string;
        resources?: string[];
        selection?: { kind?: string; uri?: string; text?: string } | null;
        visible_range?: { start: string; end: string };
        actions?: string[];
        action_catalog?: Array<{ id: string; label: string; risk: 'L0' | 'L1' | 'L2'; enabled?: boolean }>;
      };
      history?: Array<{ role: 'user' | 'assistant'; content: string }>;
      /** 编辑某条历史用户消息：在原位置生成新分支。 */
      editOf?: string;
      /** 重新生成某条助手消息：在同父节点下追加一个版本。 */
      regenerateOf?: string;
    };
    const questionInput = (body.question ?? '').trim();
    const session = body.sessionId ? agentStore.get(body.sessionId) : null;
    const active = session ?? agentStore.create(questionInput.slice(0, 28));
    // 同一会话同时只允许一个 run：先停旧 run 并等它落盘，再决定新分支的父节点。
    await stopSessionRunAndWait(active.id);

    const all = agentStore.messages(active.id);
    const findById = (id?: string | null) => (id ? (all.find((m) => m.id === id) ?? null) : null);
    const regenerating = findById(body.regenerateOf);
    const editing = findById(body.editOf);

    let question = questionInput;
    let userMessage: AgentMessage;
    let assistantParentId: string | null;

    if (regenerating && regenerating.role === 'assistant') {
      // 重新生成：不新增用户消息，复用其父节点，在同一位置产出新版本。
      const parent = findById(regenerating.parent_id);
      question = (parent?.content ?? questionInput).trim() || questionInput;
      userMessage =
        parent ??
        ({
          id: `u_${regenerating.id}`,
          session_id: active.id,
          role: 'user',
          content: question,
          created_at: new Date().toISOString(),
          citations: [],
          tools: [],
          surface_ids: [],
          parts: [],
          parent_id: regenerating.parent_id,
          stop_reason: 'done',
        } satisfies AgentMessage);
      assistantParentId = regenerating.parent_id;
    } else if (editing && editing.role === 'user') {
      // 编辑历史：新的用户版本挂在与原消息相同的父节点下，旧分支保留。
      question = questionInput;
      userMessage = {
        id: newMessageId(),
        session_id: active.id,
        role: 'user',
        content: question,
        created_at: new Date().toISOString(),
        citations: [],
        tools: [],
        surface_ids: [],
        parts: [],
        parent_id: editing.parent_id,
        stop_reason: 'done',
      };
      agentStore.append(userMessage);
      assistantParentId = userMessage.id;
    } else {
      if (!question) return c.json({ error: '缺少问题内容' }, 400);
      const parent = agentStore.get(active.id)?.leaf_message_id ?? all[all.length - 1]?.id ?? null;
      userMessage = {
        id: newMessageId(),
        session_id: active.id,
        role: 'user',
        content: question,
        created_at: new Date().toISOString(),
        citations: [],
        tools: [],
        surface_ids: [],
        parts: [],
        parent_id: parent,
        stop_reason: 'done',
      };
      agentStore.append(userMessage);
      assistantParentId = userMessage.id;
    }

    const assistantId = newMessageId();
    const runId = `run_${newMessageId()}`;
    const run: RunState = {
      runId,
      sessionId: active.id,
      assistantId,
      userMessage,
      controller: new AbortController(),
      phase: 'thinking',
      statusText: '思考中',
      startedAt: Date.now(),
      parts: [],
      content: '',
      retry: null,
      error: null,
      pendingAction: null,
      listeners: new Set(),
      done: Promise.resolve(),
      resolveDone: () => undefined,
    };
    run.done = new Promise<void>((resolve) => {
      run.resolveDone = resolve;
    });
    runs.set(runId, run);
    sessionRun.set(active.id, runId);
    agentStore.setRunStatus(active.id, 'running', { unread: false });

    const asOfIso = body.asOf ?? active.as_of ?? new Date().toISOString();
    const contextNote =
      [
        body.pageContext?.title,
        body.contextCard ? `run_${body.contextCard.run_id.slice(-8)}` : '',
        `时点 ${asOfIso.slice(0, 10)}`,
      ]
        .filter(Boolean)
        .join('；') || `时点 ${asOfIso.slice(0, 10)}`;

    /**
     * run 的独立执行体：不依赖任何 HTTP 连接。客户端断开后继续跑完并落盘，
     * 只是不再有订阅者接收事件。
     */
    const execute = async () => {
      const started = run.startedAt;
      const traces = new Map<string, AgentToolTrace>();
      const traceOrder: string[] = [];
      const citations: AgentCitation[] = [];
      const citationIds = new Set<string>();
      let currentStep = 0;
      let stepStartedAt = 0;
      let toolSeq = 0;
      let totalTokens = 0;

      const setPhase = (phase: RunState['phase'], text: string) => {
        run.phase = phase;
        run.statusText = text;
        emit(run, 'phase', { phase, text });
      };
      const appendPartText = (type: 'text' | 'reasoning', delta: string) => {
        const last = run.parts[run.parts.length - 1];
        if (last?.type === type && last.step === currentStep) {
          last.text += delta;
        } else {
          run.parts.push({ type, step: currentStep, text: delta });
        }
        if (type === 'text') run.content += delta;
      };
      const upsertTracePart = (trace: AgentToolTrace) => {
        const index = run.parts.findIndex((part) => part.type === 'tool' && part.trace.id === trace.id);
        if (index >= 0) run.parts[index] = { type: 'tool', step: currentStep, trace };
        else run.parts.push({ type: 'tool', step: currentStep, trace });
      };
      // 一步的耗时 = 从该步开始到下一步开始（或本轮结束）的墙钟时间，
      // 天然包含模型推理与工具执行，避免前端只看到工具毫秒数。
      const finalizeStep = (step: number) => {
        if (step <= 0 || stepStartedAt === 0) return;
        const durationMs = Math.max(0, Date.now() - stepStartedAt);
        stepStartedAt = 0;
        const start = run.parts.find((part) => part.type === 'step-start' && part.step === step);
        if (start && start.type === 'step-start') start.duration_ms = durationMs;
        emit(run, 'step_end', { step, duration_ms: durationMs });
      };
      const persist = (stopReason: 'done' | 'stopped' | 'failed'): AgentMessage | null => {
        if (run.parts.length === 0 && run.content) {
          run.parts.push(
            { type: 'step-start', step: currentStep },
            { type: 'text', step: currentStep, text: run.content },
          );
        }
        const tools = traceOrder
          .map((id) => traces.get(id))
          .filter((trace): trace is AgentToolTrace => Boolean(trace));
        if (run.parts.length === 0 && !run.content.trim()) return null;
        const assistant: AgentMessage = {
          id: assistantId,
          session_id: active.id,
          role: 'assistant',
          content: run.content,
          created_at: new Date().toISOString(),
          citations,
          tools,
          usage: {
            tool_calls: tools.length,
            recall_hits: citations.length,
            memory_writes: 0,
            latency_ms: Date.now() - started,
            total_tokens: totalTokens,
          },
          surface_ids: [],
          parts: run.parts,
          context_note: contextNote,
          parent_id: assistantParentId,
          stop_reason: stopReason,
        };
        agentStore.append(assistant);
        return assistant;
      };

      try {
        const model = await createGatewayModel(router, 'long_context_causal');
        const latest = agentStore.get(active.id) ?? active;
        const unit = resolveResearchUnit({ session: latest, dataHome });
        const pageLine = body.pageContext
          ? `当前页面：${body.pageContext.title ?? ''} ${(body.pageContext.facts ?? [])
              .slice(0, 5)
              .map((f) => `${f.label ?? ''} ${f.value ?? ''}`)
              .join(' · ')}`
          : '';
        const cardLine = body.contextCard
          ? `当前研判：等级=${body.contextCard.risk_level}，CFSI=${body.contextCard.cfsi_value ?? 'N/A'}，${body.contextCard.headline}`
          : '';
        const viewLine = body.viewContext
          ? [
              `当前视图：${body.viewContext.title ?? body.pageContext?.title ?? ''}（${body.viewContext.route ?? body.viewContext.space ?? ''}）`,
              (body.viewContext.resources ?? []).length
                ? `屏上对象：${(body.viewContext.resources ?? []).slice(0, 8).join('、')}`
                : '',
              body.viewContext.selection
                ? `当前选中：${body.viewContext.selection.kind ?? ''} ${body.viewContext.selection.uri ?? ''} ${body.viewContext.selection.text ?? ''}`.trim()
                : '',
              (body.viewContext.action_catalog ?? []).length
                ? `可用动作：\n${(body.viewContext.action_catalog ?? [])
                    .filter((a) => a.enabled !== false)
                    .slice(0, 10)
                    .map((a) => `- ${a.label}（${a.id}，${a.risk}）`)
                    .join('\n')}\nL0 可放进 Actions；L1/L2 必须调用 ask_human 并带 action_id。`
                : '',
            ]
              .filter(Boolean)
              .join('\n')
          : '';
        const prompt = [pageLine, viewLine, cardLine, question].filter(Boolean).join('\n\n');

        const actionCatalog = (body.viewContext?.action_catalog ?? []).filter(
          (action) => action.enabled !== false,
        );
        const humanBridge: HumanBridge = {
          request: (input) =>
            new Promise<HumanDecision>((resolve) => {
              const action = input.action_id
                ? actionCatalog.find((item) => item.id === input.action_id)
                : undefined;
              if (!action || action.risk === 'L0') {
                resolve({
                  decision: 'rejected',
                  result: '动作不在当前页面可用目录中；请改用目录里的 L1/L2 动作。',
                });
                return;
              }
              const requestId = `act_${newMessageId()}`;
              const pending: PendingAction = {
                request_id: requestId,
                session_id: active.id,
                run_id: runId,
                action_id: action.id,
                label: action.label,
                risk: action.risk,
                reason: input.reason,
                action_preview: input.action_preview,
                created_at: new Date().toISOString(),
                status: 'pending',
              };
              run.pendingAction = pending;
              agentStore.setPendingAction(active.id, pending);
              setPhase('waiting', '等待人工确认');

              const heartbeat = setInterval(() => emit(run, 'heartbeat', { ts: Date.now() }), 30_000);
              let timer: ReturnType<typeof setTimeout> | null = null;
              let settled = false;
              const finish = (decision: HumanDecision) => {
                if (settled) return;
                settled = true;
                clearInterval(heartbeat);
                if (timer) clearTimeout(timer);
                pendingActions.delete(requestId);
                run.pendingAction = null;
                agentStore.setPendingAction(active.id, null);
                emit(run, 'action_resolved', {
                  request_id: requestId,
                  status: decision.decision,
                  result: decision.result ?? null,
                });
                resolve(decision);
              };
              timer = setTimeout(
                () => {
                  pending.status = 'expired';
                  finish({ decision: 'timeout', result: '等待人工确认超时' });
                },
                10 * 60 * 1000,
              );
              pendingActions.set(requestId, { run, pending, timer, heartbeat, resolve: finish });
              emit(run, 'action_request', pending);
            }),
        };

        const investigationRunner = async (input: {
          asOf: string;
          mode: AnalysisMode;
          weakEvidence: boolean;
          scope?: string;
          note?: string;
        }) => {
          // 模型调用 investigate 时把研判块插入同一轮对话；过程事件与画布共用一路 SSE。
          setPhase('tool', '协同研判中');
          const block: Extract<AgentMessagePart, { type: 'investigation' }> = {
            type: 'investigation',
            step: currentStep,
            run_id: '',
            status: 'running',
            snapshots: [],
            streams: [],
            card: null,
          };
          const card = await executeInvestigationBlock(run, input, block);
          const status: 'done' | 'stopped' = card ? 'done' : 'stopped';
          return {
            run_id: card?.run_id ?? block.run_id,
            status,
            card,
            summary: card
              ? `研判完成：${card.risk_level}，置信度 ${card.confidence.toFixed(2)}，证据 ${card.evidence.length} 条`
              : '研判已停止，阶段快照保留',
          };
        };

        const out = await runExploreTurn(
          {
            model,
            kernel,
            gate: aciGate,
            registry: promptRegistry,
            threads,
            repoRoot,
            promptId: 'copilot_chat',
            decisionPort,
            humanBridge,
            investigationRunner,
          },
          {
            unit,
            roleId: 'single',
            question: prompt,
            // 用 run 自己的 controller，而不是请求信号：断连不中止运行。
            abortSignal: run.controller.signal,
            // 每个模型 step 开一张过程卡片；前端按 step 分组，不再把所有工具塞进一个按钮。
            onStepStart: async (step) => {
              finalizeStep(currentStep);
              currentStep = step;
              stepStartedAt = Date.now();
              run.parts.push({ type: 'step-start', step });
              setPhase('thinking', '思考中');
              emit(run, 'step_start', { step });
            },
            // 真流式：模型每吐出一段就下发，前端不必等整轮结束再一次性回放。
            onTextDelta: async (delta, step) => {
              appendPartText('text', delta);
              run.retry = null;
              setPhase('answering', '生成回答');
              emit(run, 'text_delta', { delta, step });
            },
            // 网关返回 reasoning 时单独下发；不返回则前端不会出现空推理区。
            onReasoningDelta: async (delta, step) => {
              appendPartText('reasoning', delta);
              setPhase('thinking', '思考中');
              emit(run, 'reasoning_delta', { delta, step });
            },
            // 工具生命周期：同一 toolCallId 先 running、后 ok/error，
            // 前端按 id 原地更新，不会出现重复行或永远转圈。
            onToolStart: async ({ id, name, input }) => {
              const traceId = id || `t_${++toolSeq}`;
              const trace: AgentToolTrace = {
                id: traceId,
                name,
                label: toolLabel(name),
                status: 'running',
                latency_ms: 0,
                summary: '执行中…',
                detail: { input },
              };
              if (!traces.has(traceId)) traceOrder.push(traceId);
              traces.set(traceId, trace);
              upsertTracePart(trace);
              setPhase('tool', `正在调用${trace.label}`);
              emit(run, 'tool', { ...trace, step: currentStep });
            },
            onToolEnd: async ({ id, name, output, ok, durationMs }) => {
              const traceId = id || `t_${++toolSeq}`;
              const previous = traces.get(traceId);
              const summary = summarizeToolOutput(output);
              const trace: AgentToolTrace = {
                id: traceId,
                name,
                label: toolLabel(name),
                status: ok ? 'ok' : 'error',
                latency_ms: Math.max(0, Math.round(durationMs)),
                summary,
                detail: { input: previous?.detail?.input, output },
              };
              if (!previous) traceOrder.push(traceId);
              traces.set(traceId, trace);
              upsertTracePart(trace);
              setPhase('thinking', '思考中');
              emit(run, 'tool', { ...trace, step: currentStep });
              agentStore.appendEvent({
                ts: new Date().toISOString(),
                session_id: active.id,
                kind: 'tool',
                name,
                status: trace.status === 'running' ? 'ok' : trace.status,
                latency_ms: trace.latency_ms,
                detail: trace.detail,
              });

              // 引用只收可溯源的证据；同一句柄只保留一次，避免徽标重复。
              if (ok) {
                for (const citation of collectCitations(output)) {
                  if (citationIds.has(citation.id)) continue;
                  citationIds.add(citation.id);
                  citations.push(citation);
                  if (citations.length >= 8) break;
                }
              }
            },
            onRetry: async (progress) => {
              // 上一次尝试里已开始但未结束的工具不会再收到 End 事件，
              // 标记为跳过，避免前端留下永远转圈的轨迹。
              for (const [id, trace] of traces) {
                if (trace.status !== 'running') continue;
                const skipped: AgentToolTrace = {
                  ...trace,
                  status: 'skipped',
                  summary: '连接中断，已随重试中止',
                };
                traces.set(id, skipped);
                upsertTracePart(skipped);
                emit(run, 'tool', { ...skipped, step: currentStep });
              }
              run.retry = {
                attempt: progress.attempt,
                max_attempts: progress.maxAttempts,
                delay_ms: progress.delayMs,
                reason: progress.reason,
              };
              setPhase('retry', `网关波动，第 ${progress.attempt}/${progress.maxAttempts} 次重试`);
              emit(run, 'retry', run.retry);
            },
          },
        );

        totalTokens = out.usage.totalTokens;
        // 本轮结束：结算最后一步的耗时（含模型推理与工具）。
        finalizeStep(currentStep);
        // 空回答不伪造正文：有工具时过程行本身已可核对；完全无输出则显式报错。
        if (!run.content.trim() && out.toolCalls.length === 0) {
          throw new Error('模型返回了空回答，请重试或检查模型网关。');
        }
        const assistant = persist('done');
        agentStore.appendEvent({
          ts: new Date().toISOString(),
          session_id: active.id,
          kind: 'message',
          name: 'assistant.reply',
          status: 'ok',
          latency_ms: assistant?.usage?.latency_ms,
          detail: {
            runtime: 'ai-sdk',
            tools: traceOrder.length,
            citations: citations.length,
            ui_template: out.uiTemplate,
            stop: out.stop,
          },
        });
        agentStore.setRunStatus(active.id, 'done', { unread: true });
        run.phase = 'done';
        run.statusText = '已完成';
        run.retry = null;
        emit(run, 'done', { message: assistant, session: agentStore.get(active.id) });
      } catch (err) {
        const aborted = run.controller.signal.aborted;
        const message = err instanceof Error ? err.message : String(err);
        const stopReason = aborted ? 'stopped' : 'failed';
        // 停止/失败保留已产出内容，标注终止原因，便于重试或继续。
        persist(stopReason);
        agentStore.appendEvent({
          ts: new Date().toISOString(),
          session_id: active.id,
          kind: 'error',
          name: 'assistant.reply',
          status: 'error',
          latency_ms: Date.now() - started,
          detail: { message: aborted ? 'stopped' : message },
        });
        agentStore.setRunStatus(active.id, stopReason, { unread: true });
        run.phase = stopReason;
        run.statusText = aborted ? '已停止' : '生成失败';
        run.retry = null;
        if (aborted) {
          emit(run, 'stopped', { message: '已停止', session: agentStore.get(active.id) });
        } else {
          run.error = message;
          emit(run, 'error', { message, session: agentStore.get(active.id) });
        }
      } finally {
        for (const [requestId, waiter] of pendingActions) {
          if (waiter.run !== run) continue;
          clearInterval(waiter.heartbeat);
          clearTimeout(waiter.timer);
          pendingActions.delete(requestId);
          waiter.pending.status = 'expired';
          waiter.pending.result = '运行已结束';
        }
        run.pendingAction = null;
        agentStore.setPendingAction(active.id, null);
        runs.delete(runId);
        if (sessionRun.get(active.id) === runId) sessionRun.delete(active.id);
        run.resolveDone();
      }
    };

    let started = false;
    return streamSSE(c, async (stream) => {
      let closed = false;
      let queue: Promise<void> = Promise.resolve();
      // 所有 SSE 写入串行化：文本增量、工具状态与重试事件不会互相穿插。
      const listener = (event: string, data: unknown) => {
        if (closed) return;
        queue = queue
          .catch(() => undefined)
          .then(() =>
            stream.writeSSE({ event, data: JSON.stringify(data) }).catch(() => {
              // 客户端已断开：只停止转发，run 本身继续。
              closed = true;
            }),
          );
      };
      run.listeners.add(listener);
      await stream
        .writeSSE({
          event: 'session',
          data: JSON.stringify({
            session: agentStore.get(active.id),
            run_id: runId,
            assistant_id: assistantId,
            user_message: userMessage,
          }),
        })
        .catch(() => {
          closed = true;
        });

      const disconnected = new Promise<void>((resolve) => {
        if (c.req.raw.signal.aborted) resolve();
        else c.req.raw.signal.addEventListener('abort', () => resolve(), { once: true });
      });
      if (!started) {
        started = true;
        void execute();
      }
      // 连接断开只让本次订阅结束，不等待也不中止 run。
      await Promise.race([run.done, disconnected]);
      closed = true;
      run.listeners.delete(listener);
      await queue.catch(() => undefined);
    });
  });

  /** 人工确认挂起动作：resolve 同一 run 里等待的 Promise，agent 继续生成。 */
  app.post('/api/agent/action', async (c) => {
    const body = (await c.req.json()) as {
      sessionId?: string;
      requestId?: string;
      decision?: 'approve' | 'reject';
      confirmed?: boolean;
      result?: string;
    };
    if (!body.sessionId || !body.requestId || !body.decision) {
      return c.json({ error: '缺少 sessionId / requestId / decision' }, 400);
    }
    const waiter = pendingActions.get(body.requestId);
    if (!waiter) return c.json({ error: '动作已结束或不存在' }, 404);
    if (waiter.pending.session_id !== body.sessionId) {
      return c.json({ error: '动作不属于该会话' }, 403);
    }
    if (waiter.pending.risk === 'L2' && body.decision === 'approve' && body.confirmed !== true) {
      return c.json({ error: 'L2 动作需要二次确认' }, 400);
    }
    waiter.pending.status = body.decision === 'approve' ? 'approved' : 'rejected';
    waiter.pending.result = body.result;
    agentStore.appendEvent({
      ts: new Date().toISOString(),
      session_id: waiter.pending.session_id,
      kind: 'tool',
      name: 'human.action',
      status: 'ok',
      detail: {
        request_id: waiter.pending.request_id,
        action_id: waiter.pending.action_id,
        decision: body.decision,
        confirmed: body.confirmed ?? false,
        result: body.result ?? null,
      },
    });
    waiter.resolve({
      decision: body.decision === 'approve' ? 'approved' : 'rejected',
      result: body.result,
      confirmed: body.confirmed,
    });
    return c.json({ ok: true });
  });

  app.post('/api/files/upload', async (c) => {
    const formData = await c.req.formData();
    const file = formData.get('file');
    if (!file || !(file instanceof File)) return c.json({ error: '未检测到上传文件' }, 400);
    if (file.size > MAX_UPLOAD_BYTES) return c.json({ error: '文件超过 50MB 上限' }, 413);
    const buf = Buffer.from(await file.arrayBuffer());
    const res = await handleDroppedFile({
      fileName: safeUploadName(file.name),
      buffer: buf,
      dataHome,
      collector,
      kernel,
      asOf: c.req.query('as_of') || undefined,
    });
    return c.json(res);
  });

  // 实时采集：collector collect.run → 规范化 NDJSON → kernel pit.ingest
  app.post('/api/collect/run', async (c) => {
    const body = (await c.req.json()) as { source_id?: string; as_of?: string };
    if (!body.source_id) return c.json({ ok: false, error: '缺少 source_id' }, 400);
    try {
      const outcome = await pipeline.collectAndIngest(body.source_id, body.as_of);
      return c.json({ ok: true, ...outcome });
    } catch (err) {
      return c.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, 500);
    }
  });

  // 批量采集全部启用来源（用于冷启动后的增量刷新）
  app.post('/api/collect/all', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { as_of?: string };
    try {
      const list = await collector.request<{ sources?: Array<{ id: string; enabled?: boolean }> }>(
        'sources.list',
        { include_disabled: false },
      );
      const ids = (list?.sources ?? []).filter((s) => s.enabled !== false).map((s) => s.id);
      const results: Array<{ source_id: string; ok: boolean; rows?: number; error?: string }> = [];
      for (const id of ids) {
        try {
          const outcome = await pipeline.collectAndIngest(id, body.as_of);
          results.push({ source_id: id, ok: true, rows: outcome.rows });
        } catch (err) {
          results.push({ source_id: id, ok: false, error: err instanceof Error ? err.message : String(err) });
        }
      }
      return c.json({ ok: true, results });
    } catch (err) {
      return c.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, 500);
    }
  });

  // 冷启动：装载内置历史种子（真实历史观测，非 mock），使工具链滚动窗口立刻可用
  app.post('/api/bootstrap/seed', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { path?: string };
    const seedPath = body.path ?? path.join(dataHome, 'seed_primary_obs.jsonl');
    try {
      const outcome = await pipeline.bootstrapSeed(seedPath);
      return c.json({ ok: true, ...outcome });
    } catch (err) {
      return c.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, 500);
    }
  });

  // 知识库索引：幂等，未建索引时 knowledge_search 会 E_DATA_MISSING
  app.post('/api/kb/index', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { force?: boolean };
    try {
      const res = await pipeline.ensureKbIndex(Boolean(body.force));
      return c.json({ ok: true, ...res });
    } catch (err) {
      return c.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, 500);
    }
  });

  app.get('/api/situation/overview', async (c) => {
    const asOf = c.req.query('as_of') || new Date().toISOString();
    const traceDir = path.join(dataHome, 'traces');
    const investigations = fs.existsSync(traceDir)
      ? fs
          .readdirSync(traceDir)
          .filter((f) => f.endsWith('.json'))
          .sort()
          .reverse()
          .slice(0, 30)
          .map((f) => {
            const card = JSON.parse(fs.readFileSync(path.join(traceDir, f), 'utf8')) as DecisionCard;
            return {
              run_id: card.run_id,
              as_of: card.as_of,
              campaign_id: card.campaign_id,
              mode: card.mode,
              risk_level: card.risk_level,
              headline: card.headline,
              created_at: card.created_at,
            };
          })
      : [];
    const latest = investigations.length
      ? (JSON.parse(
          fs.readFileSync(path.join(traceDir, `${investigations[0].run_id}.json`), 'utf8'),
        ) as DecisionCard)
      : null;

    try {
      const cfsi = await kernel.request<{
        dims?: Record<string, unknown>;
        missing_dims?: string[];
      }>('cfsi.compute', { as_of: asOf });
      const rawHist = (await kernel.request('db.query', {
        view: 'cfsi_history',
        as_of: asOf,
        limit: 180,
      })) as { columns?: string[]; rows?: unknown[][] };
      const rows = zipRows(rawHist?.columns, rawHist?.rows);
      const coverage = assessCoverage({
        availableDims: Object.keys(cfsi?.dims ?? {}),
        missingDims: Array.isArray(cfsi?.missing_dims) ? cfsi.missing_dims : [],
      });

      // 分期限预警概率：来自 kernel signal.compute 的确定性结果。
      // 缺失即 null（显示「未接入」），绝不复制单一值冒充三个期限。
      const numOrNull = (v: unknown): number | null =>
        typeof v === 'number' && Number.isFinite(v) ? v : null;
      let horizons = { h5: null as number | null, h10: null as number | null, h20: null as number | null };
      let horizonDiagnostics: unknown = null;
      try {
        const signal = await kernel.request<{
          horizons?: Record<string, unknown>;
          horizon_diagnostics?: unknown;
        }>('signal.compute', { as_of: asOf });
        horizons = {
          h5: numOrNull(signal?.horizons?.['5']),
          h10: numOrNull(signal?.horizons?.['10']),
          h20: numOrNull(signal?.horizons?.['20']),
        };
        horizonDiagnostics = signal?.horizon_diagnostics ?? null;
      } catch {
        // 信号不可算时保持三个 null，并在诊断里如实标注原因。
        horizonDiagnostics = [{ reason: 'signal.compute 不可用', fallback_used: false }];
      }

      // 三主体影响：取最近一次研判的 role_cards；标 run_id/as_of 与陈旧标记。
      const dayOf = (iso: string | undefined | null) => (iso ? iso.slice(0, 10) : '');
      const actorSnapshot = latest
        ? {
            run_id: latest.run_id,
            as_of: latest.as_of,
            stale: dayOf(latest.as_of) !== dayOf(asOf),
            cards: (latest.role_cards ?? []).map((card) => ({
              role: card.role,
              display_name: card.display_name,
              horizon_days: card.horizon_days,
              risk_level: card.risk_level,
              action_label_zh: card.action_label_zh,
              action_rationale: card.action_rationale,
              headline: card.headline,
            })),
          }
        : null;

      // 待办聚合：只聚合本接口能确证的来源（复核 / 冲突 / 数据缺口）。
      const todos: Array<{
        kind: 'review' | 'conflict' | 'data';
        title: string;
        detail: string;
        run_id?: string;
      }> = [];
      if (latest?.hitl_status === 'pending') {
        todos.push({
          kind: 'review',
          title: '待人工复核',
          detail: latest.headline,
          run_id: latest.run_id,
        });
      }
      if (latest && latest.verification?.unresolved_conflicts > 0) {
        todos.push({
          kind: 'conflict',
          title: `未解决冲突 ${latest.verification.unresolved_conflicts} 项`,
          detail: '需在研判冲突矩阵中裁决',
          run_id: latest.run_id,
        });
      }
      if (coverage && coverage.gaps.length > 0) {
        todos.push({
          kind: 'data',
          title: `数据缺口 ${coverage.gaps.length} 项`,
          detail: coverage.gaps
            .slice(0, 3)
            .map((g) => g.dimension)
            .join('、'),
        });
      }

      const snapshotId = `snap_${dayOf(asOf).replace(/-/g, '')}`;

      return c.json({
        cfsi,
        history: { rows },
        latest,
        investigations,
        coverage,
        horizons,
        horizon_diagnostics: horizonDiagnostics,
        actor_snapshot: actorSnapshot,
        todos,
        snapshot: { snapshot_id: snapshotId, as_of: asOf, derived_from: snapshotId },
      });
    } catch (err) {
      return c.json({
        cfsi: null,
        history: { rows: [] },
        latest,
        investigations,
        coverage: null,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  app.get('/api/library/sources', async (c) => {
    try {
      const list = await collector.request('sources.list', { include_disabled: false });
      const health = await collector.request('sources.health', {});
      return c.json({ list, health });
    } catch (err) {
      return c.json({
        list: { sources: [] },
        health: { entries: [] },
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  app.post('/api/library/sources/:id/probe', async (c) => {
    const res = await collector.request('sources.probe', { source_id: c.req.param('id'), timeout_s: 15 });
    return c.json(res);
  });

  app.get('/api/library/memory', async (c) => {
    const q = c.req.query('q') || '跨境金融风险';
    const asOf = c.req.query('as_of') || new Date().toISOString();
    try {
      const res = await kernel.request('memory.search', { query: q, as_of: asOf, top_k: 20 });
      const stats = await kernel.request('memory.stats', {});
      return c.json({ res, stats });
    } catch (err) {
      return c.json({
        res: { hits: [] },
        stats: {},
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  const experimentStore = new Map<string, ExperimentReport>();
  /** 危机回放结果缓存：同一批情景在 10 分钟内复用，避免每次打开研究页都重算 20 次 CFSI。 */
  let crisisCache: { key: string; at: number; data: CrisisCaseResult[] } | null = null;
  const a2uiIdempotency = new Set<string>();

  app.post('/api/a2ui/action', async (c) => {
    const body = (await c.req.json()) as {
      action_id: string;
      idempotency_key: string;
      payload?: Record<string, unknown>;
    };
    if (a2uiIdempotency.has(body.idempotency_key)) {
      return c.json({ ok: true, deduplicated: true, action_id: body.action_id });
    }
    a2uiIdempotency.add(body.idempotency_key);
    return c.json({
      ok: true,
      deduplicated: false,
      action_id: body.action_id,
      executed_at: new Date().toISOString(),
    });
  });

  app.post('/api/experiments/run', async (c) => {
    const body = (await c.req.json()) as {
      preset: 'P1' | 'P2' | 'P3';
      arms: Array<'single' | 'independent' | 'collaborative'>;
      weak_evidence: boolean;
      enable_mi_memory: boolean;
      lock_models: boolean;
      dates: string[];
    };
    const flagsBase = AblationFlagsSchema.parse({
      weak_evidence: body.weak_evidence,
      enable_mi_memory: body.enable_mi_memory,
      lock_models: body.lock_models,
    });
    try {
      // 真跑 orchestrator：每个 (臂 × 日期) 一次完整研判，指标取自真实决策卡。
      const report = await runAblationExperiment({
        config: {
          preset: body.preset,
          arms: body.arms,
          weak_evidence: body.weak_evidence,
          enable_mi_memory: body.enable_mi_memory,
          lock_models: body.lock_models,
          dates: body.dates,
        },
        runArm: async (mode, date, weakEvidence) =>
          orchestrator.run({
            asOf: date.length > 10 ? date : `${date}T18:00:00+08:00`,
            flags: { ...flagsBase, mode, weak_evidence: weakEvidence },
          }),
      });
      experimentStore.set(report.experiment_id, report);
      return c.json(report);
    } catch (err) {
      return c.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, 500);
    }
  });

  app.get('/api/experiments', (c) => {
    return c.json([...experimentStore.values()].reverse());
  });

  app.get('/api/experiments/:id/export', (c) => {
    const rep = experimentStore.get(c.req.param('id'));
    if (!rep) return c.text('未找到实验记录', 404);
    const fmt = (c.req.query('format') || 'md') as 'md' | 'csv' | 'latex';
    return c.text(exportExperimentReport(rep, fmt), 200, {
      'Content-Type': 'text/plain; charset=utf-8',
    });
  });

  /**
   * 评测硬门槛：对已落盘的决策卡执行四项一票否决判定。
   * 默认扫描最近 50 张 trace；可用 ?run= 指定单张。
   */
  app.get('/api/evaluation/gates', async (c) => {
    const tracesDir = path.join(dataHome, 'traces');
    const cards: DecisionCard[] = [];
    const single = c.req.query('run');
    try {
      if (single) {
        const p = path.join(tracesDir, `${single}.json`);
        if (fs.existsSync(p)) cards.push(JSON.parse(fs.readFileSync(p, 'utf8')) as DecisionCard);
      } else if (fs.existsSync(tracesDir)) {
        const files = fs
          .readdirSync(tracesDir)
          .filter((f) => f.startsWith('run_') && f.endsWith('.json'))
          .sort()
          .reverse()
          .slice(0, 50);
        for (const f of files) {
          try {
            cards.push(JSON.parse(fs.readFileSync(path.join(tracesDir, f), 'utf8')) as DecisionCard);
          } catch {
            /* 单张 trace 损坏不阻断整体评测。 */
          }
        }
      }
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : String(err) }, 500);
    }
    return c.json(evaluateCards(cards));
  });

  app.get('/api/settings', async (c) => {
    const key = (await secrets.get('DEEPSEEK_API_KEY')) ?? (await secrets.get('CBR_API_KEY'));
    const jevKey = await secrets.get('TYPESAFE_API_KEY');
    const cfg = router.getConfig();
    return c.json({
      provider: cfg.provider,
      baseUrl: cfg.baseUrl,
      model: cfg.model,
      lockModels: cfg.lockModels,
      maskedApiKey: maskSecret(key),
      maskedJevKey: maskSecret(jevKey),
    });
  });

  app.put('/api/settings', async (c) => {
    const body = (await c.req.json()) as {
      provider?: string;
      baseUrl?: string;
      model?: string;
      lockModels?: boolean;
      apiKey?: string;
      jevKey?: string;
    };
    router.updateConfig({
      provider: body.provider,
      baseUrl: body.baseUrl,
      model: body.model,
      lockModels: body.lockModels,
    });
    if (body.apiKey && body.apiKey.trim()) await secrets.set('DEEPSEEK_API_KEY', body.apiKey.trim());
    if (body.jevKey && body.jevKey.trim()) await secrets.set('TYPESAFE_API_KEY', body.jevKey.trim());
    return c.json({ ok: true });
  });

  app.get('/api/research/mediatone', (c) => {
    const agg = (c.req.query('agg') || 'mean') as 'mean' | 'weighted' | 'median';
    const docsPath = path.join(repoRoot, 'data/campaigns/jpy-carry-2024/docs.jsonl');
    const docs: Array<{ date: string; text: string }> = [];
    if (fs.existsSync(docsPath)) {
      for (const line of fs.readFileSync(docsPath, 'utf8').split('\n')) {
        if (!line.trim()) continue;
        const d = JSON.parse(line) as { publish_time?: string; title?: string; body?: string };
        docs.push({
          date: String(d.publish_time ?? '').slice(0, 10),
          text: `${d.title ?? ''} ${d.body ?? ''}`,
        });
      }
    }
    return c.json(computeMediaToneSeries(docs, agg));
  });

  app.post('/api/research/moe/preview', async (c) => {
    const body = (await c.req.json()) as {
      authorityScore?: number | null;
      sentimentScore?: number | null;
      activityScore?: number | null;
      divergenceScore?: number | null;
    };
    const moe = evaluateMoeExperts({
      authorityScore: body.authorityScore ?? 0.72,
      sentimentScore: body.sentimentScore ?? 0.64,
      activityScore: body.activityScore ?? 0.51,
      divergenceScore: body.divergenceScore ?? 0.68,
    });
    const semantic8d = semanticize8Dimensions({
      text_formality: body.authorityScore ?? 0.72,
      audio_sentiment: body.sentimentScore ?? null,
      image_sentiment: null,
      video_persuasiveness: null,
      text_image_sentiment: body.sentimentScore ?? 0.64,
      text_video_credibility: null,
      image_video_activity: body.activityScore ?? 0.51,
      multimodal_state_score: moe.weighted_score,
    });
    return c.json({ moe, semantic8d });
  });

  app.post('/api/research/reflection/run', async (c) => {
    const body = (await c.req.json()) as {
      caseId?: string;
      oldWeight?: number;
      predictedProb?: number;
      realizedHighStress?: boolean;
    };
    const update = computeHlrWeightUpdate({
      caseId: body.caseId ?? 'case_2020_covid',
      oldWeight: body.oldWeight ?? 1.0,
      predictedProb: body.predictedProb ?? 0.82,
      realizedHighStress: body.realizedHighStress ?? true,
    });
    return c.json(update);
  });

  app.post('/api/multimodal/import', async (c) => {
    const body = (await c.req.json()) as {
      rawJson: string;
      modality: 'audio' | 'image' | 'video';
      asOf?: string;
    };
    const pack = parseOfflineFeaturePack(body.rawJson, body.modality, body.asOf ?? new Date().toISOString());
    return c.json(pack);
  });

  app.get('/api/brief/:runId', (c) => {
    const p = path.join(dataHome, 'traces', `${c.req.param('runId')}.json`);
    if (!fs.existsSync(p)) return c.text('未找到研判记录', 404);
    const card = JSON.parse(fs.readFileSync(p, 'utf8')) as DecisionCard;
    const format = (c.req.query('format') || 'md').toLowerCase();
    const filename = `${card.run_id}.${format === 'jsonl' ? 'jsonl' : format === 'json' ? 'json' : 'md'}`;

    if (format === 'json') {
      return c.body(JSON.stringify(card, null, 2), 200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`,
      });
    }
    if (format === 'jsonl') {
      // 单行 JSON：与其它研报记录追加到同一文件时仍是合法 JSONL。
      return c.body(JSON.stringify(card), 200, {
        'Content-Type': 'application/x-ndjson; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`,
      });
    }
    return c.body(exportDecisionBriefMarkdown(card), 200, {
      'Content-Type': 'text/markdown; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`,
    });
  });

  // 数据卡：序列口径与时点可得性（PRD 3.1 驾驶台要求）
  app.get('/api/data-cards', async (c) => {
    const asOf = c.req.query('as_of') || new Date().toISOString();
    try {
      const raw = await kernel.request<{ columns?: string[]; rows?: unknown[][] }>('db.query', {
        view: 'data_cards',
        as_of: asOf,
        limit: 200,
      });
      return c.json({ as_of: asOf, cards: zipRows(raw?.columns, raw?.rows) });
    } catch (err) {
      return c.json({ as_of: asOf, cards: [], error: err instanceof Error ? err.message : String(err) });
    }
  });

  // ---- 教程演示库（demo）------------------------------------------------
  // 教程用独立 demo.duckdb，加载一次后即可完整体验（工具链需要 120/252 日滚动窗口，
  // 因此必须是完整历史切片而非 33 天档案窗口）。结束即删除，切回真实工作区。
  const demoDir = path.join(dataHome, 'demo');
  const demoDb = path.join(demoDir, 'demo.duckdb');
  const realDb = workspaceDb;
  let demoActive = false;

  app.get('/api/tutorial/status', (c) => {
    return c.json({
      active: demoActive,
      demo_loaded: fs.existsSync(demoDb),
      workspace: kernel.workspacePath,
    });
  });

  app.post('/api/tutorial/start', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { seed_path?: string };
    const seedPath = body.seed_path ?? path.join(dataHome, 'seed_primary_obs.jsonl');
    try {
      if (!fs.existsSync(demoDb)) {
        fs.mkdirSync(demoDir, { recursive: true });
        // 首选：随安装包分发的预构建 demo 库（拷贝即用，秒级）。
        // 用户已选定 bundle_duckdb 方案——现场灌 4.5 万行需要 4 分钟以上。
        const bundled = path.join(repoRoot, 'data/demo/demo.duckdb');
        if (fs.existsSync(bundled)) {
          fs.copyFileSync(bundled, demoDb);
          const bundledMem = `${bundled}.memory`;
          if (fs.existsSync(bundledMem)) {
            fs.cpSync(bundledMem, `${demoDb}.memory`, { recursive: true });
          }
          await kernel.switchWorkspace(demoDb);
          demoActive = true;
          const info = await kernel.request<{ series_count?: number; obs_count?: number }>(
            'workspace.info',
            {},
          );
          return c.json({ ok: true, active: true, bundled: true, ...info });
        }
        if (!fs.existsSync(seedPath)) {
          return c.json({ ok: false, error: `教程种子不存在：${seedPath}` }, 400);
        }
        // 回退：没有预构建库时现场灌（首次约 4 分钟）。
        // 绝不能走 pipeline.ingestFile：那会写进当前（真实）工作区，污染用户数据。
        const builder = new SidecarSupervisor({
          name: 'kernel',
          binaryPath: kernelBin,
          args: ['--workspace', demoDb, '--data-home', demoDir, '--resource-home', repoRoot],
          workspace: demoDb,
          dataHome: demoDir,
          resourceHome: repoRoot,
        });
        try {
          await builder.ensureStarted();
          await builder.request(
            'pit.ingest',
            { source: 'tutorial-seed', path: seedPath, idempotency_key: 'tutorial_seed_v1' },
            600000,
          );
          await builder.request(
            'kb.index',
            { corpus_dir: path.join(repoRoot, 'data/knowledge/corpus'), force: true },
            180000,
          );
        } finally {
          await builder.shutdown(120000);
        }
      }
      await kernel.switchWorkspace(demoDb);
      demoActive = true;
      const info = await kernel.request<{ series_count?: number; obs_count?: number }>('workspace.info', {});
      return c.json({ ok: true, active: true, ...info });
    } catch (err) {
      return c.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, 500);
    }
  });

  app.post('/api/tutorial/finish', async (c) => {
    try {
      await kernel.switchWorkspace(realDb);
      demoActive = false;
      // 用完即删：教程数据不留在磁盘上，重看教程会重新装载。
      fs.rmSync(demoDb, { force: true });
      fs.rmSync(`${demoDb}.wal`, { force: true });
      fs.rmSync(`${demoDb}.memory`, { recursive: true, force: true });
      fs.rmSync(`${demoDb}.tmp`, { recursive: true, force: true });
      return c.json({ ok: true, active: false, demo_removed: !fs.existsSync(demoDb) });
    } catch (err) {
      return c.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, 500);
    }
  });

  // ---- 监控 ---------------------------------------------------------------
  app.get('/api/monitor', (c) => {
    const snap = monitor.snapshot();
    return c.json({
      ...snap,
      config: monitor.getConfig(),
      ledger: {
        entries: monitor.getLedger().slice(-50).reverse(),
        stats: computeLedgerStats(monitor.getLedger()),
      },
      events: monitorEvents.slice(-20).reverse(),
      dataHome,
    });
  });

  app.put('/api/monitor/config', async (c) => {
    const body = (await c.req.json()) as Partial<ReturnType<typeof monitor.getConfig>>;
    return c.json({ ok: true, config: monitor.updateConfig(body) });
  });

  // 手动触发一次完整研判（走完整护栏检查，便于验证闸门行为）
  app.post('/api/monitor/sweep', async (c) => {
    try {
      const res = await monitor.runSweepIfDue();
      return c.json({ ok: true, ...res });
    } catch (err) {
      return c.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, 500);
    }
  });

  // 手动触发一次盘中闸门评估（只跑轻量信号，不必然升级）
  app.post('/api/monitor/intraday', async (c) => {
    try {
      const res = await monitor.runIntraday();
      return c.json({ ok: true, ...res });
    } catch (err) {
      return c.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, 500);
    }
  });

  app.get('/api/monitor/ledger', (c) => {
    const entries = monitor.getLedger();
    return c.json({ entries: entries.slice(-100).reverse(), stats: computeLedgerStats(entries) });
  });

  // ---- 全局用量 -----------------------------------------------------------
  // 研判轨迹 + AI 会话的 token 汇总；按本地日切分，供侧栏「个人空间」展示。
  app.get('/api/usage', (c) => {
    const now = new Date();
    const isToday = (iso: string | undefined) => {
      if (!iso) return false;
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return false;
      return (
        d.getFullYear() === now.getFullYear() &&
        d.getMonth() === now.getMonth() &&
        d.getDate() === now.getDate()
      );
    };

    const traceDir = path.join(dataHome, 'traces');
    let runTokens = 0;
    let runs = 0;
    let runTokensToday = 0;
    let runsToday = 0;
    let lastRunAt: string | null = null;
    if (fs.existsSync(traceDir)) {
      for (const file of fs.readdirSync(traceDir)) {
        if (!file.endsWith('.json')) continue;
        try {
          const card = JSON.parse(fs.readFileSync(path.join(traceDir, file), 'utf8')) as DecisionCard;
          const tokens = Number(card.total_tokens) || 0;
          runTokens += tokens;
          runs += 1;
          if (!lastRunAt || card.created_at > lastRunAt) lastRunAt = card.created_at;
          if (isToday(card.created_at)) {
            runTokensToday += tokens;
            runsToday += 1;
          }
        } catch {
          /* 损坏的轨迹不参与统计 */
        }
      }
    }

    const sessions = agentStore.list();
    let chatTokens = 0;
    let chatTokensToday = 0;
    for (const session of sessions) {
      for (const message of agentStore.messages(session.id)) {
        const tokens = Number(message.usage?.total_tokens) || 0;
        chatTokens += tokens;
        if (isToday(message.created_at)) chatTokensToday += tokens;
      }
    }

    return c.json({
      today: {
        tokens: runTokensToday + chatTokensToday,
        runTokens: runTokensToday,
        chatTokens: chatTokensToday,
        runs: runsToday,
      },
      total: { tokens: runTokens + chatTokens, runs, sessions: sessions.length },
      lastRunAt,
    });
  });

  // ---- 历史回测（确定性，零 token）----------------------------------------
  // 对 5 份历史危机档案：在危机当日算一次 CFSI 等级，再分别看 T+5/10/20 日
  // （按日历日近似交易日）的实际等级，判断"是否在期限内进入高压力"。
  // 全部走 cfsi.compute（确定性），不调用 LLM，因此可随时重跑。
  app.get('/api/backtest', async (c) => {
    const manifestPath = path.join(repoRoot, 'data/campaigns/manifest.json');
    if (!fs.existsSync(manifestPath)) return c.json({ cases: [], error: '未找到历史档案清单' });
    const campaigns = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as CampaignMeta[];

    const shift = (iso: string, days: number): string => {
      const d = new Date(iso);
      d.setDate(d.getDate() + days);
      return d.toISOString();
    };
    const rank: Record<string, number> = { low: 0, medium: 1, high: 2, critical: 3 };

    const cases = [];
    for (const camp of campaigns) {
      const asOf = camp.as_of;
      let baseline: { level: string; cfsi: number } | null = null;
      try {
        const res = await kernel.request<{ level?: string; cfsi?: number }>(
          'cfsi.compute',
          { as_of: asOf },
          30000,
        );
        if (res?.level) baseline = { level: res.level, cfsi: Number(res.cfsi ?? 0) };
      } catch {
        baseline = null;
      }
      if (!baseline) {
        cases.push({ campaign_id: camp.id, title: camp.title, as_of: asOf, available: false });
        continue;
      }

      const horizons: Array<{
        h: number;
        dayOffset: number;
        level: string | null;
        reachedHigh: boolean | null;
      }> = [];
      for (const [h, offset] of [
        [5, 7],
        [10, 14],
        [20, 28],
      ] as const) {
        try {
          const res = await kernel.request<{ level?: string }>(
            'cfsi.compute',
            { as_of: shift(asOf, offset) },
            30000,
          );
          const level = res?.level ?? null;
          horizons.push({ h, dayOffset: offset, level, reachedHigh: level ? rank[level] >= 2 : null });
        } catch {
          horizons.push({ h, dayOffset: offset, level: null, reachedHigh: null });
        }
      }

      cases.push({
        campaign_id: camp.id,
        title: camp.title,
        as_of: asOf,
        available: true,
        baseline,
        horizons,
        /** 当日判定为 high+ 且 20 日内确实进入高压 → 有效预警 */
        hit: rank[baseline.level] >= 2 && horizons.some((x) => x.reachedHigh === true),
      });
    }

    const scored = cases.filter((x) => 'baseline' in x && x.available) as Array<{
      baseline: { level: string };
      hit: boolean;
      horizons: Array<{ reachedHigh: boolean | null }>;
    }>;
    const predictedHigh = scored.filter((x) => rank[x.baseline.level] >= 2).length;
    const hits = scored.filter((x) => x.hit).length;
    return c.json({
      cases,
      summary: {
        total: cases.length,
        available: scored.length,
        predicted_high: predictedHigh,
        hits,
        hit_rate: predictedHigh > 0 ? Number((hits / predictedHigh).toFixed(3)) : null,
        note:
          '回测仅评估确定性压力指数的定级能力，不包含 LLM 判断；期限按日历日近似交易日，' +
          '样本量等于档案数（5），不足以做显著性检验。',
      },
    });
  });

  // ---- 研究：策略验证聚合-----------------------------------
  // 三层指标分开报告：预警表现（kernel eval.*，缺失即 null）、结果可信性、决策价值。
  // 所有比例都带样本量；区间跨零时显式写「未观察到显著差异」。
  app.get('/api/research/validation', async (c) => {
    const asOf = c.req.query('as_of') || new Date().toISOString();
    const traceDir = path.join(dataHome, 'traces');
    const cards: DecisionCard[] = [];
    if (fs.existsSync(traceDir)) {
      const files = fs
        .readdirSync(traceDir)
        .filter((f) => f.startsWith('run_') && f.endsWith('.json'))
        .sort()
        .reverse()
        .slice(0, 200);
      for (const f of files) {
        try {
          cards.push(JSON.parse(fs.readFileSync(path.join(traceDir, f), 'utf8')) as DecisionCard);
        } catch {
          /* 单张 trace 损坏不阻断聚合。 */
        }
      }
    }

    const manifestPath = path.join(repoRoot, 'data/campaigns/manifest.json');
    const campaigns: CampaignMeta[] = fs.existsSync(manifestPath)
      ? (JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as CampaignMeta[])
      : [];
    const campaignDays = campaigns.map((x) => (x.date || x.as_of).slice(0, 10)).sort();

    const cfg = router.getConfig();
    const configuration = {
      sample_start: campaigns.length ? campaigns.map((x) => x.window_start).sort()[0] : null,
      sample_end: campaignDays.length ? campaignDays[campaignDays.length - 1] : null,
      eval_dates: campaignDays,
      eval_date_count: campaignDays.length,
      horizons: [5, 10, 20],
      label_rule: 'CFSI ≥ τ（训练期 q90），未来 N 个交易日内曾达到即记为正样本',
      threshold_rule: 'τ 由 cfsi.compute 训练期经验分位冻结，按评估日 walk-forward 重估分位桶',
      model_version: 'cfsi-deterministic-v1',
      llm_version: `${cfg.provider}/${cfg.model}`,
      cost_weights: {
        action_loss: 'loss.weighted_action_loss',
        conflict_penalty: 'μ · loss.unresolved_conflict_penalty',
        coordination_cost: 'loss.coordination_cost',
      },
    };

    // 第一层：预警表现（kernel Rust eval.prediction，确定性、walk-forward）。
    let warning: Record<string, unknown> = {
      status: 'not_connected',
      reason: '内核 eval.* 不可用（需重建 kernel sidecar）',
      metrics: [],
      limitations: [],
    };
    try {
      const ev = await kernel.request<EvalPredictionResult>(
        'eval.prediction',
        { as_of: asOf, horizons: [5, 10, 20], max_eval_days: 120 },
        120000,
      );
      const metrics: Array<Record<string, unknown>> = [];
      const labels: Record<string, string> = {
        pr_auc: 'PR-AUC',
        top10_recall: '前 10% 召回',
        brier: 'Brier',
        ece: 'ECE',
        lead_time_days: '事件级提前期（日）',
      };
      for (const [h, block] of Object.entries(ev.horizons ?? {})) {
        for (const [key, label] of Object.entries(labels)) {
          const value = (block as Record<string, unknown>)[key];
          metrics.push({
            key: `${h}.${key}`,
            label: `${h} 日 · ${label}`,
            horizon: Number(h),
            value: typeof value === 'number' ? value : null,
            ci_low: null,
            ci_high: null,
            p_value: null,
            n: block.n,
            positives: block.positives,
            unit: key === 'lead_time_days' ? 'days' : 'score',
            significant: null,
            note: block.note ?? null,
          });
        }
      }
      warning = {
        status: 'ok',
        reason: null,
        method: ev.method,
        model_version: ev.model_version,
        label_rule: ev.label_rule,
        label_threshold: ev.label_threshold,
        eval_dates_used: ev.n_used,
        n_skipped: ev.n_skipped,
        metrics,
        limitations: ev.limitations ?? [],
      };
    } catch (err) {
      warning = {
        status: 'not_connected',
        reason: `kernel eval.prediction 调用失败：${err instanceof Error ? err.message : String(err)}`,
        metrics: [],
        limitations: [],
      };
    }

    // 第二层：结果可信性（逐 run 聚合已有的核验字段）。
    const gateReport = evaluateCards(cards);
    const gate = (id: string) => gateReport.gates.find((g) => g.id === id)?.violations ?? 0;
    const nCards = cards.length;
    const totalClaims = cards.reduce(
      (s, card) => s + card.role_cards.reduce((a, rc) => a + rc.claims.length, 0),
      0,
    );
    const rejectedDrafts = cards.reduce(
      (s, card) => s + card.role_cards.reduce((a, rc) => a + rc.draft_claims_rejected, 0),
      0,
    );
    const draftTotal = totalClaims + rejectedDrafts;
    const passedCards = cards.filter((x) => x.verification?.passed).length;
    const pitLeak = cards.reduce((s, x) => s + (x.verification?.pit_leakage_count ?? 0), 0);
    const permissionViol = cards.reduce((s, x) => s + (x.verification?.permission_violations ?? 0), 0);
    const literalViol = gate('llm_literal_numbers');
    const bindingViol = gate('claim_evidence_binding');

    const rateMetric = (
      key: string,
      label: string,
      k: number,
      n: number,
      note?: string,
    ): Record<string, unknown> => {
      const ci = wilsonInterval(k, n);
      return {
        key,
        label,
        value: n > 0 ? k / n : null,
        ci_low: ci?.[0] ?? null,
        ci_high: ci?.[1] ?? null,
        p_value: null,
        n,
        unit: 'ratio',
        significant: null,
        note: n === 0 ? '暂无决策卡样本' : (note ?? null),
      };
    };

    const credibility = {
      note: `基于最近 ${nCards} 张已落盘决策卡聚合；区间为 Wilson 95%。`,
      metrics: [
        {
          key: 'numeric_unbound',
          label: 'LLM 自产数值（未绑工具证据）',
          value: literalViol,
          ci_low: null,
          ci_high: null,
          p_value: null,
          n: totalClaims,
          unit: 'count',
          significant: null,
          note: '硬门槛要求 = 0',
        },
        {
          key: 'evidence_binding',
          label: 'claim 证据绑定率',
          value: totalClaims > 0 ? 1 - bindingViol / totalClaims : null,
          ci_low:
            totalClaims > 0 ? (wilsonInterval(totalClaims - bindingViol, totalClaims)?.[0] ?? null) : null,
          ci_high:
            totalClaims > 0 ? (wilsonInterval(totalClaims - bindingViol, totalClaims)?.[1] ?? null) : null,
          p_value: null,
          n: totalClaims,
          unit: 'ratio',
          significant: null,
          note: '硬门槛要求 = 100%',
        },
        rateMetric('draft_rejection', '草稿拒绝率', rejectedDrafts, draftTotal),
        {
          key: 'pit_leakage',
          label: 'PIT 未来泄漏数',
          value: pitLeak,
          ci_low: null,
          ci_high: null,
          p_value: null,
          n: nCards,
          unit: 'count',
          significant: null,
          note: '硬门槛要求 = 0',
        },
        {
          key: 'permission_violations',
          label: '越权访问数',
          value: permissionViol,
          ci_low: null,
          ci_high: null,
          p_value: null,
          n: nCards,
          unit: 'count',
          significant: null,
          note: '硬门槛要求 = 0',
        },
        rateMetric('structured_failure', '结构化失败率', nCards - passedCards, nCards),
      ],
    };

    // 第三层：决策价值（分主体损失、冲突、协同成本、复核触发率）。
    const meanLoss = (pick: (card: DecisionCard) => number | undefined) =>
      cards.map((x) => pick(x)).filter((v): v is number => typeof v === 'number');
    const wLoss = meanLoss((x) => x.loss?.weighted_action_loss);
    const cCost = meanLoss((x) => x.loss?.coordination_cost);
    const detectedConflicts = cards.reduce((s, x) => s + (x.conflicts?.length ?? 0), 0);
    const unresolved = cards.reduce((s, x) => s + (x.verification?.unresolved_conflicts ?? 0), 0);
    const hitlCards = cards.filter((x) => x.hitl_required).length;

    const meanMetric = (key: string, label: string, xs: number[], note?: string): Record<string, unknown> => {
      const ci = meanInterval(xs);
      return {
        key,
        label,
        value: xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null,
        ci_low: ci?.[0] ?? null,
        ci_high: ci?.[1] ?? null,
        p_value: null,
        n: xs.length,
        unit: 'score',
        significant: null,
        note: xs.length < 2 ? '样本量 < 2，无法估计区间' : (note ?? null),
      };
    };

    const decisionValue = {
      note: `基于最近 ${nCards} 张决策卡；均值区间为 95% 正态近似。`,
      metrics: [
        rateMetric('task_completion', '任务完成率（核验通过）', passedCards, nCards),
        meanMetric('weighted_action_loss', '加权行动损失 L_action', wLoss),
        meanMetric('coordination_cost', '协同成本 μ·C', cCost),
        rateMetric(
          'conflict_resolution',
          '冲突解决率',
          Math.max(0, detectedConflicts - unresolved),
          detectedConflicts,
          '检出为 0 时不可计算',
        ),
        rateMetric('hitl_trigger', '人工复核触发率', hitlCards, nCards),
      ],
    };

    // 历史危机回放：与 /api/backtest 同口径，用 cfsi.compute 现场确定性计算。
    // 不能读 cfsi_history：该表是「算过哪些日」的缓存，缺口期会让旧行被误当成当日基线。
    const shiftDay = (iso: string, days: number): string => {
      const d = new Date(iso);
      d.setDate(d.getDate() + days);
      return d.toISOString().slice(0, 10);
    };
    const rank: Record<string, number> = { low: 0, medium: 1, high: 2, critical: 3 };
    const cacheKey = campaignDays.join('|');
    const cachedCrisis =
      crisisCache && crisisCache.key === cacheKey && Date.now() - crisisCache.at < 10 * 60_000
        ? crisisCache.data
        : null;
    let crises: CrisisCaseResult[];
    if (cachedCrisis) {
      crises = cachedCrisis;
    } else {
      crises = await Promise.all(
        campaigns.map(async (camp): Promise<CrisisCaseResult> => {
          const dayStr = (camp.date || camp.as_of).slice(0, 10);
          let baseline: { level: string; cfsi: number } | null = null;
          try {
            const res = await kernel.request<{ level?: string; cfsi?: number }>(
              'cfsi.compute',
              { as_of: camp.as_of },
              30000,
            );
            if (res?.level) baseline = { level: res.level, cfsi: Number(res.cfsi ?? 0) };
          } catch {
            baseline = null;
          }
          if (!baseline) {
            return {
              campaign_id: camp.id,
              title: camp.title,
              as_of: dayStr,
              baseline: null,
              first_warning_day: null,
              lead_time_days: null,
              hit: null,
              max_probability: null,
              horizons: [],
              unavailable_reason: '该时点 CFSI 不可计算（数据不足），不展示替代值',
            };
          }
          const horizons: CrisisCaseResult['horizons'] = [];
          for (const [h, offset] of [
            [5, 7],
            [10, 14],
            [20, 28],
          ] as const) {
            try {
              const res = await kernel.request<{ level?: string }>(
                'cfsi.compute',
                { as_of: shiftDay(camp.as_of, offset) },
                30000,
              );
              const level = res?.level ?? null;
              horizons.push({
                h,
                dayOffset: offset,
                level,
                reachedHigh: level ? rank[level] >= 2 : null,
              });
            } catch {
              horizons.push({ h, dayOffset: offset, level: null, reachedHigh: null });
            }
          }
          const firstHigh = horizons.find((x) => x.reachedHigh === true);
          return {
            campaign_id: camp.id,
            title: camp.title,
            as_of: dayStr,
            baseline,
            first_warning_day: firstHigh ? shiftDay(camp.as_of, firstHigh.dayOffset) : null,
            lead_time_days: firstHigh ? firstHigh.dayOffset : null,
            hit: rank[baseline.level] >= 2 && horizons.some((x) => x.reachedHigh === true),
            max_probability: null,
            horizons,
          };
        }),
      );
      crisisCache = { key: cacheKey, at: Date.now(), data: crises };
    }
    const scored = crises.filter((x) => x.baseline);
    const predictedHigh = scored.filter((x) => rank[x.baseline?.level ?? ''] >= 2).length;
    const hits = scored.filter((x) => x.hit).length;
    const hitCi = wilsonInterval(hits, predictedHigh);
    const crisisSummary = {
      total: crises.length,
      available: scored.length,
      predicted_high: predictedHigh,
      hits,
      hit_rate: predictedHigh > 0 ? hits / predictedHigh : null,
      hit_rate_ci: hitCi,
      note:
        '5 个样本，不足以做显著性检验；命中率只描述这批历史情景，不外推为准确率。' +
        '最大概率需接通逐日 signal.compute，当前显示「未接入」。',
    };

    // 基线对比：取最近一次论文实验（若已运行）。
    const reports = [...experimentStore.values()];
    const latestReport = reports.length ? reports[reports.length - 1] : null;
    const baselines = latestReport
      ? latestReport.results.map((r) => ({
          group: latestReport.preset,
          arm: r.arm,
          metric: 'L_action',
          value: r.l_action,
          ci_low: r.ci_95?.[0] ?? null,
          ci_high: r.ci_95?.[1] ?? null,
          p_value: r.p_value,
          n: r.samples,
          note: r.runs_failed > 0 ? `${r.runs_failed} 轮失败` : null,
        }))
      : [];

    const snapshot = {
      snapshot_id: `snap_${asOf.slice(0, 10).replace(/-/g, '')}`,
      as_of: asOf,
      derived_from: 'cfsi_history+decision_cards',
    };

    const snapshotHash = createHash('sha256')
      .update(
        JSON.stringify({
          cards: cards.map((x) => x.run_id).sort(),
          configuration,
          warning_status: warning.status,
        }),
      )
      .digest('hex')
      .slice(0, 16);

    const limitations = [
      '预警表现层为 cfsi-deterministic-v1 的确定性分位信号，不是训练出的多模态模型概率。',
      `可信性与决策价值基于最近 ${nCards} 张决策卡${nCards < 30 ? '（样本量偏小，区间较宽）' : ''}，不是论文全量评测。`,
      '纯数值 vs 多模态、单体 vs 独立 vs 协同的差值区间需在论文实验中运行对应实验臂后给出。',
      '预训练数据泄漏不可完全排除；所有数值仅在同一冻结配置下可复现。',
      '预警表现的评估日集合为截至 as_of 的最近 120 个交易日（确定性自动选择），返回体已列出实际使用日期。',
      ...(Array.isArray(warning.limitations) ? (warning.limitations as string[]) : []),
    ];

    return c.json({
      generated_at: new Date().toISOString(),
      snapshot,
      snapshot_hash: snapshotHash,
      configuration,
      warning_performance: warning,
      credibility,
      decision_value: decisionValue,
      crises,
      crisis_summary: crisisSummary,
      baselines,
      limitations,
    });
  });

  // 危机窗口逐日曲线：供研究页展开回放（确定性 cfsi_history，不调 LLM）。
  app.get('/api/research/crisis/:id/series', async (c) => {
    const manifestPath = path.join(repoRoot, 'data/campaigns/manifest.json');
    if (!fs.existsSync(manifestPath)) return c.json({ error: '未找到历史档案清单' }, 404);
    const campaigns = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as CampaignMeta[];
    const camp = campaigns.find((x) => x.id === c.req.param('id'));
    if (!camp) return c.json({ error: '未找到该历史情景' }, 404);
    const start = camp.window_start;
    const end = (() => {
      const d = new Date(camp.as_of);
      d.setDate(d.getDate() + 28);
      return d.toISOString().slice(0, 10);
    })();
    try {
      const raw = (await kernel.request('db.query', {
        view: 'cfsi_history',
        as_of: `${end}T23:59:59+08:00`,
        filters: { start, end },
        limit: 400,
      })) as { columns?: string[]; rows?: unknown[][] };
      return c.json({
        campaign_id: camp.id,
        title: camp.title,
        as_of: camp.as_of,
        window_start: start,
        window_end: end,
        rows: zipRows(raw?.columns, raw?.rows),
      });
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : String(err) }, 500);
    }
  });

  // ---- 上传映射向导 -------------------------------------------------------
  // 两段式：先 preview（只清洗，不落库），让用户确认/纠正列名映射，再 commit。
  // 自动映射对同义词、缩写、双语表头的命中率有限；没有纠正机制时
  // 用户只能改源文件重传。
  const uploadCache = new Map<string, string>();

  app.post('/api/upload/preview', async (c) => {
    const formData = await c.req.formData();
    const file = formData.get('file');
    if (!file || !(file instanceof File)) return c.json({ error: '未检测到上传文件' }, 400);
    if (file.size > MAX_UPLOAD_BYTES) return c.json({ error: '文件超过 50MB 上限' }, 413);
    const buf = Buffer.from(await file.arrayBuffer());
    const inboxDir = path.join(dataHome, 'inbox');
    fs.mkdirSync(inboxDir, { recursive: true });
    const savedPath = path.join(inboxDir, `${Date.now()}_${safeUploadName(file.name)}`);
    fs.writeFileSync(savedPath, buf);
    try {
      const res = await collector.request<{
        accepted?: Array<{
          file: string;
          series_id: string;
          rows: number;
          release_time_rule: string;
          intermediate_path?: string;
          mapping_basis?: string;
        }>;
        rejected?: Array<{ file?: string; reason: string }>;
      }>('inbox.ingest', { path: savedPath, as_of: c.req.query('as_of') || undefined }, 120000);
      uploadCache.set(savedPath, file.name);
      return c.json({
        ok: true,
        upload_id: savedPath,
        file_name: file.name,
        accepted: res?.accepted ?? [],
        rejected: res?.rejected ?? [],
      });
    } catch (err) {
      return c.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, 500);
    }
  });

  app.post('/api/upload/commit', async (c) => {
    const body = (await c.req.json()) as {
      upload_id?: string;
      overrides?: Record<string, string>;
      as_of?: string;
    };
    if (!body.upload_id || !uploadCache.has(body.upload_id)) {
      return c.json({ ok: false, error: '上传会话已失效，请重新选择文件' }, 400);
    }
    try {
      // 带纠正映射重新清洗，再逐个中间文件落库。
      const res = await collector.request<{
        batch_id?: string;
        accepted?: Array<{ series_id: string; rows: number; intermediate_path?: string }>;
        rejected?: Array<{ reason: string }>;
      }>(
        'inbox.ingest',
        { path: body.upload_id, as_of: body.as_of, overrides: body.overrides ?? {} },
        180000,
      );

      const persisted: Array<{ series_id: string; db_rows: number }> = [];
      const failures: Array<{ series_id: string; reason: string }> = [];
      for (const item of res?.accepted ?? []) {
        if (!item.intermediate_path) {
          failures.push({ series_id: item.series_id, reason: '未返回中间文件路径' });
          continue;
        }
        try {
          const out = await pipeline.ingestFile({
            source: `upload:${uploadCache.get(body.upload_id)}`,
            filePath: item.intermediate_path,
            idempotencyKey: `commit_${res?.batch_id ?? Date.now()}_${item.series_id}`,
            timeoutMs: 180000,
          });
          persisted.push({ series_id: item.series_id, db_rows: out.rows });
        } catch (err) {
          failures.push({
            series_id: item.series_id,
            reason: err instanceof Error ? err.message : String(err),
          });
        }
      }
      uploadCache.delete(body.upload_id);
      return c.json({
        ok: persisted.length > 0,
        persisted,
        failures,
        rejected: res?.rejected ?? [],
        rows: persisted.reduce((s, p) => s + p.db_rows, 0),
      });
    } catch (err) {
      return c.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, 500);
    }
  });

  /** 已知序列清单，供映射向导的下拉框使用。 */
  app.get('/api/series/catalog', async (c) => {
    try {
      const res = await kernel.request<{ columns?: string[]; rows?: unknown[][] }>('db.query', {
        view: 'series_catalog',
        as_of: '9999-12-31',
        limit: 500,
      });
      return c.json({ series: zipRows(res?.columns, res?.rows) });
    } catch (err) {
      return c.json({ series: [], error: err instanceof Error ? err.message : String(err) });
    }
  });

  // ---- 告警配置 -----------------------------------------------------------
  app.get('/api/notify/config', (c) => c.json(notifyConfig));

  app.put('/api/notify/config', async (c) => {
    const body = (await c.req.json()) as Partial<NotifyConfig>;
    notifyConfig = { ...notifyConfig, ...body };
    writeJsonState(notifyConfigFile, notifyConfig);
    return c.json({ ok: true, config: notifyConfig });
  });

  // 发送一条测试告警，验证 webhook 配置（明确标注为测试，避免误判为真实风险）
  app.post('/api/notify/test', async (c) => {
    const res = await dispatchAlert({
      message: {
        title: '【测试】CBR-MAW 通知连通性验证',
        body: '这是一条测试消息，不代表任何真实风险判断。',
        runId: 'test',
        level: 'high',
      },
      config: notifyConfig,
      nativeSender: desktopNotifier ? (msg) => desktopNotifier(msg) : undefined,
    });
    return c.json({ ok: res.errors.length === 0, ...res });
  });

  // ---- 标注与审计链 -------------------------------------------------------
  app.get('/api/investigations/:id/annotations', async (c) => {
    const runId = c.req.param('id');
    try {
      return c.json({
        annotations: await annotations.list(runId),
        reviews: await annotations.listReviews(runId),
      });
    } catch (err) {
      return c.json({
        annotations: [],
        reviews: [],
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });

  app.post('/api/investigations/:id/annotations', async (c) => {
    const runId = c.req.param('id');
    const body = (await c.req.json()) as {
      target?: 'card' | 'role' | 'evidence';
      target_id?: string;
      text?: string;
      author?: string;
    };
    if (!body.text?.trim()) return c.json({ error: '标注内容不能为空' }, 400);
    try {
      const ann = await annotations.add({
        runId,
        target: body.target ?? 'card',
        targetId: body.target_id ?? runId,
        text: body.text,
        author: body.author,
      });
      return c.json({ ok: true, annotation: ann });
    } catch (err) {
      return c.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, 500);
    }
  });

  app.post('/api/investigations/:id/review', async (c) => {
    const runId = c.req.param('id');
    const body = (await c.req.json()) as {
      decision?: 'approved' | 'rejected' | 'overridden';
      comment?: string;
      reviewer?: string;
    };
    if (!body.decision) return c.json({ error: '缺少 decision' }, 400);
    try {
      // 审计链：记录人工复核结论，但不改写系统结论（决策卡保持不变）。
      const review = await annotations.addReview({
        runId,
        decision: body.decision,
        comment: body.comment,
        reviewer: body.reviewer,
      });
      // 同步 hitl_status 供界面展示（不改风险等级与行动）。
      const p = path.join(dataHome, 'traces', `${runId}.json`);
      if (fs.existsSync(p)) {
        const card = JSON.parse(fs.readFileSync(p, 'utf8')) as DecisionCard;
        card.hitl_status = body.decision;
        fs.writeFileSync(p, JSON.stringify(card, null, 2), 'utf8');
      }
      return c.json({ ok: true, review });
    } catch (err) {
      return c.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, 500);
    }
  });

  // ---- 自包含案卷 ---------------------------------------------------------
  app.get('/api/investigations/:id/case-file', async (c) => {
    const runId = c.req.param('id');
    const p = path.join(dataHome, 'traces', `${runId}.json`);
    if (!fs.existsSync(p)) return c.text('未找到研判记录', 404);
    try {
      const card = JSON.parse(fs.readFileSync(p, 'utf8')) as DecisionCard;
      const file = await buildCaseFile({
        kernel,
        card,
        annotations: await annotations.list(runId),
        reviews: await annotations.listReviews(runId),
        contractVersion: CONTRACT_VERSION,
      });
      return c.body(JSON.stringify(file, null, 2), 200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="${runId}.case.json"`,
      });
    } catch (err) {
      return c.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, 500);
    }
  });

  app.post('/api/case-file/verify', async (c) => {
    const body = (await c.req.json()) as { file?: unknown };
    const file = body.file as { integrity?: { digest?: string } } | undefined;
    if (!file?.integrity?.digest) return c.json({ ok: false, error: '案卷缺少 integrity 字段' }, 400);
    const { integrity, ...rest } = file as Record<string, unknown> & { integrity: { digest: string } };
    const { digestCaseFile } = await import('@cbr-maw/core');
    const digest = digestCaseFile(rest as Parameters<typeof digestCaseFile>[0]);
    return c.json({ ok: digest === integrity.digest, expected: integrity.digest, actual: digest });
  });

  // ---- Data Steward -------------------------------------------------------
  app.get('/api/steward', (c) => {
    let audit: Array<Record<string, unknown>> = [];
    try {
      audit = fs
        .readFileSync(stewardAuditFile, 'utf8')
        .split('\n')
        .filter(Boolean)
        .slice(-100)
        .map((line) => JSON.parse(line) as Record<string, unknown>);
    } catch {
      audit = [];
    }
    return c.json({
      config: stewardConfig,
      state: { running: stewardRunning, last_run_at: stewardLastRunAt, last_results: stewardLastResults },
      audit,
    });
  });

  app.put('/api/steward', async (c) => {
    const body = (await c.req.json()) as Partial<StewardConfig>;
    stewardConfig = {
      ...stewardConfig,
      ...(typeof body.enabled === 'boolean' ? { enabled: body.enabled } : {}),
      ...(typeof body.intervalMinutes === 'number'
        ? { intervalMinutes: Math.min(Math.max(body.intervalMinutes, 5), 24 * 60) }
        : {}),
      ...(typeof body.probeTimeoutS === 'number'
        ? { probeTimeoutS: Math.min(Math.max(body.probeTimeoutS, 3), 60) }
        : {}),
      ...(Array.isArray(body.allowlist) ? { allowlist: body.allowlist.map(String) } : {}),
      ...(typeof body.autoCollect === 'boolean' ? { autoCollect: body.autoCollect } : {}),
      ...(typeof body.maxCollectPerRun === 'number'
        ? { maxCollectPerRun: Math.min(Math.max(body.maxCollectPerRun, 1), 20) }
        : {}),
    };
    writeJsonState(stewardConfigFile, stewardConfig);
    stewardAudit({ ts: new Date().toISOString(), trigger: 'config', config: stewardConfig });
    return c.json({ ok: true, config: stewardConfig });
  });

  app.post('/api/steward/run', async (c) => {
    const res = await runStewardOnce('manual');
    return c.json({
      ok: true,
      ...res,
      state: { last_run_at: stewardLastRunAt, last_results: stewardLastResults },
    });
  });

  app.get('/api/diagnostics', (c) => {
    return c.json({
      kernel_ready: kernel.isReady,
      collector_ready: collector.isReady,
      kernel_logs: kernel.stderrLogs.slice(-30),
      collector_logs: collector.stderrLogs.slice(-30),
      data_home: dataHome,
    });
  });

  // 早间巡检定时器（每分钟检查，仅在到点且当日未跑时执行）
  monitor.start();

  // 启动后延迟体检一次，避免与内核/采集器冷启动抢资源。
  const stewardBoot = setTimeout(() => void runStewardOnce('startup'), 8000);
  stewardBoot.unref?.();

  const shutdown = async () => {
    clearInterval(stewardTimer);
    clearTimeout(stewardBoot);
    monitor.stop();
    await Promise.allSettled([kernel.shutdown(), collector.shutdown()]);
  };

  return { app, kernel, collector, shutdown };
}
