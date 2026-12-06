import fs from 'node:fs';
import path from 'node:path';
import type { CollectorClient } from '../sidecar/typed-client.js';

export interface StewardConfig {
  enabled: boolean;
  intervalMinutes: number;
  probeTimeoutS: number;
  allowlist: string[];
  autoCollect: boolean;
  maxCollectPerRun: number;
}

export interface StewardSnapshot {
  config: StewardConfig;
  state: {
    running: boolean;
    last_run_at: string | null;
    last_results: Array<Record<string, unknown>>;
  };
  audit: Array<Record<string, unknown>>;
}

function readJsonState<T>(filePath: string, fallback: T): T {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
  } catch {
    return fallback;
  }
}

function writeJsonState(filePath: string, value: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2), 'utf8');
  fs.renameSync(tmp, filePath);
}

/**
 * Data Steward：常驻来源体检服务。
 *
 * 带白名单、超时、kill switch 与 JSONL 审计；只探测，不自动大规模抓取。
 */
export class StewardService {
  private readonly configFile: string;
  private readonly auditFile: string;
  private readonly collector: CollectorClient;
  private config: StewardConfig;
  private running = false;
  private lastRunAt: string | null = null;
  private readonly lastResults: Array<Record<string, unknown>> = [];
  private timer: ReturnType<typeof setInterval> | null = null;
  private bootTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(opts: { dataHome: string; collector: CollectorClient }) {
    const dir = path.join(opts.dataHome, 'steward');
    fs.mkdirSync(dir, { recursive: true });
    this.configFile = path.join(dir, 'config.json');
    this.auditFile = path.join(dir, 'audit.jsonl');
    this.collector = opts.collector;
    this.config = {
      enabled: true,
      intervalMinutes: 30,
      probeTimeoutS: 12,
      allowlist: [],
      autoCollect: false,
      maxCollectPerRun: 3,
      ...readJsonState<Partial<StewardConfig>>(this.configFile, {}),
    };
  }

  private appendAudit(record: Record<string, unknown>): void {
    try {
      fs.appendFileSync(this.auditFile, `${JSON.stringify(record)}\n`, 'utf8');
    } catch {
      /* 审计写失败不影响体检。 */
    }
  }

  start(): void {
    if (!this.timer) {
      this.timer = setInterval(() => {
        void this.runOnce('schedule');
      }, Math.max(5, this.config.intervalMinutes) * 60_000);
      this.timer.unref?.();
    }
    if (!this.bootTimer) {
      this.bootTimer = setTimeout(() => {
        void this.runOnce('startup');
      }, 8_000);
      this.bootTimer.unref?.();
    }
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.bootTimer) {
      clearTimeout(this.bootTimer);
      this.bootTimer = null;
    }
  }

  snapshot(): StewardSnapshot {
    let audit: Array<Record<string, unknown>> = [];
    try {
      audit = fs
        .readFileSync(this.auditFile, 'utf8')
        .split('\n')
        .filter(Boolean)
        .slice(-100)
        .map((line) => JSON.parse(line) as Record<string, unknown>);
    } catch {
      audit = [];
    }
    return {
      config: this.config,
      state: {
        running: this.running,
        last_run_at: this.lastRunAt,
        last_results: this.lastResults,
      },
      audit,
    };
  }

  updateConfig(patch: Partial<StewardConfig>): StewardConfig {
    this.config = {
      ...this.config,
      ...(typeof patch.enabled === 'boolean' ? { enabled: patch.enabled } : {}),
      ...(typeof patch.intervalMinutes === 'number'
        ? { intervalMinutes: Math.min(Math.max(patch.intervalMinutes, 5), 24 * 60) }
        : {}),
      ...(typeof patch.probeTimeoutS === 'number'
        ? { probeTimeoutS: Math.min(Math.max(patch.probeTimeoutS, 3), 60) }
        : {}),
      ...(Array.isArray(patch.allowlist) ? { allowlist: patch.allowlist.map(String) } : {}),
      ...(typeof patch.autoCollect === 'boolean' ? { autoCollect: patch.autoCollect } : {}),
      ...(typeof patch.maxCollectPerRun === 'number'
        ? { maxCollectPerRun: Math.min(Math.max(patch.maxCollectPerRun, 1), 20) }
        : {}),
    };
    writeJsonState(this.configFile, this.config);
    this.appendAudit({ ts: new Date().toISOString(), trigger: 'config', config: this.config });
    return this.config;
  }

  async runOnce(trigger: 'schedule' | 'manual' | 'startup'): Promise<{
    ran: boolean;
    count?: number;
    reason?: string;
    state: { last_run_at: string | null; last_results: Array<Record<string, unknown>> };
  }> {
    if (this.running || !this.config.enabled) {
      return {
        ran: false,
        reason: 'disabled-or-running',
        state: { last_run_at: this.lastRunAt, last_results: this.lastResults },
      };
    }
    this.running = true;
    const startedAt = new Date().toISOString();
    try {
      const list = (await this.collector.sourcesList()) as {
        sources?: Array<{ id: string; enabled?: boolean }>;
      };
      const ids = (list?.sources ?? [])
        .filter((s) => s.enabled !== false)
        .map((s) => s.id)
        .filter((id) => this.config.allowlist.length === 0 || this.config.allowlist.includes(id));

      this.lastResults.length = 0;
      const collectable: string[] = [];
      for (const id of ids) {
        const t0 = Date.now();
        try {
          const res = await this.collector.sourcesProbe({
            source_id: id,
            timeout_s: this.config.probeTimeoutS,
          });
          this.lastResults.push({ source_id: id, ok: true, latency_ms: Date.now() - t0, result: res });
          this.appendAudit({
            ts: new Date().toISOString(),
            trigger,
            source_id: id,
            ok: true,
            latency_ms: Date.now() - t0,
          });
          collectable.push(id);
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          this.lastResults.push({
            source_id: id,
            ok: false,
            latency_ms: Date.now() - t0,
            error: message,
          });
          this.appendAudit({
            ts: new Date().toISOString(),
            trigger,
            source_id: id,
            ok: false,
            latency_ms: Date.now() - t0,
            error: message,
          });
        }
        await new Promise((resolve) => setTimeout(resolve, 250));
      }

      if (this.config.autoCollect && collectable.length > 0) {
        const budget = Math.max(1, Math.min(this.config.maxCollectPerRun, collectable.length));
        for (const id of collectable.slice(0, budget)) {
          const t0 = Date.now();
          try {
            const res = await this.collector.collectRun({ source_id: id, dry_run: false });
            this.appendAudit({
              ts: new Date().toISOString(),
              trigger,
              action: 'collect',
              source_id: id,
              ok: true,
              latency_ms: Date.now() - t0,
              result: res,
            });
          } catch (err) {
            this.appendAudit({
              ts: new Date().toISOString(),
              trigger,
              action: 'collect',
              source_id: id,
              ok: false,
              latency_ms: Date.now() - t0,
              error: err instanceof Error ? err.message : String(err),
            });
          }
        }
      }
      this.lastRunAt = startedAt;
      return {
        ran: true,
        count: ids.length,
        state: { last_run_at: this.lastRunAt, last_results: this.lastResults },
      };
    } finally {
      this.running = false;
    }
  }
}
