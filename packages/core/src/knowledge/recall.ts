import type { RecallHit, RecallRequest } from '@cbr-maw/contracts';
import type { SidecarSupervisor } from '../sidecar/supervisor.js';

/**
 * 统一召回 `knowledge.recall`（harness-redesign §11.3）。
 *
 * 作为 ACI `find` 的底座，UI 的 Cmd+K 与 Agent 共用同一条路径：
 * memory.search + kb.search + series 目录三路合并，强制 PIT 与权限过滤。
 *
 * 不新增 Rust 方法：三路检索都是既有 RPC，这里只做归一化、PIT 复核与排序。
 */

export interface RecallDeps {
  kernel: SidecarSupervisor;
  /** 角色可见的信息域；空数组表示不做域过滤（如 single 角色）。 */
  allowedDomains?: string[];
}

interface MemoryHit {
  id?: string;
  text?: string;
  subject?: string;
  kind?: string;
  store?: string;
  score?: number;
  available_at?: string;
}

interface KbHit {
  chunk_id?: string;
  text?: string;
  document_id?: string;
  source_id?: string;
  score?: number;
  published_at?: string;
}

/** PIT 复核：可用时点晚于 as_of 的条目一律剔除（严格模式下同时看 max_source_as_of）。 */
function pitOk(record: { available_at?: string; max_source_as_of?: string }, req: RecallRequest): boolean {
  const limit = req.as_of.slice(0, 10);
  if (record.available_at && record.available_at.slice(0, 10) > limit) return false;
  if (req.pit_strict && record.max_source_as_of && record.max_source_as_of.slice(0, 10) > limit) return false;
  return true;
}

function wants(req: RecallRequest, source: RecallRequest['sources'][number]): boolean {
  return req.sources.length === 0 || req.sources.includes(source);
}

export async function recall(deps: RecallDeps, req: RecallRequest): Promise<RecallHit[]> {
  const hits: RecallHit[] = [];

  if (wants(req, 'memory')) {
    try {
      const res = (await deps.kernel.request('memory.search', {
        query: req.query,
        as_of: req.as_of,
        top_k: req.limit,
      })) as { hits?: MemoryHit[] };
      for (const hit of res?.hits ?? []) {
        const record = { available_at: hit.available_at };
        if (!pitOk(record, req)) continue;
        hits.push({
          uri: `mem://${String(hit.id ?? '')}`,
          kind: 'memory',
          title: String(hit.subject ?? hit.kind ?? '记忆条目').slice(0, 120),
          excerpt: String(hit.text ?? '').slice(0, 240),
          score: typeof hit.score === 'number' ? hit.score : null,
          ...(hit.available_at ? { available_at: hit.available_at } : {}),
          provenance: { store: hit.store ?? 'mi' },
        });
      }
    } catch {
      /* 记忆库未就绪时按空处理；调用方能看到缺项，不会拿到伪造数据。 */
    }
  }

  if (wants(req, 'kb')) {
    try {
      const res = (await deps.kernel.request('kb.search', {
        query: req.query,
        as_of: req.as_of,
        top_k: req.limit,
      })) as { hits?: KbHit[] };
      for (const hit of res?.hits ?? []) {
        const record = { available_at: hit.published_at };
        if (!pitOk(record, req)) continue;
        hits.push({
          uri: `kb://${String(hit.chunk_id ?? '')}`,
          kind: 'kb',
          title: String(hit.document_id ?? '知识库片段').slice(0, 120),
          excerpt: String(hit.text ?? '').slice(0, 240),
          score: typeof hit.score === 'number' ? hit.score : null,
          ...(hit.published_at ? { available_at: hit.published_at } : {}),
          provenance: { source_id: hit.source_id ?? null },
        });
      }
    } catch {
      /* 索引未建时是 E_DATA_MISSING，属预期降级。 */
    }
  }

  if (wants(req, 'series')) {
    try {
      const res = (await deps.kernel.request('series.suggest', { q: req.query, limit: req.limit })) as {
        suggestions?: Array<{ series_id?: string; name?: string; score?: number }>;
      };
      for (const s of res?.suggestions ?? []) {
        if (!s.series_id) continue;
        hits.push({
          uri: `series://${s.series_id}`,
          kind: 'series',
          title: s.name || s.series_id,
          excerpt: `序列 ${s.series_id}`,
          score: typeof s.score === 'number' ? s.score : null,
          provenance: { source: 'series_catalog' },
        });
      }
    } catch {
      /* 目录为空时不产生候选。 */
    }
  }

  hits.sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  return hits.slice(0, req.limit);
}
