import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('manager', {
  scan: (home?: string, projects?: string[]) => ipcRenderer.invoke('manager:scan', home ?? null, projects ?? []),
  read: (path: string) => ipcRenderer.invoke('manager:read', path),
  write: (path: string, text: string, expectedHash: string) => ipcRenderer.invoke('manager:write', path, text, expectedHash),
  create: (path: string, text: string) => ipcRenderer.invoke('manager:create', path, text),
  backups: (path: string) => ipcRenderer.invoke('manager:backups', path),
  restore: (path: string, backup: string) => ipcRenderer.invoke('manager:restore', path, backup),
});
