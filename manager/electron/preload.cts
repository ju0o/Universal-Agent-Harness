// CommonJS preload (sandboxed preloads cannot use ESM import).
// Only exposes the manager bridge; no direct Node access in the renderer.
const { contextBridge, ipcRenderer, clipboard } = require('electron');

contextBridge.exposeInMainWorld('manager', {
  scan: (home?: string, projects?: string[], provider?: string, codexHome?: string, targetId?: string) => ipcRenderer.invoke('manager:scan', home ?? null, projects ?? [], provider ?? null, codexHome ?? null, targetId ?? null),
  targets: () => ipcRenderer.invoke('manager:targets'),
  addSshHost: (alias: string, label?: string) => ipcRenderer.invoke('manager:add-ssh-host', alias, label ?? ''),
  checkSshHost: (id: string) => ipcRenderer.invoke('manager:check-ssh-host', id),
  removeSshHost: (id: string) => ipcRenderer.invoke('manager:remove-ssh-host', id),
  pickProjectDirectory: () => ipcRenderer.invoke('manager:pick-project-directory'),
  wslDistributions: () => ipcRenderer.invoke('manager:wsl-distributions'),
  registerWslHome: (distribution: string, homePath?: string) => ipcRenderer.invoke('manager:register-wsl-home', distribution, homePath ?? null),
  unregisterWslHome: (id: string) => ipcRenderer.invoke('manager:unregister-wsl-home', id),
  codexProfiles: (targetId?: string) => ipcRenderer.invoke('manager:codex-profiles', targetId ?? null),
  registerCodexProfile: (name?: string, targetId?: string, path?: string) => ipcRenderer.invoke('manager:register-codex-profile', name ?? '', targetId ?? null, path ?? null),
  unregisterCodexProfile: (id: string, targetId?: string) => ipcRenderer.invoke('manager:unregister-codex-profile', id, targetId ?? null),
  read: (path: string) => ipcRenderer.invoke('manager:read', path),
  write: (path: string, text: string, expectedHash: string) => ipcRenderer.invoke('manager:write', path, text, expectedHash),
  create: (path: string, text: string) => ipcRenderer.invoke('manager:create', path, text),
  delete: (path: string, expectedHash: string) => ipcRenderer.invoke('manager:delete', path, expectedHash),
  backups: (path: string) => ipcRenderer.invoke('manager:backups', path),
  restore: (path: string, backup: string, expectedHash?: string) => ipcRenderer.invoke('manager:restore', path, backup, expectedHash),
  layers: (home?: string, project?: string, targetId?: string) => ipcRenderer.invoke('manager:layers', home ?? null, project ?? null, targetId ?? null),
  advisorRun: (input: unknown) => ipcRenderer.invoke('manager:advisor-run', input),
  advisorCancel: (runId: string) => ipcRenderer.invoke('manager:advisor-cancel', runId),
  advisorImport: (input: unknown) => ipcRenderer.invoke('manager:advisor-import', input),
  advisorHistory: () => ipcRenderer.invoke('manager:advisor-history'),
  advisorCopy: (text: string) => clipboard.writeText(String(text)),
  advisorDraft: (input: unknown) => ipcRenderer.invoke('manager:advisor-draft', input),
  improvementHistory: () => ipcRenderer.invoke('manager:improvement-history'),
  improvementSave: (input: unknown) => ipcRenderer.invoke('manager:improvement-save', input),
});
