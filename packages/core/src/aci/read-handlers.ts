import fs from 'node:fs';
import path from 'node:path';
import { aciErr, createArtifactStore } from './envelope.js';
import type { AciContext } from './gate.js';
import { parseUri } from './uri.js';
import type { VerbDeps, VerbResult } from './verbs.js';

async function suggestSeries(deps: VerbDeps, q: string): Promise<string[]> {
  try {
    const res = (await deps.kernel.request('series.suggest', { q, limit: 3 })) as {
      suggestions?: Array<{ series_id?: string }>;
    };
    return (res?.suggestions ?? [])
      .map((s) => s.series_id)
      .filter((id): id is string => typeof id === 'string')
      .map((id) => `series://${id}`);
  } catch {
    return [];
  }
}

export async function handleVerbRead(
  deps: VerbDeps,
  ctx: AciContext,
  input: { uri: string; offset?: number; limit?: number },
): Promise<VerbResult> {
  const parsed = parseUri(input.uri);
  if (!parsed) {
    return {
      payload: aciErr({
        kind: 'E_INVALID_PARAMS',
        reason: `无法解析 URI：${input.uri}`,
        hint: 'URI 形如 series://<id>、ev://<id>、kb://<chunk>、mem://<id>、run://<id>、ws://<rel_path>、web://snap/<id>、view://current。',
      }),
    };
  }
  const offset = Math.max(input.offset ?? 0, 0);
  const limit = Math.min(Math.max(input.limit ?? 40, 1), 200);

  if (parsed.scheme === 'view') {
    return {
      payload: {
        ok: true,
        handle: input.uri,
        as_of: ctx.asOf,
        summary: 'view://current 由前端在下一轮对话中注入，服务端不持有页面快照。',
        preview: null,
      },
    };
  }

  if (parsed.scheme === 'series') {
    try {
      const res = (await deps.kernel.request('db.query', {
        view: 'series_catalog',
        filters: { series_id: parsed.path },
        as_of: ctx.asOf,
        limit: 1,
      })) as { columns?: string[]; rows?: unknown[][] };
      if (!res?.rows?.length) {
        const suggestions = await suggestSeries(deps, parsed.path);
        return {
          payload: aciErr({
            kind: 'E_NOT_FOUND',
            reason: `序列 ${parsed.path} 不在目录中`,
            hint: '用返回的 suggestions 中的合法 series_id 重试。',
            suggestions,
          }),
        };
      }
      return {
        payload: {
          ok: true,
          handle: input.uri,
          as_of: ctx.asOf,
          summary: `序列目录元信息（${res.columns?.join(', ') ?? ''}）`,
          preview: res.rows[0],
          provenance: { source: 'series_catalog' },
        },
      };
    } catch (err) {
      return {
        payload: aciErr({
          kind: 'E_DATA_MISSING',
          reason: err instanceof Error ? err.message : String(err),
          hint: '内核未就绪或工作区为空。',
          retryable: true,
        }),
      };
    }
  }

  if (parsed.scheme === 'ws') {
    const store = createArtifactStore(deps.workspaceDir);
    const content = store.read(parsed.path);
    if (content === null) {
      return {
        payload: aciErr({
          kind: 'E_NOT_FOUND',
          reason: `工作区文件不存在：${parsed.path}`,
          hint: '先用 note 写入，或检查 ws:// 路径拼写。',
        }),
      };
    }
    const lines = content.split('\n');
    const slice = lines.slice(offset, offset + limit).join('\n');
    return {
      payload: {
        ok: true,
        handle: input.uri,
        as_of: ctx.asOf,
        summary: `工作区文件 ${parsed.path}（第 ${offset}-${offset + limit} 行 / 共 ${lines.length} 行）`,
        preview: slice,
        cursor: offset + limit < lines.length ? String(offset + limit) : null,
        provenance: { source: 'workspace' },
      },
    };
  }

  if (parsed.scheme === 'web') {
    const snapId = parsed.path.replace(/^snap\//, '');
    const absPath = path.join(deps.workspaceDir, 'artifacts', `${snapId}.json`);
    if (!fs.existsSync(absPath)) {
      return {
        payload: aciErr({
          kind: 'E_NOT_FOUND',
          reason: `网页快照不存在：${input.uri}`,
          hint: '请先调用 fetch(mode="browser") 获取网页快照。',
        }),
      };
    }
    const raw = JSON.parse(fs.readFileSync(absPath, 'utf8')) as {
      url?: string;
      title?: string;
      text?: string;
    };
    const text = String(raw.text ?? '');
    return {
      tainted: true,
      payload: {
        ok: true,
        handle: input.uri,
        as_of: ctx.asOf,
        summary: `网页快照 ${raw.title || raw.url || snapId}（${text.length} 字符）`,
        preview: text.slice(offset * 40, offset * 40 + limit * 40),
        provenance: { source: raw.url ?? input.uri, untrusted: true },
      },
    };
  }

  if (parsed.scheme === 'bb' || parsed.scheme === 'wiki') {
    if (!deps.inbox) {
      return {
        payload: aciErr({
          kind: 'E_NOT_FOUND',
          reason: `${parsed.scheme} 读取需要本地收件箱（桌面端运行时）`,
          hint: '当前宿主未启用提案收件箱；请使用 find 检索已入库材料。',
        }),
      };
    }
    const proposal = deps.inbox.get(parsed.path);
    if (!proposal) {
      return {
        payload: aciErr({
          kind: 'E_NOT_FOUND',
          reason: `条目 ${parsed.path} 不存在`,
          hint: `用 find targets=["${parsed.scheme === 'bb' ? 'blackboard' : 'wiki'}"] 检索已晋升条目。`,
        }),
      };
    }
    if (proposal.status !== 'promoted') {
      return {
        payload: aciErr({
          kind: 'E_PERMISSION_DENIED',
          reason: `条目 ${parsed.path} 状态为 ${proposal.status}，尚未晋升`,
          hint: '候选提案需经本地收件箱人工批准后方可正式读取。',
        }),
      };
    }
    return {
      payload: {
        ok: true,
        handle: input.uri,
        as_of: ctx.asOf,
        summary: `条目 ${parsed.path}（${proposal.target}/${proposal.kind}）`,
        preview: {
          content: proposal.payload,
          evidence_uris: proposal.evidence_uris,
          max_source_as_of: proposal.max_source_as_of,
          provenance: proposal.provenance,
        },
        provenance: {
          source: parsed.scheme === 'bb' ? 'blackboard' : parsed.scheme,
          derived_from: proposal.max_source_as_of,
        },
      },
    };
  }

  if (parsed.scheme === 'kb') {
    try {
      const res = await deps.kernel.request('kb.search', {
        query: parsed.path,
        as_of: ctx.asOf,
        top_k: Math.min(limit, 5),
      });
      return {
        payload: {
          ok: true,
          handle: input.uri,
          as_of: ctx.asOf,
          summary: `知识库检索 ${parsed.path}`,
          preview: res,
          provenance: { source: 'kb' },
        },
      };
    } catch (err) {
      return {
        payload: aciErr({
          kind: 'E_DATA_MISSING',
          reason: err instanceof Error ? err.message : String(err),
          hint: '确认知识库已建索引。',
          retryable: true,
        }),
      };
    }
  }

  if (parsed.scheme === 'mem') {
    try {
      const res = await deps.kernel.request('memory.search', {
        query: parsed.path,
        as_of: ctx.asOf,
        top_k: Math.min(limit, 5),
      });
      return {
        payload: {
          ok: true,
          handle: input.uri,
          as_of: ctx.asOf,
          summary: `记忆检索 ${parsed.path}`,
          preview: res,
          provenance: { source: 'memory' },
        },
      };
    } catch (err) {
      return {
        payload: aciErr({
          kind: 'E_DATA_MISSING',
          reason: err instanceof Error ? err.message : String(err),
          hint: '确认内核记忆库已初始化。',
          retryable: true,
        }),
      };
    }
  }

  if (parsed.scheme === 'run') {
    const tracePath = path.resolve(deps.workspaceDir, '../../traces', `${parsed.path}.json`);
    if (!fs.existsSync(tracePath)) {
      return {
        payload: aciErr({
          kind: 'E_NOT_FOUND',
          reason: `研判档案不存在：${parsed.path}`,
          hint: '请检查 run_id 是否正确。',
        }),
      };
    }
    const card = JSON.parse(fs.readFileSync(tracePath, 'utf8'));
    return {
      payload: {
        ok: true,
        handle: input.uri,
        as_of: ctx.asOf,
        summary: `研判档案 ${parsed.path}`,
        preview: card,
        provenance: { source: 'traces' },
      },
    };
  }

  if (parsed.scheme === 'ev') {
    try {
      const res = await deps.kernel.request('db.query', {
        view: 'observations',
        filters: { series_id: parsed.path },
        as_of: ctx.asOf,
        limit: Math.min(limit, 20),
      });
      return {
        payload: {
          ok: true,
          handle: input.uri,
          as_of: ctx.asOf,
          summary: `证据切片 ${parsed.path}`,
          preview: res,
          provenance: { source: 'observations' },
        },
      };
    } catch (err) {
      return {
        payload: aciErr({
          kind: 'E_DATA_MISSING',
          reason: err instanceof Error ? err.message : String(err),
          hint: '未能从内核读取该证据观测。',
          retryable: true,
        }),
      };
    }
  }

  return {
    payload: aciErr({
      kind: 'E_NOT_FOUND',
      reason: `未知资源协议：${parsed.scheme}://`,
      hint: '支持 series://、ev://、kb://、mem://、wiki://、bb://、ws://、web://、run://、view://。',
    }),
  };
}
