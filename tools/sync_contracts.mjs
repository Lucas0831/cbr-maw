import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { COLLECTOR_RPC_SCHEMAS, KERNEL_RPC_SCHEMAS } from '../packages/contracts/dist/sidecar.js';
import { z } from '../packages/contracts/node_modules/zod/index.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = path.join(ROOT, 'contracts', 'generated');
fs.mkdirSync(OUT_DIR, { recursive: true });

let count = 0;
for (const [method, entry] of Object.entries(KERNEL_RPC_SCHEMAS)) {
  const safeName = `kernel.${method}.params.schema.json`;
  const jsonSchema = z.toJSONSchema(entry.params);
  fs.writeFileSync(path.join(OUT_DIR, safeName), `${JSON.stringify(jsonSchema, null, 2)}\n`, 'utf8');
  count += 1;
}
for (const [method, entry] of Object.entries(COLLECTOR_RPC_SCHEMAS)) {
  const safeName = `collector.${method}.params.schema.json`;
  const jsonSchema = z.toJSONSchema(entry.params);
  fs.writeFileSync(path.join(OUT_DIR, safeName), `${JSON.stringify(jsonSchema, null, 2)}\n`, 'utf8');
  count += 1;
}

console.log(`Synced ${count} JSON Schemas from Zod v4 to contracts/generated/`);
