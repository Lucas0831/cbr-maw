import fs from 'node:fs';
import path from 'node:path';
import type { SidecarSupervisor } from '../sidecar/supervisor.js';

/**
 * 内核声明的派生序列（`services/kernel/src/pit.rs::DERIVED_SERIES`）。
 * `pit.ingest` 会以 `E_INVALID_PARAMS` 拒绝直接写入这些序列，必须由内核从输入序列重算。
 * 采集包与用户上传文件常混入派生列，落库前必须剔除。
 */
export const DERIVED_SERIES: readonly string[] = [
  'market.cn_bond.term_spread',
  'market.global.cn_us_spread',
  'market.fx.cnh_cny_gap',
  'market.cn_bond.cgb_index',
];

const DERIVED_SET = new Set(DERIVED_SERIES);

export interface IngestOutcome {
  source: string;
  rows: number;
  series: string[];
  derived_recomputed: string[];
  coverage_gate_passed: boolean;
  skipped_derived: number;
}

interface PitIngestResult {
  series?: Array<{ series_id: string; rows: number }>;
  derived_recomputed?: string[];
  coverage_gate?: { passed?: boolean };
}

interface CollectRunResult {
  job_id?: string;
  status?: string;
  written_files?: string[];
  evidence?: Array<{ series_id: string; rows: number }>;
  backup_used?: string | null;
}

/**
 * 剔除派生序列行，写回一个临时 NDJSON。
 * 返回 null 表示文件里全是派生序列（无需入库）。
 */
export function stripDerivedSeries(srcPath: string, destPath: string): { kept: number; skipped: number } {
  const raw = fs.readFileSync(srcPath, 'utf8');
  const keptLines: string[] = [];
  let skipped = 0;
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue;
    let seriesId = '';
    try {
      const parsed: unknown = JSON.parse(line);
      if (parsed && typeof parsed === 'object' && 'series_id' in parsed) {
        const raw = parsed.series_id;
        seriesId = typeof raw === 'string' ? raw : '';
      }
    } catch {
      // 非法行原样保留，交给内核报错（不静默吞掉）
      keptLines.push(line);
      continue;
    }
    if (DERIVED_SET.has(seriesId)) {
      skipped++;
      continue;
    }
    keptLines.push(line);
  }
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  fs.writeFileSync(destPath, keptLines.join('\n') + (keptLines.length > 0 ? '\n' : ''), 'utf8');
  return { kept: keptLines.length, skipped };
}

export interface DataPipelineOptions {
  kernel: SidecarSupervisor;
  collector: SidecarSupervisor;
  dataHome: string;
  repoRoot: string;
}

/**
 * 统一的数据装载管道：三条来源（内置种子 / 实时采集 / 用户上传）
 * 都以「规范化 NDJSON → kernel `pit.ingest`」同一路径落库，避免各自为政。
 */
export class DataPipeline {
  private readonly kernel: SidecarSupervisor;
  private readonly collector: SidecarSupervisor;
  private readonly dataHome: string;
  private readonly repoRoot: string;
  private kbIndexed = false;

  constructor(opts: DataPipelineOptions) {
    this.kernel = opts.kernel;
    this.collector = opts.collector;
    this.dataHome = opts.dataHome;
    this.repoRoot = opts.repoRoot;
  }

  private stagingDir(): string {
    const dir = path.join(this.dataHome, 'staging');
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  /** 落库单个中间文件，自动剔除派生序列。 */
  async ingestFile(params: {
    source: string;
    filePath: string;
    idempotencyKey: string;
    timeoutMs?: number;
  }): Promise<IngestOutcome> {
    const staged = path.join(this.stagingDir(), `${params.idempotencyKey}.ndjson`);
    const { skipped } = stripDerivedSeries(params.filePath, staged);
    const res = await this.kernel.request<PitIngestResult>(
      'pit.ingest',
      {
        source: params.source,
        path: staged,
        idempotency_key: params.idempotencyKey,
      },
      params.timeoutMs ?? 180000,
    );
    const series = res?.series ?? [];
    return {
      source: params.source,
      rows: series.reduce((s, x) => s + (x.rows ?? 0), 0),
      series: series.map((x) => x.series_id),
      derived_recomputed: res?.derived_recomputed ?? [],
      coverage_gate_passed: res?.coverage_gate?.passed !== false,
      skipped_derived: skipped,
    };
  }

  /**
   * 激活历史危机档案：只装载档案自身的观测包。
   * 档案包内含派生序列，必须先剔除（内核拒绝直接写入）。
   */
  async activateCampaign(campaignId: string): Promise<IngestOutcome> {
    const obsPath = path.join(this.repoRoot, 'data/campaigns', campaignId, 'obs.jsonl');
    if (!fs.existsSync(obsPath)) {
      throw new Error(`未找到历史危机档案数据：${campaignId}`);
    }
    return this.ingestFile({
      source: `campaign:${campaignId}`,
      filePath: obsPath,
      idempotencyKey: `campaign_${campaignId}`,
      timeoutMs: 180000,
    });
  }

  /**
   * 实时采集单个来源并落库：collector `collect.run` → 每个中间文件 `pit.ingest`。
   * `collect.run` 只写 NDJSON，不写 DuckDB。
   */
  async collectAndIngest(sourceId: string, asOf?: string): Promise<IngestOutcome> {
    const run = await this.collector.request<CollectRunResult>(
      'collect.run',
      { source_id: sourceId, as_of: asOf },
      180000,
    );
    const files = run?.written_files ?? [];
    if (files.length === 0) {
      throw new Error(`来源 ${sourceId} 未产出中间文件（status=${run?.status ?? 'unknown'}）`);
    }
    const outcomes: IngestOutcome[] = [];
    for (const file of files) {
      const stem = path.basename(file).replace(/\.ndjson$/i, '');
      outcomes.push(
        await this.ingestFile({
          source: `collect:${sourceId}`,
          filePath: file,
          idempotencyKey: `collect_${sourceId}_${stem}`,
          timeoutMs: 180000,
        }),
      );
    }
    return mergeOutcomes(outcomes);
  }

  /**
   * 首次冷启动种子：一次性装载历史观测，让工具链立刻可用。
   * 实时采集的公开端点只提供最近数百条，无法满足 120/252 日滚动窗口。
   */
  async bootstrapSeed(seedPath: string): Promise<IngestOutcome> {
    if (!fs.existsSync(seedPath)) {
      throw new Error(`未找到冷启动种子：${seedPath}`);
    }
    return this.ingestFile({
      source: 'bootstrap-seed',
      filePath: seedPath,
      idempotencyKey: 'bootstrap_seed_v1',
      timeoutMs: 600000,
    });
  }

  /**
   * 确保知识库索引存在。`kb.index` 幂等（按语料哈希判定），
   * 未建索引时 `knowledge_search` / `kb.search` 会以 E_DATA_MISSING 失败。
   */
  async ensureKbIndex(force = false): Promise<{ documents: number; chunks: number; built: boolean }> {
    const corpusDir = path.join(this.repoRoot, 'data/knowledge/corpus');
    if (!fs.existsSync(corpusDir)) {
      throw new Error(`知识库语料目录不存在：${corpusDir}`);
    }
    if (this.kbIndexed && !force) {
      return { documents: 0, chunks: 0, built: false };
    }
    try {
      const res = await this.kernel.request<{ documents?: number; chunks?: number }>(
        'kb.index',
        { corpus_dir: corpusDir, force },
        180000,
      );
      this.kbIndexed = true;
      return { documents: res?.documents ?? 0, chunks: res?.chunks ?? 0, built: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      // 索引已是最新时内核会报“无需重建”，视为成功。
      if (msg.includes('无需重建') || msg.includes('up to date')) {
        this.kbIndexed = true;
        return { documents: 0, chunks: 0, built: false };
      }
      throw err;
    }
  }

  /** 工作区当前覆盖的序列数，用于判断是否需要冷启动。 */
  async seriesCount(): Promise<number> {
    try {
      const res = await this.kernel.request<{ rows?: unknown[][] }>('db.query', {
        view: 'series_catalog',
        as_of: '9999-12-31',
        limit: 500,
      });
      return res?.rows?.length ?? 0;
    } catch {
      return 0;
    }
  }
}

function mergeOutcomes(items: IngestOutcome[]): IngestOutcome {
  return {
    source: items.map((i) => i.source).join(','),
    rows: items.reduce((s, i) => s + i.rows, 0),
    series: [...new Set(items.flatMap((i) => i.series))],
    derived_recomputed: [...new Set(items.flatMap((i) => i.derived_recomputed))],
    coverage_gate_passed: items.every((i) => i.coverage_gate_passed),
    skipped_derived: items.reduce((s, i) => s + i.skipped_derived, 0),
  };
}
