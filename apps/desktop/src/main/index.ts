import path from 'node:path';
import fs from 'node:fs';
import { app, BrowserWindow, ipcMain, protocol } from 'electron';
import { createCbrApp } from '@cbr-maw/server';
import { SafeStorageSecretStore } from './secure-store.js';

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'cbr-app',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      corsEnabled: true,
    },
  },
]);

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
};

let mainWin: BrowserWindow | null = null;
let cbrApp: ReturnType<typeof createCbrApp> | null = null;

function resolveResourceRoot(): string {
  return app.isPackaged ? process.resourcesPath : path.resolve(import.meta.dirname, '../../../..');
}

function createWindow() {
  mainWin = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1100,
    minHeight: 700,
    titleBarStyle: 'hidden',
    titleBarOverlay: process.platform === 'win32' ? { color: '#101115', symbolColor: '#e8ecf2', height: 44 } : undefined,
    webPreferences: {
      preload: path.join(import.meta.dirname, '../preload/index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  if (process.env.CBR_DEV_URL) {
    mainWin.loadURL(process.env.CBR_DEV_URL);
  } else {
    mainWin.loadURL('cbr-app://local/');
  }
}

app.whenReady().then(() => {
  const resourceHome = resolveResourceRoot();
  const dataHome = path.join(app.getPath('userData'), 'cbr-maw-data');
  fs.mkdirSync(dataHome, { recursive: true });

  const secrets = new SafeStorageSecretStore(dataHome);
  cbrApp = createCbrApp({ repoRoot: resourceHome, dataHome, secretStore: secrets });

  const webDist = path.join(resourceHome, 'apps/web/dist');
  protocol.handle('cbr-app', async (request) => {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      return cbrApp!.app.fetch(request);
    }
    const rel = url.pathname === '/' ? 'index.html' : url.pathname.replace(/^\/+/, '');
    let filePath = path.join(webDist, rel);
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      filePath = path.join(webDist, 'index.html');
    }
    const ext = path.extname(filePath).toLowerCase();
    const buf = fs.readFileSync(filePath);
    return new Response(buf, {
      status: 200,
      headers: { 'Content-Type': MIME_TYPES[ext] ?? 'application/octet-stream' },
    });
  });

  ipcMain.handle('cbr:window:minimize', () => mainWin?.minimize());
  ipcMain.handle('cbr:window:maximize', () => {
    if (mainWin?.isMaximized()) mainWin.unmaximize();
    else mainWin?.maximize();
  });
  ipcMain.handle('cbr:window:close', () => mainWin?.close());
  ipcMain.handle('cbr:secrets:hasKey', async () => Boolean(await secrets.get('DEEPSEEK_API_KEY')));

  createWindow();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', async () => {
  await cbrApp?.shutdown();
});
