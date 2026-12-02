import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * 单一数据根目录：`~/.cbr`（Windows `%USERPROFILE%\.cbr`）。
 *
 * 为什么不用 Electron `userData`：客户做尽调时会问"我的数据在哪"，
 * 一个能直接指出、能整目录拷走的路径，比"符合桌面惯例"更重要。
 *
 * 覆盖顺序：显式参数 > CBR_DATA_HOME 环境变量 > `~/.cbr`。
 */
export function resolveDataHome(explicit?: string): string {
  if (explicit && explicit.trim()) return path.resolve(explicit.trim());
  const env = process.env.CBR_DATA_HOME;
  if (env && env.trim()) return path.resolve(env.trim());
  return path.join(os.homedir(), '.cbr');
}

/** 扁平子目录：打开就懂，支持"拷走整个文件夹 = 完整迁移"。 */
export const DATA_SUBDIRS = [
  'workspace', // DuckDB 主库
  'demo', // 教程演示库（用完即删）
  'traces', // 每次研判的完整决策卡
  'inbox', // 用户拖拽/上传的原始文件
  'staging', // 落库前的规范化中间文件
  'state', // 监控状态、命中台账、配置
  'logs', // 运行日志
  'secrets', // 密钥（桌面端经 safeStorage 加密）
  'exports', // 案卷导出
] as const;

export type DataSubdir = (typeof DATA_SUBDIRS)[number];

/** 确保目录结构存在（幂等）。 */
export function ensureDataLayout(dataHome: string): string {
  fs.mkdirSync(dataHome, { recursive: true });
  for (const sub of DATA_SUBDIRS) {
    fs.mkdirSync(path.join(dataHome, sub), { recursive: true });
  }
  return dataHome;
}

/** 读取 JSON 状态文件；不存在或损坏时返回 fallback（不抛错，避免阻断启动）。 */
export function readJsonState<T>(file: string, fallback: T): T {
  try {
    if (!fs.existsSync(file)) return fallback;
    const raw = fs.readFileSync(file, 'utf8');
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

/**
 * 原子写 JSON：先写临时文件再 rename，避免断电/崩溃留下半截文件。
 * 监控状态与命中台账一旦损坏就需要人工介入，代价远高于这点开销。
 */
export function writeJsonState(file: string, value: unknown): void {
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, file);
}
