/**
 * 业务传输层（harness-redesign §4 / D12）。
 *
 * - **桌面端**：渲染层经 `window.cbrBridge` 与 utilityProcess 的 `MessagePort`
 *   直连，所有 `/api` 请求与响应都不经过 Main 进程；
 * - **浏览器 / 纯开发态**（无 `cbrBridge`）：回退到同源 `fetch`（Vite 代理到本地服务端）。
 *
 * 两条路径对上层暴露同一套接口，`lib/api.ts` 无需关心运行宿主。
 */

export interface TransportRequest {
  method: string;
  path: string;
  body?: FormData | string;
}

export interface TransportResponse {
  status: number;
  text: string;
}

export interface Transport {
  request(req: TransportRequest, signal?: AbortSignal): Promise<TransportResponse>;
  /** 流式请求：逐块回调原始文本，结束返回 HTTP 状态码。 */
  stream(
    req: TransportRequest,
    signal: AbortSignal | undefined,
    onChunk: (text: string) => void,
  ): Promise<number>;
}

interface CbrBridge {
  ready(): boolean;
  send(
    input: { method: string; path: string; body?: FormData | string; key?: string },
    onCancel: (cancel: () => void) => void,
  ): Promise<{ status: number; text: string }>;
  stream(
    input: { method: string; path: string; body?: FormData | string; key?: string },
    onCancel: (cancel: () => void) => void,
    onChunk: (text: string) => void,
  ): Promise<number>;
  cancel(key: string): void;
}

declare global {
  interface Window {
    cbrBridge?: CbrBridge;
  }
}

function getBridge(): CbrBridge | undefined {
  return typeof window !== 'undefined' && window.cbrBridge && window.cbrBridge.ready()
    ? window.cbrBridge
    : undefined;
}

let keySeq = 0;
function nextKey(): string {
  keySeq += 1;
  return `cbr_${keySeq}_${Math.random().toString(36).slice(2, 8)}`;
}

/** 同源 fetch 传输（浏览器与无桥的开发态）。 */
const httpTransport: Transport = {
  async request(req, signal) {
    const res = await fetch(req.path, {
      method: req.method,
      body: req.body as BodyInit | undefined,
      signal,
      headers: typeof req.body === 'string' ? { 'Content-Type': 'application/json' } : undefined,
    });
    return { status: res.status, text: await res.text() };
  },
  async stream(req, signal, onChunk) {
    const res = await fetch(req.path, {
      method: 'POST',
      body: req.body as BodyInit | undefined,
      signal,
      headers: typeof req.body === 'string' ? { 'Content-Type': 'application/json' } : undefined,
    });
    if (!res.body) throw new Error('无法建立流式连接');
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        onChunk(decoder.decode(value, { stream: true }));
      }
    } finally {
      reader.releaseLock();
    }
    return res.status;
  },
};

/** MessagePort 桥传输（桌面端）。 */
const bridgeTransport: Transport = {
  async request(req, signal) {
    const bridge = getBridge();
    if (!bridge) return httpTransport.request(req, signal);
    const key = nextKey();
    const onAbort = () => bridge.cancel(key);
    if (signal) {
      if (signal.aborted) onAbort();
      else signal.addEventListener('abort', onAbort, { once: true });
    }
    try {
      return await bridge.send({ method: req.method, path: req.path, body: req.body, key }, () => undefined);
    } finally {
      signal?.removeEventListener('abort', onAbort);
    }
  },
  async stream(req, signal, onChunk) {
    const bridge = getBridge();
    if (!bridge) return httpTransport.stream(req, signal, onChunk);
    const key = nextKey();
    const onAbort = () => bridge.cancel(key);
    if (signal) {
      if (signal.aborted) onAbort();
      else signal.addEventListener('abort', onAbort, { once: true });
    }
    try {
      return await bridge.stream(
        { method: req.method, path: req.path, body: req.body, key },
        () => undefined,
        onChunk,
      );
    } finally {
      signal?.removeEventListener('abort', onAbort);
    }
  },
};

/** 当前宿主的传输实现。 */
export function resolveTransport(): Transport {
  return getBridge() ? bridgeTransport : httpTransport;
}
