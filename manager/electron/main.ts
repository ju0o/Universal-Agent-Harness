// Harness Manager shell. Compact window, IPC scan bridge, headless smoke test.
// No model calls, no hook execution, no writes — ever.
import { app, BrowserWindow, ipcMain } from 'electron';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';
import { scanClaude } from './scan.js';
import { readManaged, writeManaged, createManaged, listBackups, restoreBackup } from './files.js';

const here = dirname(fileURLToPath(import.meta.url));

ipcMain.handle('manager:scan', (_e, home: string | null, projects: string[]) =>
  scanClaude(home ?? homedir(), Array.isArray(projects) ? projects : []),
);
ipcMain.handle('manager:read', (_e, path: string) => readManaged(String(path)));
ipcMain.handle('manager:write', (_e, path: string, text: string, expectedHash: string) =>
  writeManaged(String(path), String(text), String(expectedHash)),
);
ipcMain.handle('manager:create', (_e, path: string, text: string) => createManaged(String(path), String(text)));
ipcMain.handle('manager:backups', (_e, path: string) => listBackups(String(path)));
ipcMain.handle('manager:restore', (_e, path: string, backup: string) => restoreBackup(String(path), String(backup)));

function smoke() {
  // electron . --scan-test [--project-dir <path> ...]  -> scan JSON on stdout, exit.
  const args = process.argv.slice(1);
  const projects: string[] = [];
  for (let i = 0; i < args.length; i++) if (args[i] === '--project-dir' && args[i + 1]) projects.push(args[++i]);
  try {
    console.log(JSON.stringify(scanClaude(homedir(), projects)));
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
    webPreferences: { preload: join(here, 'preload.js') },
  });
  await win.loadFile(join(here, '..', 'dist-ui', 'index.html'));
  return win;
}

async function smokeGui() {
  // Creates a hidden window and loads the built renderer.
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
} else {
  app.whenReady().then(() => createWindow(false));
  app.on('window-all-closed', () => app.quit());
}
