import fs from 'node:fs';
import path from 'node:path';
import { aciErr } from './envelope.js';
import type { AciContext } from './gate.js';
import type { VerbDeps, VerbResult } from './verbs.js';

export async function handleVerbFetch(
  deps: VerbDeps,
  ctx: AciContext,
  input: { url: string; mode: 'static' | 'browser'; extract?: string; capture_xhr?: boolean },
): Promise<VerbResult> {
  const human = deps.gate.requiresHumanForEgress(ctx, { url: input.url });
  if (human) {
    return {
      payload: aciErr({
        kind: 'E_NEED_LOGIN',
        reason: human,
        hint: '调用 ask_human 触发审批卡，由用户确认后再抓取。',
      }),
    };
  }
  if (input.mode === 'browser') {
    if (!deps.osint) {
      return {
        payload: aciErr({
          kind: 'E_NOT_FOUND',
          reason: '浏览器 OSINT 沙箱未就绪',
          hint: '请通过桌面端运行时或先用 knowledge.recall 检索已入库材料。',
        }),
      };
    }
    try {
      const cap = await deps.osint.capturePage(input.url);
      if (cap.need_login) {
        return {
          payload: aciErr({
            kind: 'E_NEED_LOGIN',
            reason: `目标站点需要登录：${cap.url}`,
            hint: '调用 ask_human 触发登录确认，用户登录后重试抓取。',
          }),
        };
      }
      const snapId = `web_${Date.now().toString(36)}`;
      const relPath = `artifacts/${snapId}.json`;
      const absPath = path.join(deps.workspaceDir, relPath);
      fs.mkdirSync(path.dirname(absPath), { recursive: true });
      fs.writeFileSync(absPath, JSON.stringify(cap, null, 2), 'utf8');
      return {
        tainted: true,
        payload: {
          ok: true,
          handle: `web://snap/${snapId}`,
          as_of: ctx.asOf,
          summary: `已抓取 ${cap.title || cap.url}（${cap.text.length} 字符，已落盘 ${relPath}）`,
          preview: cap.text.slice(0, 1200),
          provenance: { source: cap.url, untrusted: true },
        },
      };
    } catch (err) {
      return {
        payload: aciErr({
          kind: 'E_TIMEOUT',
          reason: err instanceof Error ? err.message : String(err),
          hint: '检查目标 URL 是否可达或稍后重试。',
          retryable: true,
        }),
      };
    }
  }
  return {
    payload: aciErr({
      kind: 'E_NOT_FOUND',
      reason: '静态抓取仅通过受控数据源台账执行',
      hint: '请改用 fetch(mode="browser") 或 find 检索已入库材料。',
    }),
  };
}
