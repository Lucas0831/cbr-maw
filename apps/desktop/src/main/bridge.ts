import path from 'node:path';
import type { SecretStore } from '@cbr-maw/core';
import type { UtilityProcess } from 'electron';
import { MessageChannelMain, type MessagePortMain, Notification, utilityProcess } from 'electron';
import { createSecretServer, fromNodePort, type SecretServer } from '../shared/bridge.js';

/**
 * Main 侧的 utilityProcess 守护与端口分发（harness-redesign §4 / D12）。
 *
 * Main **不碰业务逻辑**：只负责
 * 1. 拉起 utilityProcess（唯一业务与编排中心）；
 * 2. 建立两条 `MessageChannelMain`，把密钥端口留给自己（代理 `safeStorage`），
 *    把业务端口经 `webContents.mainFrame.send` 交给 Renderer；
 * 3. 转发系统通知与优雅退出。
 *
 * 业务数据流（/api 请求与响应）完全在 Renderer ↔ utilityProcess 的 MessagePort 上，
 * 不经过 Main。
 */

export interface DesktopBridge {
  /** 交给渲染层的业务端口。 */
  readonly rendererPort: MessagePortMain;
  readonly utility: UtilityProcess;
  shutdown(): Promise<void>;
}

export interface DesktopBridgeOptions {
  repoRoot: string;
  dataHome: string;
  secrets: SecretStore;
  /** 点击系统通知时把主窗口带到前台。 */
  onActivate?: () => void;
}

/** utilityProcess 优雅退出的等待上限，超时后强杀，避免卡住主进程退出。 */
const SHUTDOWN_GRACE_MS = 5_000;

export function startDesktopBridge(opts: DesktopBridgeOptions): DesktopBridge {
  const utilityEntry = path.join(import.meta.dirname, '../utility/index.mjs');

  const secretChannel = new MessageChannelMain();
  const businessChannel = new MessageChannelMain();

  const utility = utilityProcess.fork(utilityEntry, [], {
    env: {
      ...process.env,
      CBR_REPO_ROOT: opts.repoRoot,
      CBR_DATA_HOME: opts.dataHome,
    },
    stdio: 'ignore',
  });

  // 密钥通道留在 Main：safeStorage 只在 Main 进程可用，utilityProcess 经此代理。
  const secretServer: SecretServer = createSecretServer(fromNodePort(secretChannel.port2), opts.secrets);

  const activate = opts.onActivate;
  let shuttingDown = false;

  utility.on('message', (message: unknown) => {
    const msg = message as { kind?: string; title?: string; body?: string } | null;
    if (msg?.kind === 'notify') showNotification(msg, activate);
  });

  utility.on('error', (type, location, report) => {
    console.error(`[cbr] utilityProcess 致命错误（${type} @ ${location}）：\n${report}`);
  });

  // 把两条端口交给 utilityProcess：ports[0] 密钥、ports[1] 业务。
  utility.postMessage({ kind: 'hello' }, [secretChannel.port1, businessChannel.port1]);

  const shutdown = async (): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    utility.postMessage({ kind: 'shutdown' });
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        utility.kill();
        resolve();
      }, SHUTDOWN_GRACE_MS);
      utility.once('exit', () => {
        clearTimeout(timer);
        resolve();
      });
    });
    secretServer.close();
  };

  return {
    rendererPort: businessChannel.port2,
    utility,
    shutdown,
  };
}

/** 系统通知只能由 Main 弹出；不可用时静默降级，不影响业务链路。 */
function showNotification(msg: { title?: string; body?: string }, activate?: () => void) {
  try {
    const notification = new Notification({
      title: msg.title ?? 'CBR-MAW',
      body: msg.body ?? '',
    });
    if (activate) notification.on('click', activate);
    notification.show();
  } catch {
    /* 通知能力不可用时不阻断业务。 */
  }
}
