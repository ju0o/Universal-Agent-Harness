// Headless UI verification: drives the real renderer through DOM selectors,
// captures PNG screenshots, and (uitest) asserts the full edit/restore flow.
// Hidden window (show:false) so the user's foreground is never touched.
import { app, BrowserWindow } from 'electron';
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

async function boot(): Promise<BrowserWindow> {
  await app.whenReady();
  const win = new BrowserWindow({
    width: 430, height: 760, show: false, backgroundColor: '#0e0e11',
    webPreferences: { preload: join(here, 'preload.cjs') },
  });
  await win.loadFile(join(here, '..', '..', 'dist-ui', 'index.html'));
  return win;
}

async function shot(win: BrowserWindow, outDir: string, name: string) {
  mkdirSync(outDir, { recursive: true });
  const img = await win.capturePage();
  writeFileSync(join(outDir, `${name}.png`), img.toPNG());
}

function byId(testid: string): string {
  return `document.querySelector('[data-testid="' + CSS.escape(${JSON.stringify(testid)}) + '"]')`;
}

async function waitFor(win: BrowserWindow, testid: string, ms = 15000): Promise<void> {
  const t0 = Date.now();
  for (;;) {
    const found = await win.webContents.executeJavaScript(`!!(${byId(testid)})`);
    if (found) return;
    if (Date.now() - t0 > ms) throw new Error(`timeout waiting ${testid}`);
    await new Promise((r) => setTimeout(r, 250));
  }
}

async function click(win: BrowserWindow, testid: string) {
  await waitFor(win, testid);
  await win.webContents.executeJavaScript(`${byId(testid)}.click()`);
  await new Promise((r) => setTimeout(r, 1200));
}

async function text(win: BrowserWindow, testid: string): Promise<string> {
  await waitFor(win, testid);
  return win.webContents.executeJavaScript(`${byId(testid)}.innerText`);
}

/** Read-only tour on the real environment: select → function cards → item detail. */
export async function shotTour(outDir: string, aiTestId = 'ai-claude') {
  const win = await boot();
  try {
    await tourSteps(win, outDir, aiTestId);
  } catch (e) {
    await shot(win, outDir, 't99-error').catch(() => {});
    const ctx = await win.webContents.executeJavaScript(`({ hasItemDetail: !!document.querySelector('[data-testid="item-detail"]'), hasDetailMsg: !!document.querySelector('[data-testid="detail-msg"]'), msg: (document.querySelector('[data-testid="detail-msg"]')||{}).innerText || null, bodyLen: document.body.innerHTML.length })`).catch((er) => ({ dumpFailed: String(er).slice(0, 200) }));
    console.log(JSON.stringify({ shots: 'failed', error: String(e).slice(0, 300), ctx }));
    process.exit(1);
  }
  process.exit(0);
}

async function tourSteps(win: BrowserWindow, outDir: string, aiTestId: string) {
  const steps: string[] = [];
  await waitFor(win, aiTestId);
  await shot(win, outDir, '01-select');
  steps.push('select');
  await click(win, aiTestId);
  await waitFor(win, 'cli-status');
  await shot(win, outDir, '02-home');
  steps.push('home');
  await click(win, 'btn-user-funcs');
  await waitFor(win, 'func-memory');
  await shot(win, outDir, '03-funcs');
  steps.push('funcs');
  await click(win, 'func-skills');
  await waitFor(win, 'funcitem-sk-0', 20000);
  await shot(win, outDir, '04-skills');
  steps.push('skills');
  await click(win, 'funcitem-sk-0');
  await waitFor(win, 'skill-method', 20000);
  await shot(win, outDir, '05-skill-detail');
  steps.push('skill-detail');
  await click(win, 'btn-back');
  await click(win, 'btn-back');
  await click(win, 'func-memory');
  await new Promise((r) => setTimeout(r, 2000));
  await shot(win, outDir, '05b-memory');
  steps.push('memory');
  await click(win, 'btn-back');
  await click(win, 'func-tools');
  await new Promise((r) => setTimeout(r, 2000));
  await shot(win, outDir, '05c-tools');
  steps.push('tools');
  await click(win, 'btn-back');
  await click(win, 'func-rules');
  await new Promise((r) => setTimeout(r, 2000));
  await shot(win, outDir, '05d-rules');
  steps.push('rules');
  await click(win, 'btn-back');
  await click(win, 'func-hooks');
  await new Promise((r) => setTimeout(r, 2000));
  await shot(win, outDir, '06-hooks');
  steps.push('hooks');
  await click(win, 'btn-back');
  await click(win, 'btn-back');
  await click(win, 'tab-diag');
  await new Promise((r) => setTimeout(r, 800));
  await shot(win, outDir, '07-diag');
  steps.push('diag');
  console.log(JSON.stringify({ shots: 'ok', steps }));
}

export interface UiTestReport {
  uitest: string;
  pass: boolean;
  steps: { name: string; ok: boolean; detail?: string }[];
}

/**
 * Full edit flow on an isolated fixture project (temp dir with Claude-format
 * files). Drives the UI: add project → open settings → edit → preview →
 * save → reopen → restore. Verifies file contents on disk at each stage.
 * Never touches the real HOME.
 */
export async function uiTest(projectDir: string, outDir: string, wslHome?: string): Promise<UiTestReport> {
  const steps: UiTestReport['steps'] = [];
  const step = (name: string, ok: boolean, detail?: string) => steps.push({ name, ok, detail });
  const win = await boot();
  const settingsPath = join(projectDir, '.claude', 'settings.json');
  const original = readFileSync(settingsPath, 'utf8');
  let cleanupTargetId: string | null = null;
  try {
    await waitFor(win, 'ai-claude');
    await shot(win, outDir, 't01-select');
    step('select-visible', true);
    await click(win, 'ai-claude');
    await click(win, 'tab-projects');
    // type project path via native setter + input event (React controlled input)
    await waitFor(win, 'project-input');
    await win.webContents.executeJavaScript(`
      (() => { const el = document.querySelector('[data-testid="project-input"]');
        const s = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        s.call(el, ${JSON.stringify(projectDir)});
        el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await click(win, 'btn-add-project');
    await waitFor(win, `project-${projectDir}`, 20000);
    await shot(win, outDir, 't02-project-added');
    step('project-added', true);

    await click(win, `project-${projectDir}`);
    await waitFor(win, 'func-settings', 20000);
    await shot(win, outDir, 't02b-funcs');
    await click(win, 'func-settings');
    await waitFor(win, 'funcitem-raw', 20000);
    await click(win, 'funcitem-raw');
    await waitFor(win, 'detail-content');
    const shown = await text(win, 'detail-content');
    if (!shown.includes('"model"')) throw new Error('detail content missing fixture key');
    await shot(win, outDir, 't03-detail');
    step('detail-shows-content', true);

    await click(win, 'btn-edit');
    await waitFor(win, 'edit-area');
    await win.webContents.executeJavaScript(`
      (() => { const el = document.querySelector('[data-testid="edit-area"]');
        const s = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
        s.call(el, el.value.replace(/"model": "sonnet"/, '"model": "sonnet", "uahEdited": true'));
        el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await click(win, 'btn-preview');
    await waitFor(win, 'diff-preview');
    const diff = await text(win, 'diff-preview');
    if (!diff.includes('uahEdited')) throw new Error('preview missing change');
    await shot(win, outDir, 't04-preview');
    step('preview-shows-diff', true, diff.slice(0, 120));

    await click(win, 'btn-save');
    await waitFor(win, 'detail-msg', 20000);
    const msg = await text(win, 'detail-msg');
    if (!msg.includes('저장됨')) throw new Error(`unexpected save msg: ${msg}`);
    const onDisk = readFileSync(settingsPath, 'utf8');
    if (!onDisk.includes('"uahEdited": true')) throw new Error('disk content mismatch after save');
    await shot(win, outDir, 't05-saved');
    step('save-and-disk-match', true);

    // Reopen proves persistence through a fresh read (back to list, reopen file).
    await click(win, 'btn-back');
    await click(win, 'btn-back');
    await waitFor(win, 'func-settings', 20000);
    await click(win, 'func-settings');
    await waitFor(win, 'funcitem-raw', 20000);
    await click(win, 'funcitem-raw');
    await waitFor(win, 'detail-content');
    const reopened = await text(win, 'detail-content');
    if (!reopened.includes('uahEdited')) throw new Error('reopened content missing edit');
    step('reopen-shows-edit', true);

    await click(win, 'btn-restore');
    await waitFor(win, 'detail-msg', 20000);
    const msg2 = await text(win, 'detail-msg');
    if (!msg2.includes('복구됨')) throw new Error(`unexpected restore msg: ${msg2}`);
    const restored = readFileSync(settingsPath, 'utf8');
    if (restored !== original) throw new Error('restore content mismatch');
    await shot(win, outDir, 't06-restored');
    step('restore-verified-on-disk', true);

    // Profile discovery is a read-only live check. It never opens auth.json;
    // the UI only receives account-home paths and file-existence metadata.
    await click(win, 'btn-back');
    await click(win, 'btn-back');
    await click(win, 'btn-back');
    await click(win, 'btn-back-ai');
    await click(win, 'ai-codex');
    await waitFor(win, 'codex-profile-select', 45000);
    await waitFor(win, 'cli-status', 45000);
    const providerTitle = await text(win, 'provider-title');
    if (providerTitle !== 'Codex') throw new Error(`Codex profile picker rendered under ${providerTitle}`);
    const initialProfile = await win.webContents.executeJavaScript(`(() => {
      const select = document.querySelector('[data-testid="codex-profile-select"]');
      const path = document.querySelector('[data-testid="codex-profile-path"]');
      return { count: select?.options.length ?? 0, selected: select?.value ?? '', shown: path?.innerText ?? '' };
    })()`);
    if (!initialProfile.count || !initialProfile.selected || initialProfile.selected !== initialProfile.shown) throw new Error('Codex profile selection does not match scanned config root');
    await new Promise((r) => setTimeout(r, 400));
    await shot(win, outDir, 't07-codex-profiles');
    step('codex-profile-root-visible', true, `profiles=${initialProfile.count}; selected-root-matches-scan=true`);

    if (initialProfile.count > 1) {
      const selected = await win.webContents.executeJavaScript(`(() => {
        const select = document.querySelector('[data-testid="codex-profile-select"]');
        const next = [...select.options].find(option => option.value !== select.value);
        if (!next) return null;
        select.value = next.value;
        select.dispatchEvent(new Event('change', { bubbles: true }));
        return next.value;
      })()`);
      if (!selected) throw new Error('additional Codex profile option is missing');
      const t0 = Date.now();
      let switched = false;
      while (Date.now() - t0 < 45000) {
        switched = await win.webContents.executeJavaScript(`document.querySelector('[data-testid="codex-profile-path"]')?.innerText === ${JSON.stringify(selected)}`);
        if (switched) break;
        await new Promise((r) => setTimeout(r, 250));
      }
      if (!switched) throw new Error('Codex profile change did not update the scanned root');
      step('codex-profile-switch-updates-root', true, 'selected profile changed; scan path followed selection');
    }

    if (wslHome) {
      await click(win, 'btn-back-ai');
      await waitFor(win, 'execution-target-picker');
      const match = wslHome.match(/^\\\\wsl\$\\([^\\]+)\\/i);
      if (!match) throw new Error('wsl-home-must-use-wsl-share-path');
      const distribution = match[1];
      const distributions = await win.webContents.executeJavaScript('window.manager.wslDistributions()') as { name: string }[];
      if (!distributions.some((d) => d.name.toLowerCase() === distribution.toLowerCase())) throw new Error('wsl-test-distro-not-registered');
      const existingTargets = await win.webContents.executeJavaScript('window.manager.targets()') as { id: string; kind: string; distribution?: string; homePath: string }[];
      let target = existingTargets.find((t) => t.kind === 'wsl' && t.distribution?.toLowerCase() === distribution.toLowerCase() && t.homePath.toLowerCase() === wslHome.toLowerCase());
      if (!target) {
        const expectedHome = wslHome.toLowerCase();
        await win.webContents.executeJavaScript(`(() => {
          const select = document.querySelector('[data-testid="wsl-distro-select"]');
          const input = document.querySelector('[data-testid="wsl-home-input"]');
          const setSelect = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
          const setInput = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
          setSelect.call(select, ${JSON.stringify(distribution)}); select.dispatchEvent(new Event('change', { bubbles: true }));
          setInput.call(input, ${JSON.stringify(wslHome)}); input.dispatchEvent(new Event('input', { bubbles: true }));
        })()`);
        await click(win, 'btn-wsl-connect');
        const started = Date.now();
        while (Date.now() - started < 65000) {
          const connected = await win.webContents.executeJavaScript('window.manager.targets()') as typeof existingTargets;
          target = connected.find((t) => t.kind === 'wsl' && t.distribution?.toLowerCase() === distribution.toLowerCase() && t.homePath.toLowerCase() === expectedHome);
          if (target) break;
          await new Promise((r) => setTimeout(r, 250));
        }
        if (!target) throw new Error('wsl-home-registration-timeout');
        cleanupTargetId = target.id;
      }
      await win.webContents.executeJavaScript(`(() => {
        const select = document.querySelector('[data-testid="execution-target-select"]');
        const setValue = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
        setValue.call(select, ${JSON.stringify(target.id)}); select.dispatchEvent(new Event('change', { bubbles: true }));
      })()`);
      await click(win, 'ai-claude');
      await waitFor(win, 'cli-status', 90000);
      const runtime = await text(win, 'runtime-environment');
      const cliStatus = await text(win, 'cli-status');
      if (!runtime.includes('WSL Native') || !cliStatus.includes('실행 확인 안 됨')) throw new Error(`WSL target was not shown honestly: ${runtime}; ${cliStatus}`);
      step('wsl-native-gui-scan', true, 'WSL Native selected; configuration scan completed; CLI execution not probed');
    }
  } catch (e) {
    step('error', false, String(e).slice(0, 300));
    if (existsSync(outDir)) await shot(win, outDir, 't99-error').catch(() => {});
  } finally {
    if (cleanupTargetId && win && !win.isDestroyed()) {
      try {
        await win.webContents.executeJavaScript(`window.manager.unregisterWslHome(${JSON.stringify(cleanupTargetId)})`);
        const remaining = await win.webContents.executeJavaScript('window.manager.targets()') as { id: string }[];
        if (remaining.some((t) => t.id === cleanupTargetId)) step('wsl-test-metadata-cleanup', false, 'temporary WSL target remains registered');
        else step('wsl-test-metadata-cleanup', true, 'temporary WSL target unregistered');
      } catch (e) { step('wsl-test-metadata-cleanup', false, String(e).slice(0, 200)); }
    }
  }
  const pass = steps.length > 0 && steps.every((s) => s.ok);
  return { uitest: projectDir, pass, steps };
}
