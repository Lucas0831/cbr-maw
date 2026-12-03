import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('cbrDesktop', {
  platform: process.platform,
  minimize: () => ipcRenderer.invoke('cbr:window:minimize'),
  maximize: () => ipcRenderer.invoke('cbr:window:maximize'),
  close: () => ipcRenderer.invoke('cbr:window:close'),
  hasKey: () => ipcRenderer.invoke('cbr:secrets:hasKey'),
});

// 原生菜单动作转成普通 DOM 事件，渲染层用 addEventListener 订阅即可。
ipcRenderer.on('cbr:menu', (_event, action: string) => {
  window.dispatchEvent(new CustomEvent('cbr:menu', { detail: action }));
});
