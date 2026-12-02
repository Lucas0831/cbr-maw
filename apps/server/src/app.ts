import fs from 'node:fs';
import path from 'node:path';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { streamSSE } from 'hono/streaming';
import {
  AblationFlagsSchema,
  CONTRACT_VERSION,
  type CampaignMeta,
  type DecisionCard,
  type InitStatus,
} from '@cbr-maw/contracts';
import {
  AnnotationStore,
  DataPipeline,
  DEFAULT_NOTIFY_CONFIG,
  dispatchAlert,
  FileSecretStore,
  MonitorService,
  buildCaseFile,
  computeLedgerStats,
  DIMENSION_SERIES,
  ensureDataLayout,
  readJsonState,
  writeJsonState,
  type NotifyConfig,
  InvestigationOrchestrator,
  JevJudgeClient,
  ScholarChatAgent,
  SidecarSupervisor,
  SlotRouter,
  computeHlrWeightUpdate,
  computeMediaToneSeries,
  evaluateMoeExperts,
  exportDecisionBriefMarkdown,
  exportExperimentReport,
  handleDroppedFile,
  maskSecret,
  parseOfflineFeaturePack,
  runAblationExperiment,
  semanticize8Dimensions,
  type ExperimentReport,
  type SecretStore,
} from '@cbr-maw/core';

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
    args: ['--workspace', workspaceDir, '--data-home', dataHome, '--resource-home', repoRoot, '--repo-root', repoRoot],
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
  const orchestrator = new InvestigationOrchestrator({
    kernel,
    router,
    jev,
    rolesConfig,
    promptsDir: path.join(repoRoot, 'configs/prompts'),
    dataHome,
  });
  const chatAgent = new ScholarChatAgent(router);
  const pipeline = new DataPipeline({ kernel, collector, dataHome, repoRoot });
  ensureDataLayout(dataHome);

  const monitorEvents: Array<{ title: string; body: string; runId: string; level: string; ts: string }> = [];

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
      if (result.skippedReason) monitorEvents.push({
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

  const app = new Hono();
  app.use('/api/*', cors());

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
    const body = (await c.req.json()) as { apiKey?: string; provider?: string; baseUrl?: string; model?: string };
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

  app.post('/api/investigations/run', async (c) => {
    const body = (await c.req.json()) as { asOf: string; campaignId?: string; flags?: unknown };
    const flags = AblationFlagsSchema.parse(body.flags ?? {});
    return streamSSE(c, async (stream) => {
      try {
        const card = await orchestrator.run({
          asOf: body.asOf,
          campaignId: body.campaignId,
          flags,
          onEvent: async (ev) => {
            await stream.writeSSE({ event: 'run_event', data: JSON.stringify(ev) });
          },
        });
        await stream.writeSSE({ event: 'decision_card', data: JSON.stringify(card) });
      } catch (err) {
        await stream.writeSSE({
          event: 'error',
          data: JSON.stringify({ message: err instanceof Error ? err.message : String(err) }),
        });
      }
    });
  });

  app.get('/api/investigations', (c) => {
    const dir = path.join(dataHome, 'traces');
    if (!fs.existsSync(dir)) return c.json([]);
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort().reverse().slice(0, 30);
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

  app.post('/api/investigations/:id/hitl', async (c) => {
    const p = path.join(dataHome, 'traces', `${c.req.param('id')}.json`);
    if (!fs.existsSync(p)) return c.json({ error: '未找到研判记录' }, 404);
    const body = (await c.req.json()) as { status: 'approved' | 'rejected' | 'overridden' };
    const card = JSON.parse(fs.readFileSync(p, 'utf8')) as DecisionCard;
    card.hitl_status = body.status;
    fs.writeFileSync(p, JSON.stringify(card, null, 2), 'utf8');
    return c.json(card);
  });

  app.post('/api/chat/stream', async (c) => {
    const body = (await c.req.json()) as {
      question: string;
      contextCard?: DecisionCard | null;
      history?: Array<{ role: 'user' | 'assistant'; content: string }>;
    };
    return streamSSE(c, async (stream) => {
      try {
        await chatAgent.streamReply({
          question: body.question,
          contextCard: body.contextCard,
          history: body.history,
          abortSignal: c.req.raw.signal,
          onTextDelta: async (delta) => {
            await stream.writeSSE({ event: 'text_delta', data: JSON.stringify({ delta }) });
          },
          onA2ui: async (msg) => {
            await stream.writeSSE({ event: 'a2ui', data: JSON.stringify(msg) });
          },
        });
        await stream.writeSSE({ event: 'done', data: '{}' });
      } catch (err) {
        await stream.writeSSE({
          event: 'error',
          data: JSON.stringify({ message: err instanceof Error ? err.message : String(err) }),
        });
      }
    });
  });

  app.post('/api/files/upload', async (c) => {
    const formData = await c.req.formData();
    const file = formData.get('file');
    if (!file || !(file instanceof File)) return c.json({ error: '未检测到上传文件' }, 400);
    const buf = Buffer.from(await file.arrayBuffer());
    const res = await handleDroppedFile({
      fileName: file.name,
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
    try {
      const cfsi = await kernel.request('cfsi.compute', { as_of: asOf });
      const rawHist = (await kernel.request('db.query', {
        view: 'cfsi_history',
        as_of: asOf,
        limit: 180,
      })) as { columns?: string[]; rows?: unknown[][] };
      const rows = zipRows(rawHist?.columns, rawHist?.rows);
      return c.json({ cfsi, history: { rows } });
    } catch (err) {
      return c.json({ cfsi: null, history: { rows: [] }, error: err instanceof Error ? err.message : String(err) });
    }
  });

  app.get('/api/library/sources', async (c) => {
    try {
      const list = await collector.request('sources.list', { include_disabled: false });
      const health = await collector.request('sources.health', {});
      return c.json({ list, health });
    } catch (err) {
      return c.json({ list: { sources: [] }, health: { entries: [] }, error: err instanceof Error ? err.message : String(err) });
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
      return c.json({ res: { hits: [] }, stats: {}, error: err instanceof Error ? err.message : String(err) });
    }
  });

  const experimentStore = new Map<string, ExperimentReport>();
  const a2uiIdempotency = new Set<string>();

  app.post('/api/a2ui/action', async (c) => {
    const body = (await c.req.json()) as { action_id: string; idempotency_key: string; payload?: Record<string, unknown> };
    if (a2uiIdempotency.has(body.idempotency_key)) {
      return c.json({ ok: true, deduplicated: true, action_id: body.action_id });
    }
    a2uiIdempotency.add(body.idempotency_key);
    return c.json({ ok: true, deduplicated: false, action_id: body.action_id, executed_at: new Date().toISOString() });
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
        docs.push({ date: String(d.publish_time ?? '').slice(0, 10), text: `${d.title ?? ''} ${d.body ?? ''}` });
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
    const body = (await c.req.json()) as { caseId?: string; oldWeight?: number; predictedProb?: number; realizedHighStress?: boolean };
    const update = computeHlrWeightUpdate({
      caseId: body.caseId ?? 'case_2020_covid',
      oldWeight: body.oldWeight ?? 1.0,
      predictedProb: body.predictedProb ?? 0.82,
      realizedHighStress: body.realizedHighStress ?? true,
    });
    return c.json(update);
  });

  app.post('/api/multimodal/import', async (c) => {
    const body = (await c.req.json()) as { rawJson: string; modality: 'audio' | 'image' | 'video'; asOf?: string };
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
          const info = await kernel.request<{ series_count?: number; obs_count?: number }>('workspace.info', {});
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
      ledger: { entries: monitor.getLedger().slice(-50).reverse(), stats: computeLedgerStats(monitor.getLedger()) },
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
        const res = await kernel.request<{ level?: string; cfsi?: number }>('cfsi.compute', { as_of: asOf }, 30000);
        if (res?.level) baseline = { level: res.level, cfsi: Number(res.cfsi ?? 0) };
      } catch {
        baseline = null;
      }
      if (!baseline) {
        cases.push({ campaign_id: camp.id, title: camp.title, as_of: asOf, available: false });
        continue;
      }

      const horizons: Array<{ h: number; dayOffset: number; level: string | null; reachedHigh: boolean | null }> = [];
      for (const [h, offset] of [[5, 7], [10, 14], [20, 28]] as const) {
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

  // ---- 上传映射向导 -------------------------------------------------------
  // 两段式：先 preview（只清洗，不落库），让用户确认/纠正列名映射，再 commit。
  // 自动映射对同义词、缩写、双语表头的命中率有限；没有纠正机制时
  // 用户只能改源文件重传。
  const uploadCache = new Map<string, string>();

  app.post('/api/upload/preview', async (c) => {
    const formData = await c.req.formData();
    const file = formData.get('file');
    if (!file || !(file instanceof File)) return c.json({ error: '未检测到上传文件' }, 400);
    const buf = Buffer.from(await file.arrayBuffer());
    const inboxDir = path.join(dataHome, 'inbox');
    fs.mkdirSync(inboxDir, { recursive: true });
    const savedPath = path.join(inboxDir, `${Date.now()}_${file.name}`);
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
          failures.push({ series_id: item.series_id, reason: err instanceof Error ? err.message : String(err) });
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
      return c.json({ annotations: [], reviews: [], error: err instanceof Error ? err.message : String(err) });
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

  const shutdown = async () => {
    monitor.stop();
    await Promise.allSettled([kernel.shutdown(), collector.shutdown()]);
  };

  return { app, kernel, collector, shutdown };
}
