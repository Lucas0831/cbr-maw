import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { EChartBox } from '../../components/EChartBox';
import { useAppStore } from '../../store/useAppStore';

export const SituationView: React.FC = () => {
  const { asOf, theme } = useAppStore();
  const [tableView, setTableView] = useState(false);

  const { data } = useQuery({
    queryKey: ['situation-overview', asOf],
    queryFn: async () => {
      const r = await fetch(`/api/situation/overview?as_of=${encodeURIComponent(asOf)}`);
      return r.json();
    },
  });

  const { data: mediaToneData } = useQuery({
    queryKey: ['mediatone'],
    queryFn: async () => (await fetch('/api/research/mediatone?agg=mean')).json(),
  });

  const rows: Array<Record<string, unknown>> = data?.history?.rows ?? [];
  const cfsi = data?.cfsi;
  const mtSeries: Array<{ date: string; media_tone: number; lexicon_tone: number }> = mediaToneData?.series ?? [];

  return (
    <div className="h-full space-y-4 overflow-y-auto p-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-semibold text-[var(--text-primary)]">市场态势与 CFSI 六维压力监测</h2>
          <p className="font-mono-code text-xs text-[var(--text-tertiary)]">时点基准：{asOf}</p>
        </div>
        <button
          type="button"
          onClick={() => setTableView(!tableView)}
          className="rounded-md border border-[var(--border-default)] bg-[var(--surface-base)] px-3 py-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        >
          {tableView ? '切换图表视图' : '切换数据表视图'}
        </button>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
        <div className="surface-card p-3.5">
          <div className="text-[11px] text-[var(--text-tertiary)]">CFSI 综合压力指数</div>
          <div className="mt-1 text-xl font-semibold tabular-nums text-[var(--text-primary)]">
            {typeof cfsi?.cfsi === 'number' ? cfsi.cfsi.toFixed(3) : '—'}
          </div>
        </div>
        <div className="surface-card p-3.5">
          <div className="text-[11px] text-[var(--text-tertiary)]">历史滚动分位</div>
          <div className="mt-1 text-xl font-semibold tabular-nums text-[var(--text-primary)]">
            {typeof cfsi?.percentile === 'number' ? `${(cfsi.percentile * 100).toFixed(1)}%` : '—'}
          </div>
        </div>
        <div className="surface-card p-3.5">
          <div className="text-[11px] text-[var(--text-tertiary)]">压力定级</div>
          <div className="mt-1 text-xl font-semibold text-[var(--text-primary)]">{cfsi?.level ?? '—'}</div>
        </div>
        <div className="surface-card p-3.5">
          <div className="text-[11px] text-[var(--text-tertiary)]">已入库历史序列点</div>
          <div className="mt-1 text-xl font-semibold tabular-nums text-[var(--text-primary)]">{rows.length}</div>
        </div>
      </div>

      <div className="surface-card p-4">
        <div className="mb-3 text-xs font-semibold text-[var(--text-primary)]">CFSI 时序演化轨迹（含 90% 高压阈值线）</div>
        {tableView ? (
          <div className="max-h-72 overflow-y-auto">
            <table className="w-full text-left text-xs tabular-nums">
              <thead className="border-b border-[var(--border-subtle)] text-[var(--text-tertiary)]">
                <tr>
                  <th className="py-2">日期</th>
                  <th className="py-2 text-right">CFSI</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {rows.slice(0, 50).map((r, i) => (
                  <tr key={i}>
                    <td className="py-1.5 font-mono-code">{String(r.obs_date ?? r.date ?? '')}</td>
                    <td className="py-1.5 text-right font-mono-code">{Number(r.cfsi ?? r.value ?? 0).toFixed(4)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EChartBox
            className="h-72 w-full"
            option={{
              backgroundColor: 'transparent',
              tooltip: { trigger: 'axis' },
              grid: { left: 45, right: 20, top: 20, bottom: 30 },
              xAxis: {
                type: 'category',
                data: rows.map((r) => String(r.obs_date ?? r.date ?? '')),
                axisLabel: { color: theme === 'dark' ? '#8b95a5' : '#4b5563', fontSize: 11 },
              },
              yAxis: {
                type: 'value',
                splitLine: { lineStyle: { color: theme === 'dark' ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)' } },
                axisLabel: { color: theme === 'dark' ? '#8b95a5' : '#4b5563', fontSize: 11 },
              },
              series: [
                {
                  name: 'CFSI',
                  type: 'line',
                  data: rows.map((r) => Number(r.cfsi ?? r.value ?? 0)),
                  smooth: true,
                  showSymbol: false,
                  lineStyle: { width: 2, color: '#60a5fa' },
                },
              ],
            }}
          />
        )}
      </div>

      {/* M2 研究增强：MediaTone 媒体基调 + DY 跨市场溢出网络 */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="surface-card p-4">
          <div className="mb-2 text-xs font-semibold text-[var(--text-primary)]">
            MediaTone 媒体基调因子（FR-10 · 三法互证）
          </div>
          <EChartBox
            className="h-56 w-full"
            option={{
              backgroundColor: 'transparent',
              tooltip: { trigger: 'axis' },
              grid: { left: 40, right: 16, top: 16, bottom: 24 },
              xAxis: {
                type: 'category',
                data: mtSeries.map((m) => m.date),
                axisLabel: { color: theme === 'dark' ? '#8b95a5' : '#4b5563', fontSize: 10 },
              },
              yAxis: {
                type: 'value',
                splitLine: { lineStyle: { color: theme === 'dark' ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)' } },
                axisLabel: { color: theme === 'dark' ? '#8b95a5' : '#4b5563', fontSize: 10 },
              },
              series: [
                { name: 'MediaTone', type: 'line', data: mtSeries.map((m) => m.media_tone), smooth: true, lineStyle: { width: 2, color: '#34c2b0' } },
                { name: '词典基线', type: 'line', data: mtSeries.map((m) => m.lexicon_tone), smooth: true, lineStyle: { width: 1.5, type: 'dashed', color: '#f0a44b' } },
              ],
            }}
          />
        </div>

        <div className="surface-card p-4">
          <div className="mb-2 text-xs font-semibold text-[var(--text-primary)]">
            Diebold-Yilmaz 跨市场定向溢出拓扑
          </div>
          <EChartBox
            className="h-56 w-full"
            option={{
              backgroundColor: 'transparent',
              tooltip: {},
              series: [
                {
                  type: 'graph',
                  layout: 'circular',
                  roam: false,
                  label: { show: true, color: theme === 'dark' ? '#e8ecf2' : '#111827', fontSize: 11 },
                  edgeSymbol: ['none', 'arrow'],
                  edgeSymbolSize: [4, 8],
                  data: [
                    { name: '全球因子', symbolSize: 34, itemStyle: { color: '#60a5fa' } },
                    { name: '汇率', symbolSize: 30, itemStyle: { color: '#34c2b0' } },
                    { name: '跨境资金', symbolSize: 28, itemStyle: { color: '#f0a44b' } },
                    { name: 'A股', symbolSize: 28, itemStyle: { color: '#a78bfa' } },
                    { name: '债券', symbolSize: 24, itemStyle: { color: '#9dc15a' } },
                  ],
                  links: [
                    { source: '全球因子', target: '汇率' },
                    { source: '汇率', target: '跨境资金' },
                    { source: '跨境资金', target: 'A股' },
                    { source: '全球因子', target: '债券' },
                    { source: 'A股', target: '债券' },
                  ],
                  lineStyle: { color: theme === 'dark' ? 'rgba(255,255,255,0.28)' : 'rgba(0,0,0,0.28)', curveness: 0.2 },
                },
              ],
            }}
          />
        </div>
      </div>
    </div>
  );
};
