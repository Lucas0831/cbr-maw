import fs from 'node:fs';
import path from 'node:path';
import { SidecarSupervisor } from '../packages/core/dist/sidecar/supervisor.js';

const ROOT = '/home/xrak/Desktop/Shared/recently/CBR-MAW';
const DATA_HOME = path.join(ROOT, '.local-workspace');
const WS_DIR = path.join(DATA_HOME, 'workspace');
fs.mkdirSync(WS_DIR, { recursive: true });
const WS_DB = path.join(WS_DIR, 'cbr.duckdb');

const kernelBin = path.join(ROOT, 'build/bin/cbr-kernel');
if (!fs.existsSync(kernelBin)) {
  console.error('cbr-kernel binary not found at', kernelBin);
  process.exit(1);
}

const kernel = new SidecarSupervisor({
  name: 'kernel',
  binaryPath: kernelBin,
  args: ['--workspace', WS_DB, '--data-home', DATA_HOME, '--resource-home', ROOT],
  workspace: WS_DB,
  dataHome: DATA_HOME,
  resourceHome: ROOT,
});

async function main() {
  await kernel.ensureStarted();
  const seedObs = '/mnt/shared/recently/CBR/data/seed/pit_real_obs.jsonl';
  const rawObsPath = fs.existsSync(seedObs)
    ? seedObs
    : path.join(ROOT, 'data/campaigns/jpy-carry-2024/obs.jsonl');

  const DERIVED = new Set([
    'market.cn_bond.cgb_index',
    'market.cn_bond.term_spread',
    'market.fx.cnh_cny_gap',
    'market.global.cn_us_spread',
  ]);
  const filteredPath = path.join(DATA_HOME, 'seed_primary_obs.jsonl');
  const lines = fs.readFileSync(rawObsPath, 'utf8').split('\n').filter((l) => {
    if (!l.trim()) return false;
    const row = JSON.parse(l);
    return !DERIVED.has(row.series_id);
  });
  fs.writeFileSync(filteredPath, lines.join('\n') + '\n', 'utf8');

  console.log(`Ingesting ${lines.length} primary PIT observations...`);
  const ingestRes = await kernel.request('pit.ingest', {
    source: 'seed-real-pit',
    path: filteredPath,
    idempotency_key: 'seed_workspace_v1',
  }, 120000);
  console.log('pit.ingest:', JSON.stringify(ingestRes).slice(0, 220));

  for (const d of ['2024-08-05T18:00:00+08:00', '2022-03-16T18:00:00+08:00', '2020-03-19T18:00:00+08:00']) {
    const cfsi = await kernel.request('cfsi.compute', { as_of: d }, 30000);
    console.log(`cfsi.compute(${d.slice(0, 10)}):`, JSON.stringify(cfsi).slice(0, 160));
  }

  const info = await kernel.request('workspace.info', {});
  console.log('workspace.info:', JSON.stringify(info));
  await kernel.shutdown();
}

main().catch(async (err) => {
  console.error(err);
  await kernel.shutdown();
  process.exit(1);
});
