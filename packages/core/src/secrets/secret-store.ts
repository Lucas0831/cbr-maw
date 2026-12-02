import fs from 'node:fs';
import path from 'node:path';

export interface SecretStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
}

export function maskSecret(val: string | null | undefined): string | null {
  if (!val || val.trim().length === 0) return null;
  const s = val.trim();
  if (s.length <= 8) return '****';
  return `${s.slice(0, 3)}****${s.slice(-4)}`;
}

/**
 * 分层密钥存储（Web 优先期）：process.env > <dataHome>/secrets/runtime.json (0600)。
 * Phase 2 Electron 桌面端将注入基于 electron.safeStorage 的实现。
 */
export class FileSecretStore implements SecretStore {
  private readonly filePath: string;

  constructor(dataHome: string) {
    this.filePath = path.join(dataHome, 'secrets', 'runtime.json');
  }

  private readRuntimeMap(): Record<string, string> {
    try {
      if (!fs.existsSync(this.filePath)) return {};
      return JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as Record<string, string>;
    } catch {
      return {};
    }
  }

  async get(key: string): Promise<string | null> {
    const envVal = process.env[key];
    if (envVal && envVal.trim().length > 0) return envVal.trim();
    const map = this.readRuntimeMap();
    return map[key] && map[key].trim().length > 0 ? map[key].trim() : null;
  }

  async set(key: string, value: string): Promise<void> {
    const dir = path.dirname(this.filePath);
    fs.mkdirSync(dir, { recursive: true });
    const map = this.readRuntimeMap();
    map[key] = value.trim();
    fs.writeFileSync(this.filePath, JSON.stringify(map, null, 2) + '\n', { mode: 0o600 });
  }

  async delete(key: string): Promise<void> {
    const map = this.readRuntimeMap();
    delete map[key];
    if (fs.existsSync(this.filePath)) {
      fs.writeFileSync(this.filePath, JSON.stringify(map, null, 2) + '\n', { mode: 0o600 });
    }
  }
}
