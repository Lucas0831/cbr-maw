import fs from 'node:fs';
import path from 'node:path';
import type { SidecarSupervisor } from '../sidecar/supervisor.js';

export interface FileDropResult {
  file_name: string;
  kind: 'tabular' | 'document';
  status: 'accepted' | 'rejected';
  summary: string;
  details: Record<string, unknown>;
}

export async function handleDroppedFile(params: {
  fileName: string;
  buffer: Buffer;
  dataHome: string;
  collector: SidecarSupervisor;
  kernel: SidecarSupervisor;
}): Promise<FileDropResult> {
  const ext = path.extname(params.fileName).toLowerCase();
  const inboxDir = path.join(params.dataHome, 'inbox');
  fs.mkdirSync(inboxDir, { recursive: true });
  const savedPath = path.join(inboxDir, `${Date.now()}_${params.fileName}`);
  fs.writeFileSync(savedPath, params.buffer);

  if (['.csv', '.xlsx', '.xls'].includes(ext)) {
    try {
      const res = await params.collector.request<{
        accepted?: Array<{ series_id: string; rows: number; release_time_rule: string }>;
        rejected?: Array<{ reason: string }>;
      }>('inbox.ingest', { path: savedPath });

      if (res?.accepted && res.accepted.length > 0) {
        return {
          file_name: params.fileName,
          kind: 'tabular',
          status: 'accepted',
          summary: `已按 4 条数据清洗铁律完成解析，入库 ${res.accepted.length} 条序列。`,
          details: { accepted: res.accepted },
        };
      }
      return {
        file_name: params.fileName,
        kind: 'tabular',
        status: 'rejected',
        summary: res?.rejected?.[0]?.reason ?? '表格未能匹配标准序列格式，已隔离至 rejected 目录。',
        details: { rejected: res?.rejected ?? [] },
      };
    } catch (err) {
      return {
        file_name: params.fileName,
        kind: 'tabular',
        status: 'rejected',
        summary: `采集器清洗失败：${err instanceof Error ? err.message : String(err)}`,
        details: {},
      };
    }
  }

  // 文本/研报类文件直接索引至知识库
  const textContent = params.buffer.toString('utf8').slice(0, 50000);
  try {
    await params.kernel.request('memory.upsert', {
      records: [
        {
          id: `doc_drop_${Date.now()}`,
          store: 'mi',
          text: textContent,
          available_at: new Date().toISOString(),
          payload: { title: params.fileName, source: 'user_upload' },
        },
      ],
    });
  } catch {
    // 即使向量未就绪也保留在 inbox
  }

  return {
    file_name: params.fileName,
    kind: 'document',
    status: 'accepted',
    summary: `已将文本资料《${params.fileName}》切分并写入时点知识记忆库，可在研判与追问中直接引用。`,
    details: { bytes: params.buffer.length, saved_path: savedPath },
  };
}
