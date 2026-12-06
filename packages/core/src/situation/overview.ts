import type { SituationFocus, SituationSnapshot } from '@cbr-maw/contracts';
import type { CoreRuntime } from '../runtime/context.js';

export async function getSituationSnapshot(runtime: CoreRuntime, asOf?: string): Promise<SituationSnapshot> {
  const targetAsOf = asOf ?? new Date().toISOString();
  const cfsi = await runtime.kernel.cfsiCompute({ as_of: targetAsOf });
  const dims = (cfsi.dims as Record<string, { value?: number | null; percentile?: number | null }>) ?? {};
  const missing = (cfsi.missing_dims as string[]) ?? [];
  const total = Object.keys(dims).length + missing.length;
  return {
    snapshot_id: `snap_${targetAsOf.slice(0, 10)}`,
    as_of: targetAsOf,
    data_version: '2.0.0',
    cfsi: typeof cfsi.cfsi === 'number' ? cfsi.cfsi : null,
    dims: Object.fromEntries(
      Object.entries(dims).map(([k, v]) => [k, typeof v?.percentile === 'number' ? v.percentile : null]),
    ),
    missing_dims: missing,
    coverage: { ratio: total > 0 ? Object.keys(dims).length / total : 0 },
    level: (cfsi.level as SituationSnapshot['level']) ?? 'low',
    computed_at: new Date().toISOString(),
  };
}

export async function computeSituationFocus(
  runtime: CoreRuntime,
  snapshotId: string,
  focus: Omit<SituationFocus, 'derived_from'>,
  asOf?: string,
): Promise<SituationFocus> {
  const targetAsOf = asOf ?? new Date().toISOString();
  await runtime.kernel.signalCompute({ as_of: targetAsOf });
  return { ...focus, derived_from: snapshotId };
}

export async function getSituationOverview(
  runtime: CoreRuntime,
  asOf?: string,
): Promise<Record<string, unknown>> {
  const targetAsOf = asOf ?? new Date().toISOString();
  const [cfsi, signal, health] = await Promise.all([
    runtime.kernel.cfsiCompute({ as_of: targetAsOf }).catch(() => null),
    runtime.kernel.signalCompute({ as_of: targetAsOf }).catch(() => null),
    runtime.collector.sourcesHealth().catch(() => ({ entries: [] })),
  ]);
  const pendingInbox = runtime.inbox.list().filter((p) => p.status === 'candidate').length;
  return {
    as_of: targetAsOf,
    cfsi,
    signal,
    todos: [
      ...(pendingInbox > 0 ? [{ kind: 'inbox', count: pendingInbox, label: '待审提案' }] : []),
      ...(Array.isArray(health.entries)
        ? health.entries
            .filter((e) => e.state !== 'reachable')
            .slice(0, 3)
            .map((e) => ({ kind: 'source', id: e.source_id, label: `采集异常: ${String(e.source_id)}` }))
        : []),
    ],
  };
}

export async function getSeriesCatalog(runtime: CoreRuntime): Promise<Record<string, unknown>> {
  return await runtime.kernel.dbQuery({ view: 'series_catalog', limit: 500 });
}
