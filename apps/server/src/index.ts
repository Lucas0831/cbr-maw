import fs from 'node:fs';
import path from 'node:path';
import { resolveDataHome } from '@cbr-maw/core';
import { serve } from '@hono/node-server';
import { createCbrApp } from './app.js';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const envFile = path.join(REPO_ROOT, '.env');
if (fs.existsSync(envFile)) {
  // 逐行 strip CR：Windows/跨平台编辑过的 .env 常带 CRLF，`(.*)$` 不匹配结尾 \r，
  // 会导致 `KEY=value\r` 整行被丢弃（曾使 TYPESAFE_API_KEY 等 3 个键静默丢失）。
  for (const rawLine of fs.readFileSync(envFile, 'utf8').split('\n')) {
    const line = rawLine.replace(/\r$/, '');
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim();
  }
}

// 数据根：CBR_DATA_HOME > ~/.cbr。仓库内的 .local-workspace 只作为开发默认。
const DATA_HOME = resolveDataHome(
  process.env.CBR_DATA_HOME ||
    (process.env.NODE_ENV === 'production' ? undefined : path.join(REPO_ROOT, '.local-workspace')),
);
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
