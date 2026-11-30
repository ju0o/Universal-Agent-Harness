// Harness Manager shell. Compact window, IPC scan bridge, headless smoke test.
// No model calls, no hook execution, no writes — ever.
import { app, BrowserWindow, dialog, ipcMain } from 'electron';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';
import { scanClaude, scanSettingsLayers } from './scan.js';
import { scanCodex, scanOpencode } from './providers.js';
import { shotTour, uiTest } from './shots.js';
import { readManaged, writeManaged, createManaged, listBackups, restoreBackup } from './files.js';
import { buildPolicy, checkEdit, checkCreate, type EditPolicy } from './policy.js';
import { currentProviderConfigHome } from './environment.js';
import { discoverCodexProfiles, readCodexProfileRegistry, registerCodexProfile, unregisterCodexProfile } from './profiles.js';

const here = dirname(fileURLToPath(import.meta.url));

// Path allowlist from the latest scan. Reads/writes/creates/restores are
// refused unless the path was discovered as an editable official file/dir.
let policy: EditPolicy = { files: new Set(), dirs: new Set() };
function gateEdit(path: string) {
  const c = checkEdit(String(path), policy);
  if (!c.ok) throw new Error(c.reason);
}
function gateCreate(path: string) {
  const c = checkCreate(String(path), policy);
  if (!c.ok) throw new Error(c.reason);
}

function codexProfileRegistryPath() { return join(app.getPath('userData'), 'codex-profiles.json'); }
function codexProfiles() {
  return discoverCodexProfiles({ home: homedir(), platform: process.platform, env: process.env, registered: readCodexProfileRegistry(codexProfileRegistryPath()) });
}

ipcMain.handle('manager:codex-profiles', () => codexProfiles());
ipcMain.handle('manager:register-codex-profile', async (_e, name?: string) => {
  const picked = await dialog.showOpenDialog({ title: 'Codex home 폴더 선택', defaultPath: homedir(), properties: ['openDirectory'] });
  if (!picked.canceled && picked.filePaths[0]) registerCodexProfile(codexProfileRegistryPath(), picked.filePaths[0], process.platform, name);
  return codexProfiles();
});
ipcMain.handle('manager:unregister-codex-profile', (_e, profileId: string) => {
  unregisterCodexProfile(codexProfileRegistryPath(), String(profileId), process.platform);
  return codexProfiles();
});

ipcMain.handle('manager:scan', (_e, home: string | null, projects: string[], provider?: string, codexHome?: string | null) => {
  const h = home ?? homedir();
  const ps = Array.isArray(projects) ? projects : [];
  const selected = provider === 'codex' && codexHome ? codexProfiles().find((p) => p.path === codexHome)?.path : undefined;
  const claudeHome = currentProviderConfigHome('claude', h).path;
  const codexRoot = selected ?? currentProviderConfigHome('codex', h).path;
  const opencodeHome = currentProviderConfigHome('opencode', h).path;
  const r = provider === 'codex' ? scanCodex(h, ps, codexRoot) : provider === 'opencode' ? scanOpencode(h, ps, opencodeHome) : scanClaude(h, ps, claudeHome);
  policy = buildPolicy(r);
  return r;
});
ipcMain.handle('manager:layers', (_e, home: string | null, project: string | null) => {
  const h = home ?? homedir();
  return scanSettingsLayers(h, project ?? undefined, currentProviderConfigHome('claude', h).path);
},
);
ipcMain.handle('manager:read', (_e, path: string) => { gateEdit(path); return readManaged(String(path)); });
ipcMain.handle('manager:write', (_e, path: string, text: string, expectedHash: string) => {
  gateEdit(path);
  return writeManaged(String(path), String(text), String(expectedHash));
});
ipcMain.handle('manager:create', (_e, path: string, text: string) => {
  gateCreate(path);
  return createManaged(String(path), String(text));
});
ipcMain.handle('manager:backups', (_e, path: string) => { gateEdit(path); return listBackups(String(path)); });
ipcMain.handle('manager:restore', (_e, path: string, backup: string, expectedHash: string | undefined) => {
  gateEdit(path);
  return restoreBackup(String(path), String(backup), expectedHash === undefined ? undefined : String(expectedHash));
});

function smoke() {
  // electron . --scan-test [--provider <id>] [--project-dir <path> ...] -> scan JSON on stdout, exit.
  const args = process.argv.slice(1);
  const projects: string[] = [];
  let provider = 'claude';
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--project-dir' && args[i + 1]) projects.push(args[++i]);
    else if (args[i] === '--provider' && args[i + 1]) provider = args[++i];
  }
  try {
    const home = homedir();
    const r = provider === 'codex' ? scanCodex(home, projects, currentProviderConfigHome('codex', home).path)
      : provider === 'opencode' ? scanOpencode(home, projects, currentProviderConfigHome('opencode', home).path)
        : scanClaude(home, projects, currentProviderConfigHome('claude', home).path);
    console.log(JSON.stringify(r));
    process.exit(0);
  } catch (e) {
    console.error(JSON.stringify({ error: String(e).slice(0, 500) }));
    process.exit(1);
  }
}

async function createWindow(headless = false) {
  const win = new BrowserWindow({
    width: 430,
    height: 760,
    minWidth: 390,
    maxWidth: 440,
    show: !headless,
    backgroundColor: '#0e0e11',
    title: 'Harness Manager',
    autoHideMenuBar: true,
    webPreferences: { preload: join(here, 'preload.cjs') },
  });
  await win.loadFile(join(here, '..', '..', 'dist-ui', 'index.html'));
  return win;
}

async function smokeGui() {  // Creates a hidden window and loads the built renderer.
  // Verifies the full main path (window + preload + loadFile). React runtime
  // rendering itself needs a human visual check.
  try {
    await app.whenReady();
    const win = await createWindow(true);
    await new Promise((r) => setTimeout(r, 2500));
    const url = win.webContents.getURL();
    console.log(JSON.stringify({ gui: 'loaded', url }));
    process.exit(url.endsWith('index.html') ? 0 : 1);
  } catch (e) {
    console.error(JSON.stringify({ gui: 'failed', error: String(e).slice(0, 500) }));
    process.exit(1);
  }
}

if (process.argv.includes('--scan-test')) {
  smoke();
} else if (process.argv.includes('--smoke-gui')) {
  smokeGui();
} else if (process.argv.includes('--shots')) {
  const i = process.argv.indexOf('--shots');
  const ai = process.argv[i + 2] ?? 'ai-claude';
  shotTour(process.argv[i + 1] ?? join(here, '..', 'shots'), ai).then(
    () => process.exit(0),
    (e) => { console.error(JSON.stringify({ shots: 'failed', error: String(e).slice(0, 500) })); process.exit(1); },
  );
} else if (process.argv.includes('--uitest')) {
  const i = process.argv.indexOf('--uitest');
  uiTest(process.argv[i + 1], process.argv[i + 2] ?? join(here, '..', 'uitest-out')).then(
    (rep) => { console.log(JSON.stringify(rep)); process.exit(rep.pass ? 0 : 1); },
    (e) => { console.error(JSON.stringify({ uitest: 'failed', error: String(e).slice(0, 500) })); process.exit(1); },
  );
} else if (process.argv.includes('--idle-hold')) {
  // Hidden window that stays alive for resource measurement (no foreground steal).
  app.whenReady().then(() => createWindow(true));
  app.on('window-all-closed', () => {});
} else {
  app.whenReady().then(() => createWindow(false));
  app.on('window-all-closed', () => app.quit());
}
