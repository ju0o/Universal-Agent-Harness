import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('manager', {
  scan: (home?: string, projects?: string[]) => ipcRenderer.invoke('manager:scan', home ?? null, projects ?? []),
});
