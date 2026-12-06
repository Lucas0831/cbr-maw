import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  COLLECTOR_RPC_SCHEMAS,
  CONTRACT_VERSION,
  KERNEL_RPC_SCHEMAS,
  TOOL_NAMES,
} from '../packages/contracts/dist/index.js';
import { z } from '../packages/contracts/node_modules/zod/index.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const errors = [];

// 1. Version parity: contracts/VERSION vs CONTRACT_VERSION
const contractVersionFile = fs.readFileSync(path.join(ROOT, 'contracts/VERSION'), 'utf8').trim();
if (contractVersionFile !== CONTRACT_VERSION) {
  errors.push(
    `Version mismatch: contracts/VERSION=${contractVersionFile} vs TS CONTRACT_VERSION=${CONTRACT_VERSION}`,
  );
}

// 2. Tools parity: tools.json vs TS TOOL_NAMES vs Rust tools/mod.rs
const toolsJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'contracts/tools/tools.json'), 'utf8'));
const expectedTools = toolsJson.tools.map((t) => t.tool).sort();
const tsTools = [...TOOL_NAMES].sort();
if (JSON.stringify(expectedTools) !== JSON.stringify(tsTools)) {
  errors.push(`TOOL_NAMES drift: tools.json=${expectedTools.join(',')} vs TS=${tsTools.join(',')}`);
}
const rustMod = fs.readFileSync(path.join(ROOT, 'services/kernel/src/tools/mod.rs'), 'utf8');
const missingInRust = expectedTools.filter((t) => !rustMod.includes(`"${t}"`));
if (missingInRust.length > 0) {
  errors.push(`Missing tools in Rust services/kernel/src/tools/mod.rs: ${missingInRust.join(', ')}`);
}

// 3. Generated JSON Schema parity (Zod v4 z.toJSONSchema())
const genDir = path.join(ROOT, 'contracts/generated');
for (const [group, map] of [
  ['kernel', KERNEL_RPC_SCHEMAS],
  ['collector', COLLECTOR_RPC_SCHEMAS],
]) {
  for (const [method, entry] of Object.entries(map)) {
    const file = path.join(genDir, `${group}.${method}.params.schema.json`);
    if (!fs.existsSync(file)) {
      errors.push(`Missing generated schema: ${path.relative(ROOT, file)} (run pnpm contracts:sync)`);
      continue;
    }
    const disk = JSON.parse(fs.readFileSync(file, 'utf8'));
    const fresh = z.toJSONSchema(entry.params);
    if (JSON.stringify(disk) !== JSON.stringify(fresh)) {
      errors.push(`Schema drift in ${path.relative(ROOT, file)} (run pnpm contracts:sync)`);
    }
  }
}

if (errors.length > 0) {
  console.error('Contract verification failed:');
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}

console.log(
  `Contract parity verified: v${CONTRACT_VERSION}, ${expectedTools.length} tools, ${
    Object.keys(KERNEL_RPC_SCHEMAS).length + Object.keys(COLLECTOR_RPC_SCHEMAS).length
  } Zod JSON Schemas.`,
);
