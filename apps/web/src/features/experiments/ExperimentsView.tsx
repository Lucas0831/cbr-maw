import React, { useState } from 'react';
import { AlertTriangle, Download, FlaskConical, Play } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';

interface ArmRow {
  arm: string;
  l_action: number;
  governance_penalty: number;
  coordination_cost: number;
  legacy_signal_loss: number;
  draft_rejection_rate: number;
  evidence_gated_completion: number;
  p_value: number | null;
}

export const ExperimentsView: React.FC = () => {
  const { currentCard, setSpace } = useAppStore();
  const [preset, setPreset] = useState<'P1' | 'P2' | 'P3'>('P3');
  const [weakEvidence, setWeakEvidence] = useState(false);
  const [lockModels, setLockModels] = useState(true);
  const [running, setRunning] = useState(false);
  const [reportId, setReportId] = useState<string | null>(null);
  const [rows, setRows] = useState<ArmRow[]>([]);

  const handleRun = async () => {
    setRunning(true);
    const resp = await fetch('/api/experiments/run', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        preset,
        arms: ['single', 'independent', 'collaborative'],
        weak_evidence: weakEvidence,
        enable_mi_memory: true,
        lock_models: lockModels,
        dates: ['2024-08-05', '2022-03-16', '2020-03-19'],
      }),
    });
    const data = await resp.json();
    setReportId(data.experiment_id);
    setRows(data.results ?? []);
    setRunning(false);
  };

  return (
    <div className="h-full space-y-4 overflow-y-auto p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-[var(--text-primary)]">论文消融实验台（P1 / P2 / P3 对照）</h2>
          <p className="text-xs text-[var(--text-secondary)]">
            统一信息集、资源预算与时点约束；不显著结果按统计检验如实报告，绝不将仿真结论表述为真实市场效果。
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={running}
            onClick={handleRun}
            className="inline-flex items-center gap-1.5 rounded-md bg-[var(--accent-primary)] px-3 py-1.5 text-xs font-medium text-[var(--accent-ink)] tactile-press disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5" strokeWidth={1.5} />
            <span>{running ? '运行中...' : '运行对照实验'}</span>
          </button>
          <button
            type="button"
            onClick={() => setSpace('investigation')}
            className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-default)] px-3 py-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <FlaskConical className="h-3.5 w-3.5" strokeWidth={1.5} />
            <span>返回研判</span>
          </button>
        </div>
      </div>

      {/* 实验参数配置条 */}
      <div className="surface-card flex flex-wrap items-center gap-4 p-3.5 text-xs">
        <div className="flex items-center gap-2">
          <span className="text-[var(--text-tertiary)]">命题组：</span>
          {(['P1', 'P2', 'P3'] as const).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setPreset(p)}
              className={`rounded px-2.5 py-1 font-mono-code text-[11px] ${
                preset === p ? 'bg-[var(--surface-elevated)] font-semibold text-[var(--text-primary)]' : 'text-[var(--text-tertiary)]'
              }`}
            >
              {p}
            </button>
          ))}
        </div>

        <label className="flex items-center gap-1.5 text-[var(--text-secondary)]">
          <input type="checkbox" checked={weakEvidence} onChange={(e) => setWeakEvidence(e.target.checked)} />
          <span>弱证据消融 (weak_evidence)</span>
        </label>

        <label className="flex items-center gap-1.5 text-[var(--text-secondary)]">
          <input type="checkbox" checked={lockModels} onChange={(e) => setLockModels(e.target.checked)} />
          <span>锁定同模型 (lock_models)</span>
        </label>

        {reportId && (
          <div className="ml-auto flex items-center gap-1.5">
            {(['md', 'csv', 'latex'] as const).map((fmt) => (
              <a
                key={fmt}
                href={`/api/experiments/${reportId}/export?format=${fmt}`}
                download={`${reportId}.${fmt === 'latex' ? 'tex' : fmt}`}
                className="inline-flex items-center gap-1 rounded border border-[var(--border-default)] px-2 py-1 font-mono-code text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <Download className="h-3 w-3" strokeWidth={1.5} />
                <span>{fmt.toUpperCase()}</span>
              </a>
            ))}
          </div>
        )}
      </div>

      <div className="flex items-center gap-2 rounded-lg border border-[var(--warn-border)] bg-[var(--warn-tint)] px-3.5 py-2.5 text-xs text-[var(--warn-ink)]">
        <AlertTriangle className="h-4 w-4 shrink-0" strokeWidth={1.5} />
        <span>FR-11 损失口径：已启用「主体离散行动映射损失 L_action」+ 独立治理/成本项（μ·C），并保留旧 CBR 信号损失对照列。</span>
      </div>

      <div className="surface-card overflow-hidden">
        <table className="w-full text-left text-xs tabular-nums">
          <thead className="border-b border-[var(--border-subtle)] bg-[var(--surface-inset)] text-[var(--text-tertiary)]">
            <tr>
              <th className="px-3 py-2.5">实验臂</th>
              <th className="px-3 py-2.5">L_action (行动损失)</th>
              <th className="px-3 py-2.5">治理惩罚</th>
              <th className="px-3 py-2.5">协同成本 μ·C</th>
              <th className="px-3 py-2.5">旧 CBR 信号损失对照</th>
              <th className="px-3 py-2.5">草稿拒绝率</th>
              <th className="px-3 py-2.5">证据门槛完成率</th>
              <th className="px-3 py-2.5">p 值</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-subtle)]">
            {rows.length > 0 ? (
              rows.map((r) => (
                <tr key={r.arm} className="hover:bg-[var(--surface-elevated)]/30">
                  <td className="px-3 py-2.5 font-medium text-[var(--text-primary)]">{r.arm}</td>
                  <td className="px-3 py-2.5 font-mono-code">{r.l_action}</td>
                  <td className="px-3 py-2.5 font-mono-code">{r.governance_penalty}</td>
                  <td className="px-3 py-2.5 font-mono-code">{r.coordination_cost}</td>
                  <td className="px-3 py-2.5 font-mono-code text-[var(--text-tertiary)]">{r.legacy_signal_loss}</td>
                  <td className="px-3 py-2.5 font-mono-code">{(r.draft_rejection_rate * 100).toFixed(1)}%</td>
                  <td className="px-3 py-2.5 font-mono-code">{r.evidence_gated_completion.toFixed(2)}</td>
                  <td className="px-3 py-2.5 font-mono-code">{r.p_value ?? '—'}</td>
                </tr>
              ))
            ) : (
              <tr>
                <td className="px-3 py-2.5 font-medium text-[var(--text-primary)]">
                  当前研判 ({currentCard ? currentCard.mode : '点击上方运行对照实验'})
                </td>
                <td className="px-3 py-2.5 font-mono-code">{currentCard ? currentCard.loss.weighted_action_loss : '—'}</td>
                <td className="px-3 py-2.5 font-mono-code">{currentCard ? currentCard.loss.unresolved_conflict_penalty : '—'}</td>
                <td className="px-3 py-2.5 font-mono-code">{currentCard ? currentCard.loss.coordination_cost : '—'}</td>
                <td className="px-3 py-2.5 font-mono-code text-[var(--text-tertiary)]">{currentCard ? currentCard.loss.legacy_signal_loss : '—'}</td>
                <td className="px-3 py-2.5 font-mono-code">—</td>
                <td className="px-3 py-2.5 font-mono-code">{currentCard ? (currentCard.quantitative_verified ? '1.00' : '0.00') : '—'}</td>
                <td className="px-3 py-2.5 font-mono-code">—</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
