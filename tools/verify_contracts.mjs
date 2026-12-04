import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const toolsJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'contracts/tools/tools.json'), 'utf8'));
const expectedTools = toolsJson.tools.map((t) => t.tool).sort();

const contractsSrc = fs.readFileSync(path.join(ROOT, 'packages/contracts/src/index.ts'), 'utf8');
const rustMod = fs.readFileSync(path.join(ROOT, 'services/kernel/src/tools/mod.rs'), 'utf8');

const missingInTs = expectedTools.filter((t) => !contractsSrc.includes(`'${t}'`));
const missingInRust = expectedTools.filter((t) => !rustMod.includes(`"${t}"`));

if (missingInTs.length || missingInRust.length) {
  console.error('Contract drift detected!', { missingInTs, missingInRust });
  process.exit(1);
}
console.log(`Contract parity verified: ${expectedTools.length} tools match across tools.json, TS, and Rust.`);
