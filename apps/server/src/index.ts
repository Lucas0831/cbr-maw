import fs from 'node:fs';
import path from 'node:path';
import { serve } from '@hono/node-server';
import { createCbrApp } from './app.js';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const envFile = path.join(REPO_ROOT, '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split('\n')) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim();
  }
}

const DATA_HOME = process.env.CBR_DATA_HOME || path.join(REPO_ROOT, '.local-workspace');
const { app, shutdown } = createCbrApp({ repoRoot: REPO_ROOT, dataHome: DATA_HOME });

const port = Number(process.env.CBR_SERVER_PORT || 3847);
serve({ fetch: app.fetch, port, hostname: '127.0.0.1' }, () => {
  console.log(`[cbr-server] listening on http://127.0.0.1:${port}`);
});

process.on('SIGINT', async () => {
  await shutdown();
  process.exit(0);
});
process.on('SIGTERM', async () => {
  await shutdown();
  process.exit(0);
});
