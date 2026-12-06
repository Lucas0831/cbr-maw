import fs from 'node:fs';
import path from 'node:path';
import type { DecisionCard } from '@cbr-maw/contracts';
import { loadRegistry } from '../prompts/registry.js';
import type { CoreRuntime } from '../runtime/context.js';

const suggestionCache = new Map<string, { at: number; questions: string[] }>();

export async function searchAgentMemory(
  runtime: CoreRuntime,
  input: { query?: string; asOf?: string; topK?: number },
) {
  const q = input.query || '跨境金融风险';
  const asOf = input.asOf || new Date().toISOString();
  const topK = Math.min(Math.max(input.topK ?? 20, 1), 50);
  try {
    const res = await runtime.kernel.raw.request<{ hits?: Array<Record<string, unknown>> }>('memory.search', {
      query: q,
      as_of: asOf,
      top_k: topK,
    });
    const stats = await runtime.kernel.raw.request<Record<string, unknown>>('memory.stats', {});
    return { res, stats };
  } catch (err) {
    return {
      res: { hits: [] },
      stats: {},
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function runAgentDream(
  runtime: CoreRuntime,
  input: { as_of?: string; lookback_days?: number; horizon?: number; session_id?: string },
) {
  const started = Date.now();
  const lookback = Math.min(Math.max(input.lookback_days ?? 120, 10), 2000);
  const horizon = Math.min(Math.max(input.horizon ?? 20, 1), 120);

  const runReflection = (asOf: string) =>
    runtime.kernel.raw.request<{
      window?: Record<string, unknown>;
      performance?: Record<string, unknown>;
      cases?: unknown[];
      limitations?: string[];
    }>('reflection.deep', { as_of: asOf, lookback_days: lookback, horizon }, 120_000);

  const ensureSignal = async (asOf: string) => {
    try {
      await runtime.kernel.raw.request('signal.compute', { as_of: asOf }, 60_000);
    } catch {
      /* 该日维度不足时交给 reflection 报出真实原因。 */
    }
  };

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
    const requested = input.as_of ?? new Date().toISOString();
    let res: Awaited<ReturnType<typeof runReflection>>;
    try {
      await ensureSignal(requested);
      res = await runReflection(requested);
    } catch {
      const hist = await runtime.kernel.raw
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
        backfilled = await backfillSignals(latest, lookback);
        res = await runReflection(latest);
      }
    }
    if (input.session_id) {
      runtime.sessions.appendEvent({
        ts: new Date().toISOString(),
        session_id: input.session_id,
        kind: 'dream',
        name: 'reflection.deep',
        status: 'ok',
        latency_ms: Date.now() - started,
        detail: { performance: res?.performance ?? {}, cases: res?.cases?.length ?? 0 },
      });
    }
    const stats = await runtime.kernel.raw
      .request<Record<string, unknown>>('memory.stats', {})
      .catch(() => ({}) as Record<string, unknown>);
    return {
      ok: true,
      window: res?.window ?? {},
      performance: res?.performance ?? {},
      cases: res?.cases?.length ?? 0,
      limitations: res?.limitations ?? [],
      backfilled_days: backfilled,
      stats,
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function generateAgentSuggestions(
  runtime: CoreRuntime,
  input: {
    asOf?: string;
    pageContext?: {
      space?: string;
      title?: string;
      facts?: Array<{ label?: string; value?: string }>;
    };
    contextCard?: DecisionCard | null;
  },
): Promise<{ ok: boolean; questions: string[]; cached?: boolean; error?: string }> {
  const title = input.pageContext?.title?.trim() || '';
  const facts = (input.pageContext?.facts ?? [])
    .filter((fact) => fact?.label && fact?.value && fact.value !== '—' && fact.label !== '时点')
    .slice(0, 6) as Array<{ label: string; value: string }>;
  const card = input.contextCard ?? null;
  const asOf = input.asOf ?? new Date().toISOString();

  if (facts.length === 0 && !card) {
    return { ok: false, questions: [], error: '当前页面没有可用于生成问题的上下文' };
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
    return { ok: true, questions: cached.questions, cached: true };
  }

  const registry = loadRegistry(path.join(runtime.repoRoot, 'configs', 'prompts'));
  const cardLine = card
    ? `当前研判：等级=${card.risk_level}，CFSI=${card.cfsi_value ?? 'N/A'}，未裁决冲突=${card.verification?.unresolved_conflicts ?? 0}，主题=${card.headline}`
    : '';
  const system = registry.compose('suggest');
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
    const { json } = await runtime.slotRouter.generateJson({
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
    return { ok: true, questions };
  } catch (err) {
    return { ok: false, questions: [], error: err instanceof Error ? err.message : String(err) };
  }
}

export function computeUsageSummary(runtime: CoreRuntime) {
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

  const traceDir = path.join(runtime.dataHome, 'traces');
  let runTokens = 0;
  let runs = 0;
  let runTokensToday = 0;
  let runsToday = 0;
  let lastRunAt: string | null = null;
  if (fs.existsSync(traceDir)) {
    for (const file of fs.readdirSync(traceDir)) {
      if (!file.endsWith('.json') || file.endsWith('.snapshots.json')) continue;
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
        /* 损坏轨迹忽略 */
      }
    }
  }

  const sessions = runtime.sessions.list();
  let chatTokens = 0;
  let chatTokensToday = 0;
  for (const session of sessions) {
    for (const message of runtime.sessions.messages(session.id)) {
      const tokens = Number(message.usage?.total_tokens) || 0;
      chatTokens += tokens;
      if (isToday(message.created_at)) chatTokensToday += tokens;
    }
  }

  return {
    today: {
      tokens: runTokensToday + chatTokensToday,
      runTokens: runTokensToday,
      chatTokens: chatTokensToday,
      runs: runsToday,
    },
    total: { tokens: runTokens + chatTokens, runs, sessions: sessions.length },
    lastRunAt,
  };
}
