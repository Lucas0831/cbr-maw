import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { FileUp, RefreshCw, Search } from 'lucide-react';
import { uploadDroppedFile } from '../../lib/api';

const STATE_BADGE: Record<string, { label: string; cls: string }> = {
  reachable: { label: '已获取', cls: 'border-[var(--ok-border)] bg-[var(--ok-tint)] text-[var(--ok-ink)]' },
  need_auth: { label: '需授权', cls: 'border-[var(--warn-border)] bg-[var(--warn-tint)] text-[var(--warn-ink)]' },
  need_login: { label: '需登录', cls: 'border-[var(--warn-border)] bg-[var(--warn-tint)] text-[var(--warn-ink)]' },
  restricted: { label: '访问受限', cls: 'border-[var(--danger-border)] bg-[var(--danger-tint)] text-[var(--danger-ink)]' },
  unreachable: { label: '不可达', cls: 'border-[var(--danger-border)] bg-[var(--danger-tint)] text-[var(--danger-ink)]' },
  unknown: { label: '未探测', cls: 'border-[var(--border-default)] bg-[var(--surface-inset)] text-[var(--text-tertiary)]' },
};

export const LibraryView: React.FC = () => {
  const [tab, setTab] = useState<'sources' | 'inbox' | 'memory'>('sources');
  const [memQuery, setMemQuery] = useState('跨境金融风险');
  const [uploadMsg, setUploadMsg] = useState<string | null>(null);

  const { data: sourcesData, refetch: refetchSources } = useQuery({
    queryKey: ['library-sources'],
    queryFn: async () => (await fetch('/api/library/sources')).json(),
  });

  const { data: memoryData, refetch: refetchMemory } = useQuery({
    queryKey: ['library-memory', memQuery],
    queryFn: async () => (await fetch(`/api/library/memory?q=${encodeURIComponent(memQuery)}`)).json(),
    enabled: tab === 'memory',
  });

  const sources: Array<Record<string, unknown>> = sourcesData?.list?.sources ?? [];
  const healthEntries: Array<Record<string, unknown>> = sourcesData?.health?.entries ?? [];
  const hits: Array<Record<string, unknown>> = memoryData?.res?.hits ?? [];

  return (
    <div className="flex h-full flex-col overflow-hidden p-6">
      <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
        <div className="flex items-center gap-2">
          {[
            { id: 'sources', label: '公开数据源与台账' },
            { id: 'inbox', label: '上传资料解析 (Inbox)' },
            { id: 'memory', label: '历史案例记忆 (MI/LLR/HLR)' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as typeof tab)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium ${
                tab === t.id
                  ? 'bg-[var(--surface-elevated)] text-[var(--text-primary)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        {tab === 'sources' && (
          <button
            type="button"
            onClick={() => refetchSources()}
            className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-default)] px-2.5 py-1 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.5} />
            <span>刷新状态</span>
          </button>
        )}
      </div>

      <div className="mt-4 flex-1 overflow-y-auto">
        {tab === 'sources' && (
          <div className="surface-card overflow-hidden">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--border-subtle)] bg-[var(--surface-inset)] text-[var(--text-tertiary)]">
                <tr>
                  <th className="px-3 py-2">来源标识</th>
                  <th className="px-3 py-2">名称</th>
                  <th className="px-3 py-2">模态 / 频率</th>
                  <th className="px-3 py-2">诚实状态</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {sources.map((s) => {
                  const id = String(s.id ?? s.source_id ?? '');
                  const h = healthEntries.find((e) => e.source_id === id);
                  const stateKey = String(h?.state ?? s.reachability ?? 'need_auth');
                  const badge = STATE_BADGE[stateKey] ?? STATE_BADGE.need_auth;
                  return (
                    <tr key={id} className="hover:bg-[var(--surface-elevated)]/30">
                      <td className="px-3 py-2 font-mono-code text-[11px] text-[var(--text-tertiary)]">{id}</td>
                      <td className="px-3 py-2 font-medium text-[var(--text-primary)]">{String(s.source_name ?? s.name ?? id)}</td>
                      <td className="px-3 py-2 text-[var(--text-secondary)]">
                        {String(s.modality ?? 'numeric')} · {String(s.access_mode ?? s.tier ?? 'public')}
                      </td>
                      <td className="px-3 py-2">
                        <span className={`inline-block rounded-full border px-2 py-0.5 text-[10px] ${badge.cls}`}>
                          {badge.label}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'inbox' && (
          <div className="surface-card flex flex-col items-center justify-center border-dashed p-12 text-center">
            <FileUp className="h-8 w-8 text-[var(--text-tertiary)]" strokeWidth={1.5} />
            <p className="mt-3 text-xs font-medium text-[var(--text-primary)]">
              选择或拖拽本地 Excel / CSV / PDF / 文本资料
            </p>
            <p className="mt-1 text-xs text-[var(--text-tertiary)]">
              表格将自动执行 4 条清洗铁律并对齐时点；文本资料将切分索引至知识记忆库。
            </p>
            <input
              type="file"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                const res = await uploadDroppedFile(f);
                setUploadMsg(res.summary ?? '处理完成');
              }}
              className="mt-4 text-xs text-[var(--text-secondary)]"
            />
            {uploadMsg && <p className="mt-3 text-xs text-[var(--ok-ink)]">{uploadMsg}</p>}
          </div>
        )}

        {tab === 'memory' && (
          <div className="space-y-3">
            <div className="flex gap-2">
              <input
                value={memQuery}
                onChange={(e) => setMemQuery(e.target.value)}
                className="flex-1 rounded-lg border border-[var(--border-default)] bg-[var(--surface-inset)] px-3 py-1.5 text-xs text-[var(--text-primary)] outline-none"
                placeholder="检索历史案例记忆..."
              />
              <button
                type="button"
                onClick={() => refetchMemory()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent-primary)] px-3 py-1.5 text-xs font-medium text-[var(--accent-ink)]"
              >
                <Search className="h-3.5 w-3.5" strokeWidth={1.5} />
                <span>检索</span>
              </button>
            </div>
            <div className="space-y-2">
              {hits.length === 0 ? (
                <div className="surface-card p-6 text-center text-xs text-[var(--text-tertiary)]">
                  当前时点前暂无匹配的记忆片段。
                </div>
              ) : (
                hits.map((h, i) => (
                  <div key={i} className="surface-card p-3 text-xs">
                    <div className="flex justify-between font-mono-code text-[11px] text-[var(--text-tertiary)]">
                      <span>{String(h.store ?? 'mi')}</span>
                      <span>available_at: {String(h.available_at ?? '')}</span>
                    </div>
                    <p className="mt-1.5 text-[var(--text-secondary)]">{String(h.text ?? '')}</p>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
