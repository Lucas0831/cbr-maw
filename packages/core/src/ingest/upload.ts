import fs from 'node:fs';
import path from 'node:path';
import type { CoreRuntime } from '../runtime/context.js';
import { handleDroppedFile } from './file-drop.js';

const uploadCache = new Map<string, string>();
const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;

function safeName(name: string): string {
  return path.basename(name).replace(/[^a-zA-Z0-9._-]/g, '_') || 'upload.bin';
}

export async function saveUploadedBytes(
  runtime: CoreRuntime,
  input: { name: string; bytes: Uint8Array },
): Promise<{ path: string; size: number }> {
  const dir = path.join(runtime.dataHome, 'inbox');
  fs.mkdirSync(dir, { recursive: true });
  const target = path.join(dir, `${Date.now()}_${safeName(input.name)}`);
  fs.writeFileSync(target, input.bytes);
  return { path: target, size: input.bytes.byteLength };
}

export async function commitUploadToKernel(
  runtime: CoreRuntime,
  input: { filePath: string; declaredSource?: string; asOf?: string },
): Promise<Record<string, unknown>> {
  return await runtime.collector.inboxIngest({
    path: input.filePath,
    declared_source: input.declaredSource,
    as_of: input.asOf,
  });
}

export async function dropUploadToKernel(
  runtime: CoreRuntime,
  input: { name: string; bytes: Uint8Array; asOf?: string },
) {
  return await handleDroppedFile({
    fileName: safeName(input.name),
    buffer: Buffer.from(input.bytes),
    dataHome: runtime.dataHome,
    collector: runtime.collector.raw,
    kernel: runtime.kernel.raw,
    asOf: input.asOf,
  });
}

export async function previewUploadToKernel(
  runtime: CoreRuntime,
  input: { name: string; bytes: Uint8Array; asOf?: string },
) {
  if (input.bytes.byteLength > MAX_UPLOAD_BYTES) {
    return { ok: false, error: '文件超过 50MB 上限' };
  }
  const inboxDir = path.join(runtime.dataHome, 'inbox');
  fs.mkdirSync(inboxDir, { recursive: true });
  const savedPath = path.join(inboxDir, `${Date.now()}_${safeName(input.name)}`);
  fs.writeFileSync(savedPath, input.bytes);
  try {
    const res = await runtime.collector.raw.request<{
      accepted?: Array<{
        file: string;
        series_id: string;
        rows: number;
        release_time_rule: string;
        intermediate_path?: string;
        mapping_basis?: string;
      }>;
      rejected?: Array<{ file?: string; reason: string }>;
    }>('inbox.ingest', { path: savedPath, as_of: input.asOf }, 120_000);
    uploadCache.set(savedPath, input.name);
    return {
      ok: true,
      upload_id: savedPath,
      file_name: input.name,
      accepted: res?.accepted ?? [],
      rejected: res?.rejected ?? [],
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function commitPreviewedUpload(
  runtime: CoreRuntime,
  input: { upload_id: string; overrides?: Record<string, string>; as_of?: string },
) {
  if (!input.upload_id || !uploadCache.has(input.upload_id)) {
    return { ok: false, error: '上传会话已失效，请重新选择文件' };
  }
  try {
    const res = await runtime.collector.raw.request<{
      batch_id?: string;
      accepted?: Array<{ series_id: string; rows: number; intermediate_path?: string }>;
      rejected?: Array<{ reason: string }>;
    }>(
      'inbox.ingest',
      { path: input.upload_id, as_of: input.as_of, overrides: input.overrides ?? {} },
      180_000,
    );
    const persisted: Array<{ series_id: string; db_rows: number }> = [];
    const failures: Array<{ series_id: string; reason: string }> = [];
    for (const item of res?.accepted ?? []) {
      if (!item.intermediate_path) {
        failures.push({ series_id: item.series_id, reason: '未返回中间文件路径' });
        continue;
      }
      try {
        const out = await runtime.pipeline.ingestFile({
          source: `upload:${uploadCache.get(input.upload_id)}`,
          filePath: item.intermediate_path,
          idempotencyKey: `commit_${res?.batch_id ?? Date.now()}_${item.series_id}`,
          timeoutMs: 180_000,
        });
        persisted.push({ series_id: item.series_id, db_rows: out.rows });
      } catch (err) {
        failures.push({
          series_id: item.series_id,
          reason: err instanceof Error ? err.message : String(err),
        });
      }
    }
    uploadCache.delete(input.upload_id);
    return {
      ok: persisted.length > 0,
      persisted,
      failures,
      rejected: res?.rejected ?? [],
      rows: persisted.reduce((s, p) => s + p.db_rows, 0),
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
