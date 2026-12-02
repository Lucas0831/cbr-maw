import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('cbrDesktop', {
  platform: process.platform,
  minimize: () => ipcRenderer.invoke('cbr:window:minimize'),
  maximize: () => ipcRenderer.invoke('cbr:window:maximize'),
  close: () => ipcRenderer.invoke('cbr:window:close'),
  hasKey: () => ipcRenderer.invoke('cbr:secrets:hasKey'),
});
