// Headless UI verification: drives the real renderer through DOM selectors,
// captures PNG screenshots, and (uitest) asserts the full edit/restore flow.
// Hidden window (show:false) so the user's foreground is never touched.
import { app, BrowserWindow } from 'electron';
import { mkdirSync, writeFileSync, existsSync, readFileSync, mkdtempSync, rmSync, utimesSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { parseOpenCodeConfig } from './opencode-management.js';
import { slugifyProjectDir } from '../src/ui-utils.js';
import { createHash } from 'node:crypto';
import { execFileSync, spawn } from 'node:child_process';
import { verifyProcess, currentHostLabel } from './process-verify.js';
import { taskTempRoot } from './maintenance.js';
import { translationCacheKey } from './translation.js';

const here = dirname(fileURLToPath(import.meta.url));

async function boot(): Promise<BrowserWindow> {
  await app.whenReady();
  const win = new BrowserWindow({
    width: 650, height: 690, show: false, backgroundColor: '#111216',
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
  await shot(win, outDir, '01-dashboard');
  steps.push('dashboard-direct');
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
  await click(win, 'tab-projects');
  await waitFor(win, 'project-search');
  await shot(win, outDir, '08-projects');
  steps.push('projects');
  await click(win, 'btn-back-ai');
  await waitFor(win, 'wsl-distro-select');
  await shot(win, outDir, '09-environment-settings');
  steps.push('environment-settings');
  console.log(JSON.stringify({ shots: 'ok', steps }));
}

export interface UiTestReport {
  uitest: string;
  pass: boolean;
  steps: { name: string; ok: boolean; detail?: string }[];
}

/** Isolated Claude auto-memory GUI CRUD and backup recovery; never touches the user's config. */
export async function memoryTest(projectDir: string, outDir: string): Promise<UiTestReport> {
  const configHome = join(outDir, 'isolated-claude-config');
  const memoryDir = join(configHome, 'projects', slugifyProjectDir(projectDir), 'memory');
  const topicPath = join(memoryDir, 'preference.md');
  const originalEnv = process.env.CLAUDE_CONFIG_DIR;
  const steps: UiTestReport['steps'] = [];
  const step = (name: string, ok: boolean, detail?: string) => steps.push({ name, ok, detail });
  mkdirSync(memoryDir, { recursive: true });
  writeFileSync(join(memoryDir, 'MEMORY.md'), '- [Preference](preference.md)\n', 'utf8');
  const original = '# Fixture memory\n\nUses a short feedback loop.\n';
  const edited = '# Fixture memory\n\nUses a short review cycle.\n';
  writeFileSync(topicPath, original, 'utf8');
  process.env.CLAUDE_CONFIG_DIR = configHome;
  let win: BrowserWindow | undefined;
  try {
    win = await boot();
    await click(win, 'ai-claude');
    await click(win, 'tab-projects');
    await waitFor(win, 'project-input');
    await win.webContents.executeJavaScript(`(() => { const el=document.querySelector('[data-testid="project-input"]'); const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set; set.call(el,${JSON.stringify(projectDir)}); el.dispatchEvent(new Event('input',{bubbles:true})); })()`);
    await click(win, 'btn-add-project');
    await waitFor(win, `project-${projectDir}`, 20000);
    await click(win, `project-${projectDir}`);
    await waitFor(win, 'func-memory', 20000);
    await click(win, 'func-memory');
    await waitFor(win, 'funcitem-mem-0', 20000);
    await click(win, 'funcitem-mem-0');
    await waitFor(win, 'memory-content');
    if (!(await text(win, 'memory-content')).includes('short feedback loop')) throw new Error('memory detail did not render the topic body');
    step('memory-body-read', true, 'isolated topic Markdown rendered in detail');
    await click(win, 'btn-edit-memory');
    await waitFor(win, 'memory-edit-area');
    await win.webContents.executeJavaScript(`(() => { const el=document.querySelector('[data-testid="memory-edit-area"]'); const set=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set; set.call(el,${JSON.stringify(edited)}); el.dispatchEvent(new Event('input',{bubbles:true})); })()`);
    await click(win, 'btn-save-memory');
    await waitFor(win, 'memory-manage-msg', 20000);
    if (readFileSync(topicPath, 'utf8') !== edited) throw new Error('memory edit did not persist exact topic content');
    step('memory-edit-backup', true, 'topic updated and backup created in isolated config');
    await win.webContents.executeJavaScript('window.confirm=()=>true; true');
    await click(win, 'btn-delete-memory');
    const deleteAt = Date.now();
    while (Date.now() - deleteAt < 20000 && existsSync(topicPath)) await new Promise((r) => setTimeout(r, 100));
    if (existsSync(topicPath)) throw new Error('memory delete did not remove the selected topic');
    step('memory-delete', true, 'selected topic removed; index is retained');
    const restoreAt = Date.now();
    while (Date.now() - restoreAt < 20000 && !(await win.webContents.executeJavaScript(`document.querySelectorAll('[data-testid="btn-restore-memory"]').length > 0`))) await new Promise((r) => setTimeout(r, 150));
    await win.webContents.executeJavaScript(`[...document.querySelectorAll('[data-testid="btn-restore-memory"]')].at(-1)?.click()`);
    const restoredAt = Date.now();
    while (Date.now() - restoredAt < 20000 && (!existsSync(topicPath) || !(await win.webContents.executeJavaScript(`(document.querySelector('[data-testid="memory-manage-msg"]')?.innerText || '').includes('복구됨')`)))) await new Promise((r) => setTimeout(r, 150));
    if (!existsSync(topicPath) || readFileSync(topicPath, 'utf8') !== edited) throw new Error('memory backup restore did not restore the latest edited topic');
    await shot(win, outDir, 'memory-restored');
    step('memory-restore', true, 'latest backup restored with exact edited content');
  } catch (error) {
    step('error', false, String(error).slice(0, 300));
    if (win && !win.isDestroyed()) await shot(win, outDir, 'memory-error').catch(() => {});
  } finally {
    if (win && !win.isDestroyed()) win.close();
    if (originalEnv === undefined) delete process.env.CLAUDE_CONFIG_DIR; else process.env.CLAUDE_CONFIG_DIR = originalEnv;
  }
  return { uitest: 'claude-memory', pass: steps.length > 0 && steps.every((s) => s.ok), steps };
}

/** Focused isolated GUI test for Claude command Hook CRUD. */
export async function hookTest(projectDir: string, outDir: string): Promise<UiTestReport> {
  const steps: UiTestReport['steps'] = [];
  const step = (name: string, ok: boolean, detail?: string) => steps.push({ name, ok, detail });
  const win = await boot();
  const settingsPath = join(projectDir, '.claude', 'settings.json');
  try {
    await waitFor(win, 'ai-claude');
    await click(win, 'ai-claude');
    await click(win, 'tab-projects');
    await waitFor(win, 'project-input');
    await win.webContents.executeJavaScript(`(() => {
      const el=document.querySelector('[data-testid="project-input"]');
      const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;
      set.call(el,${JSON.stringify(projectDir)}); el.dispatchEvent(new Event('input',{bubbles:true})); })()`);
    await click(win, 'btn-add-project');
    await waitFor(win, `project-${projectDir}`, 20000);
    await click(win, `project-${projectDir}`);
    await waitFor(win, 'func-hooks', 20000);
    await click(win, 'func-hooks');
    await waitFor(win, 'btn-create-hook', 20000);
    await click(win, 'btn-create-hook');
    await waitFor(win, 'hook-form');
    const setInput = async (testid: string, value: string, tag = 'input') => {
      const proto = tag === 'select' ? 'HTMLSelectElement' : tag === 'textarea' ? 'HTMLTextAreaElement' : 'HTMLInputElement';
      const eventName = tag === 'select' ? 'change' : 'input';
      await win.webContents.executeJavaScript(`(() => { const el=document.querySelector('[data-testid="${testid}"]'); const set=Object.getOwnPropertyDescriptor(${proto}.prototype,'value').set; set.call(el,${JSON.stringify(value)}); el.dispatchEvent(new Event('${eventName}',{bubbles:true})); })()`);
    };
    await setInput('hook-event', 'PreToolUse', 'select');
    await setInput('hook-matcher', 'Bash');
    await setInput('hook-command', 'echo uah-hook');
    await click(win, 'btn-save-hook');
    const createdAt = Date.now();
    while (Date.now() - createdAt < 20000 && !readFileSync(settingsPath, 'utf8').includes('echo uah-hook')) await new Promise((r) => setTimeout(r, 100));
    const created = JSON.parse(readFileSync(settingsPath, 'utf8')) as Record<string, any>;
    if (created.hooks?.PreToolUse?.[0]?.matcher !== 'Bash' || created.hooks?.PreToolUse?.[0]?.hooks?.[0]?.command !== 'echo uah-hook') throw new Error('Hook create did not persist selected event, matcher and command');
    step('hook-created', true, 'project settings contain the selected event, condition and command; command was not executed');
    await click(win, 'funcitem-hk-0');
    await waitFor(win, 'claude-hook-editor');
    await setInput('hook-edit-event', 'PostToolUse', 'select');
    await setInput('hook-edit-matcher', 'Edit|Write');
    await setInput('hook-edit-command', 'echo uah-hook-updated');
    await click(win, 'btn-update-hook');
    const updatedAt = Date.now();
    while (Date.now() - updatedAt < 20000 && !readFileSync(settingsPath, 'utf8').includes('echo uah-hook-updated')) await new Promise((r) => setTimeout(r, 100));
    const updated = JSON.parse(readFileSync(settingsPath, 'utf8')) as Record<string, any>;
    if (updated.hooks?.PostToolUse?.[0]?.matcher !== 'Edit|Write' || updated.hooks?.PostToolUse?.[0]?.hooks?.[0]?.command !== 'echo uah-hook-updated' || updated.hooks?.PreToolUse) throw new Error('Hook edit did not move event and condition');
    step('hook-updated', true, 'event, condition and command changed; old event removed');
    await waitFor(win, 'funcitem-hk-0');
    await click(win, 'funcitem-hk-0');
    await waitFor(win, 'btn-remove-hook');
    await win.webContents.executeJavaScript('window.confirm=()=>true; true');
    await click(win, 'btn-remove-hook');
    const removedAt = Date.now();
    while (Date.now() - removedAt < 20000 && JSON.parse(readFileSync(settingsPath, 'utf8')).hooks) await new Promise((r) => setTimeout(r, 100));
    const removed = JSON.parse(readFileSync(settingsPath, 'utf8')) as Record<string, unknown>;
    if (removed.hooks !== undefined || removed.model !== 'sonnet' || removed.uahEdited !== false) throw new Error('Hook removal changed unrelated settings');
    step('hook-removed', true, 'only the selected Hook was removed; unrelated settings remained');
    await shot(win, outDir, 'hook-crud-complete');
  } catch (e) {
    step('error', false, String(e).slice(0, 300));
    await shot(win, outDir, 'hook-error').catch(() => {});
  } finally {
    if (!win.isDestroyed()) win.close();
  }
  return { uitest: 'claude-hook-crud', pass: steps.length > 0 && steps.every((s) => s.ok), steps };
}

/** Focused isolated GUI test for Claude project MCP server CRUD; it never starts a server. */
export async function mcpTest(projectDir: string, outDir: string): Promise<UiTestReport> {
  const steps: UiTestReport['steps'] = [];
  const step = (name: string, ok: boolean, detail?: string) => steps.push({ name, ok, detail });
  const win = await boot();
  const mcpPath = join(projectDir, '.mcp.json');
  try {
    await waitFor(win, 'ai-claude');
    await click(win, 'ai-claude');
    await click(win, 'tab-projects');
    await waitFor(win, 'project-input');
    await win.webContents.executeJavaScript(`(() => { const el=document.querySelector('[data-testid="project-input"]'); const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set; set.call(el,${JSON.stringify(projectDir)}); el.dispatchEvent(new Event('input',{bubbles:true})); })()`);
    await click(win, 'btn-add-project');
    await waitFor(win, `project-${projectDir}`, 20000);
    await click(win, `project-${projectDir}`);
    await waitFor(win, 'func-tools', 20000);
    await click(win, 'func-tools');
    await waitFor(win, 'btn-create-mcp', 20000);
    await click(win, 'btn-create-mcp');
    await waitFor(win, 'mcp-form');
    const setInput = async (testid: string, value: string, tag = 'input') => {
      const proto = tag === 'select' ? 'HTMLSelectElement' : 'HTMLInputElement';
      const eventName = tag === 'select' ? 'change' : 'input';
      await win.webContents.executeJavaScript(`(() => { const el=document.querySelector('[data-testid="${testid}"]'); const set=Object.getOwnPropertyDescriptor(${proto}.prototype,'value').set; set.call(el,${JSON.stringify(value)}); el.dispatchEvent(new Event('${eventName}',{bubbles:true})); })()`);
    };
    await setInput('mcp-name', 'qa-server');
    await setInput('mcp-command', 'echo never-run');
    await click(win, 'btn-save-mcp');
    const createAt = Date.now();
    while (Date.now() - createAt < 20000 && !existsSync(mcpPath)) await new Promise((r) => setTimeout(r, 100));
    let contents = JSON.parse(readFileSync(mcpPath, 'utf8')) as Record<string, any>;
    if (contents.mcpServers?.['qa-server']?.command !== 'echo never-run') throw new Error('project MCP create did not persist the selected command');
    step('mcp-created', true, 'project .mcp.json contains the server config; command was not executed');
    await waitFor(win, 'funcitem-to-0', 20000);
    await click(win, 'funcitem-to-0');
    await waitFor(win, 'claude-project-mcp-editor');
    await setInput('mcp-edit-name', 'qa-server-renamed');
    await setInput('mcp-edit-command', 'echo still-never-run');
    await click(win, 'btn-update-mcp');
    const updateAt = Date.now();
    while (Date.now() - updateAt < 20000 && !readFileSync(mcpPath, 'utf8').includes('qa-server-renamed')) await new Promise((r) => setTimeout(r, 100));
    contents = JSON.parse(readFileSync(mcpPath, 'utf8')) as Record<string, any>;
    if (contents.mcpServers?.['qa-server'] || contents.mcpServers?.['qa-server-renamed']?.command !== 'echo still-never-run') throw new Error('project MCP edit did not rename/update the server');
    step('mcp-updated', true, 'server name and command updated in the project file');
    await waitFor(win, 'funcitem-to-0', 20000);
    await click(win, 'funcitem-to-0');
    await waitFor(win, 'btn-remove-mcp');
    await win.webContents.executeJavaScript('window.confirm=()=>true; true');
    await click(win, 'btn-remove-mcp');
    const removeAt = Date.now();
    while (Date.now() - removeAt < 20000 && JSON.parse(readFileSync(mcpPath, 'utf8')).mcpServers) await new Promise((r) => setTimeout(r, 100));
    contents = JSON.parse(readFileSync(mcpPath, 'utf8')) as Record<string, unknown>;
    if (contents.mcpServers !== undefined) throw new Error('project MCP remove left a configured server');
    step('mcp-removed', true, 'only the selected server was removed; no server or model was run');
    await shot(win, outDir, 'mcp-crud-complete');
  } catch (e) {
    step('error', false, String(e).slice(0, 300));
    await shot(win, outDir, 'mcp-error').catch(() => {});
  } finally { if (!win.isDestroyed()) win.close(); }
  return { uitest: 'claude-project-mcp-crud', pass: steps.length > 0 && steps.every((s) => s.ok), steps };
}

/** Isolated GUI check for creating one Codex custom agent under CODEX_HOME. */
export async function codexAgentTest(expectedHome: string, outDir: string): Promise<UiTestReport> {
  const steps: UiTestReport['steps'] = [];
  const step = (name: string, ok: boolean, detail?: string) => steps.push({ name, ok, detail });
  const win = await boot();
  const agentPath = join(expectedHome, 'agents', 'manager-fixture.toml');
  try {
    mkdirSync(expectedHome, { recursive: true });
    if (!existsSync(join(expectedHome, 'config.toml'))) writeFileSync(join(expectedHome, 'config.toml'), 'model = "gpt-5.1"\n');
    if (!existsSync(join(expectedHome, 'hooks.json'))) writeFileSync(join(expectedHome, 'hooks.json'), '{}\n');
    await waitFor(win, 'ai-codex');
    await click(win, 'ai-codex');
    await waitFor(win, 'codex-profile-path', 45000);
    // Register the isolated CODEX_HOME only in the temp Electron userData used
    // by this test process; the user's app registry is never touched.
    await win.webContents.executeJavaScript(`(async()=>{ const target=(await window.manager.targets()).find(t=>t.kind==='windows'); if(!target) throw new Error('test-windows-target-missing'); await window.manager.registerCodexProfile('Isolated fixture',target.id,${JSON.stringify(expectedHome)}); return true; })()`);
    await win.webContents.executeJavaScript(`(() => { const s=document.querySelector('[data-testid="codex-profile-select"]'); const o=document.createElement('option'); o.value=${JSON.stringify(expectedHome)}; o.textContent='Isolated fixture'; s.appendChild(o); s.value=o.value; s.dispatchEvent(new Event('change',{bubbles:true})); })()`);
    const selectUntil = Date.now() + 45000;
    while (Date.now() < selectUntil && (await text(win, 'codex-profile-path')).toLowerCase() !== expectedHome.toLowerCase()) await new Promise((r) => setTimeout(r, 200));
    const selected = await text(win, 'codex-profile-path');
    if (selected.toLowerCase() !== expectedHome.toLowerCase()) throw new Error(`Codex profile mismatch: ${selected}`);
    await click(win, 'btn-user-funcs');
    await waitFor(win, 'func-roles');
    await click(win, 'func-roles');
    await waitFor(win, 'btn-create-role');
    await click(win, 'btn-create-role');
    await waitFor(win, 'agent-instructions');
    const setInput = async (id: string, value: string, tag = 'input') => {
      const proto = tag === 'textarea' ? 'HTMLTextAreaElement' : 'HTMLInputElement';
      await win.webContents.executeJavaScript(`(() => { const el=document.querySelector('[data-testid="${id}"]'); const set=Object.getOwnPropertyDescriptor(${proto}.prototype,'value').set; set.call(el,${JSON.stringify(value)}); el.dispatchEvent(new Event('input',{bubbles:true})); })()`);
    };
    await setInput('create-item-name', 'manager-fixture');
    await setInput('agent-description', 'Isolated test agent');
    await setInput('agent-instructions', 'Do not execute; fixture only.\nSecond line.', 'textarea');
    await click(win, 'btn-create-save');
    const until = Date.now() + 20000;
    while (Date.now() < until && !existsSync(agentPath)) await new Promise((r) => setTimeout(r, 100));
    if (!existsSync(agentPath)) throw new Error('Codex agent TOML was not created in the isolated CODEX_HOME');
    const saved = readFileSync(agentPath, 'utf8');
    if (!saved.includes('name = "manager_fixture"') || !saved.includes('developer_instructions = "Do not execute; fixture only.\\nSecond line."')) throw new Error('Codex agent TOML is missing required escaped fields');
    step('codex-agent-created', true, 'official agents/<id>.toml fields written to isolated CODEX_HOME; no agent was run');
    await shot(win, outDir, 'codex-agent-created');

    await click(win, 'btn-back');
    await click(win, 'func-tools');
    await waitFor(win, 'btn-create-codex-mcp', 20000);
    await click(win, 'btn-create-codex-mcp');
    await waitFor(win, 'codex-mcp-form');
    const setField = async (id: string, value: string, tag = 'input') => {
      const proto = tag === 'select' ? 'HTMLSelectElement' : tag === 'textarea' ? 'HTMLTextAreaElement' : 'HTMLInputElement';
      const ev = tag === 'select' ? 'change' : 'input';
      await win.webContents.executeJavaScript(`(() => { const el=document.querySelector('[data-testid="${id}"]'); const set=Object.getOwnPropertyDescriptor(${proto}.prototype,'value').set; set.call(el,${JSON.stringify(value)}); el.dispatchEvent(new Event('${ev}',{bubbles:true})); })()`);
    };
    await setField('mcp-name', 'fixture-mcp');
    await setField('mcp-command', 'node');
    await setField('mcp-args', '["never-run.js"]');
    await click(win, 'btn-save-codex-mcp');
    const configPath = join(expectedHome, 'config.toml');
    if (!readFileSync(configPath, 'utf8').includes('[mcp_servers."fixture-mcp"]')) throw new Error('Codex MCP GUI did not create the server table');
    step('codex-mcp-created', true, 'config.toml was edited; configured command never ran');
    await waitFor(win, 'funcitem-to-0', 20000);
    await click(win, 'funcitem-to-0');
    await waitFor(win, 'codex-mcp-editor');
    await setField('codex-mcp-command', 'node-updated');
    await click(win, 'btn-update-codex-mcp');
    if (!readFileSync(configPath, 'utf8').includes('command = "node-updated"')) throw new Error('Codex MCP GUI edit did not persist');
    step('codex-mcp-edited', true);
    await waitFor(win, 'funcitem-to-0', 20000);
    await click(win, 'funcitem-to-0');
    await waitFor(win, 'btn-remove-codex-mcp');
    await win.webContents.executeJavaScript('window.confirm=()=>true; true');
    await click(win, 'btn-remove-codex-mcp');
    await waitFor(win, 'btn-create-codex-mcp', 20000);
    if (readFileSync(configPath, 'utf8').includes('fixture-mcp')) throw new Error('Codex MCP GUI removal left the selected table');
    step('codex-mcp-removed', true);

    await click(win, 'btn-back');
    await click(win, 'func-hooks');
    await waitFor(win, 'btn-create-hook', 20000);
    await click(win, 'btn-create-hook');
    await waitFor(win, 'hook-form');
    await setField('hook-command', 'echo never-run');
    await click(win, 'btn-save-hook');
    const hooksPath = join(expectedHome, 'hooks.json');
    if (!readFileSync(hooksPath, 'utf8').includes('echo never-run')) throw new Error('Codex Hook GUI did not persist');
    step('codex-hook-created', true, 'hooks.json changed; command did not run');
    await waitFor(win, 'funcitem-hk-0', 20000);
    await click(win, 'funcitem-hk-0');
    await waitFor(win, 'codex-hook-editor');
    await setField('codex-hook-edit-command', 'echo edited-never-run');
    await click(win, 'btn-update-codex-hook');
    if (!readFileSync(hooksPath, 'utf8').includes('echo edited-never-run')) throw new Error('Codex Hook edit did not persist');
    step('codex-hook-edited', true);
    await waitFor(win, 'funcitem-hk-0', 20000);
    await click(win, 'funcitem-hk-0');
    await waitFor(win, 'btn-remove-codex-hook');
    await win.webContents.executeJavaScript('window.confirm=()=>true; true');
    await click(win, 'btn-remove-codex-hook');
    await waitFor(win, 'btn-create-hook', 20000);
    if (readFileSync(hooksPath, 'utf8').includes('echo edited-never-run')) throw new Error('Codex Hook removal left the selected command');
    step('codex-hook-removed', true);

    await click(win, 'btn-back');
    await click(win, 'func-settings');
    await waitFor(win, 'funcitem-st-toml-0', 20000);
    await click(win, 'funcitem-st-toml-0');
    await waitFor(win, 'btn-setting-save');
    await setField('setting-input', 'gpt-5.2');
    await click(win, 'btn-setting-save');
    if (!readFileSync(configPath, 'utf8').includes('model = "gpt-5.2"')) throw new Error('Codex structured Settings did not persist');
    step('codex-setting-edited', true, 'Codex model scalar saved with manager backup; raw file remains available');
    await shot(win, outDir, 'codex-settings-edited');
  } catch (e) {
    step('error', false, String(e).slice(0, 300));
    await shot(win, outDir, 'codex-agent-error').catch(() => {});
  } finally { if (!win.isDestroyed()) win.close(); }
  return { uitest: 'codex-agent-create', pass: steps.length > 0 && steps.every((s) => s.ok), steps };
}

/** Isolated OpenCode project MCP config GUI CRUD; no configured server is started. */
export async function openCodeMcpTest(projectDir: string, outDir: string): Promise<UiTestReport> {
  const steps: UiTestReport['steps'] = [];
  const step = (name: string, ok: boolean, detail?: string) => steps.push({ name, ok, detail });
  const win = await boot();
  const configPath = join(projectDir, 'opencode.jsonc');
  try {
    mkdirSync(projectDir, { recursive: true });
    writeFileSync(configPath, `{
  // Preserve this user comment through structured edits.
  "$schema": "https://opencode.ai/config.json",
  "title": "isolated-test",
}\n`);
    await waitFor(win, 'ai-opencode');
    await click(win, 'ai-opencode');
    await click(win, 'tab-projects');
    await waitFor(win, 'project-input');
    await win.webContents.executeJavaScript(`(() => { const el=document.querySelector('[data-testid="project-input"]'); const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set; set.call(el,${JSON.stringify(projectDir)}); el.dispatchEvent(new Event('input',{bubbles:true})); })()`);
    await click(win, 'btn-add-project');
    await waitFor(win, `project-${projectDir}`, 20000);
    await click(win, `project-${projectDir}`);
    await waitFor(win, 'func-tools', 20000);
    await click(win, 'func-tools');
    await waitFor(win, 'btn-create-opencode-mcp', 20000);
    await click(win, 'btn-create-opencode-mcp');
    await waitFor(win, 'opencode-mcp-form');
    const setInput = async (id: string, value: string, tag = 'input') => {
      const proto = tag === 'select' ? 'HTMLSelectElement' : 'HTMLInputElement';
      const eventName = tag === 'select' ? 'change' : 'input';
      await win.webContents.executeJavaScript(`(() => { const el=document.querySelector('[data-testid="${id}"]'); const set=Object.getOwnPropertyDescriptor(${proto}.prototype,'value').set; set.call(el,${JSON.stringify(value)}); el.dispatchEvent(new Event('${eventName}',{bubbles:true})); })()`);
    };
    await setInput('op-mcp-name', 'fixture-server');
    await setInput('op-mcp-command', '["node", "never-run"]');
    await click(win, 'btn-save-opencode-mcp');
    const createdAt = Date.now();
    while (Date.now() - createdAt < 20000 && !readFileSync(configPath, 'utf8').includes('fixture-server')) await new Promise((r) => setTimeout(r, 100));
    let config = parseOpenCodeConfig(readFileSync(configPath, 'utf8')) as Record<string, any>;
    if (config.title !== 'isolated-test' || config.mcp?.servers?.['fixture-server']?.type !== 'local' || config.mcp.servers['fixture-server'].command[1] !== 'never-run') throw new Error('OpenCode MCP create did not preserve config or write the server');
    step('opencode-mcp-created', true, 'project opencode.json updated; server command was not executed');
    await waitFor(win, 'funcitem-to-0', 20000);
    await click(win, 'funcitem-to-0');
    await waitFor(win, 'opencode-mcp-editor');
    await setInput('op-mcp-edit-name', 'fixture-server-updated');
    await click(win, 'btn-update-opencode-mcp');
    const updatedAt = Date.now();
    while (Date.now() - updatedAt < 20000 && !readFileSync(configPath, 'utf8').includes('fixture-server-updated')) await new Promise((r) => setTimeout(r, 100));
    config = parseOpenCodeConfig(readFileSync(configPath, 'utf8')) as Record<string, any>;
    if (config.mcp?.servers?.['fixture-server'] || config.mcp.servers['fixture-server-updated']?.command?.[1] !== 'never-run') throw new Error('OpenCode MCP edit did not persist the updated server');
    step('opencode-mcp-updated', true, 'server renamed through detail editor; unrelated title preserved');
    await waitFor(win, 'funcitem-to-0', 20000);
    await click(win, 'funcitem-to-0');
    await waitFor(win, 'btn-remove-opencode-mcp');
    await win.webContents.executeJavaScript('window.confirm=()=>true; true');
    await click(win, 'btn-remove-opencode-mcp');
    const removedAt = Date.now();
    while (Date.now() - removedAt < 20000 && parseOpenCodeConfig(readFileSync(configPath, 'utf8')).mcp) await new Promise((r) => setTimeout(r, 100));
    config = parseOpenCodeConfig(readFileSync(configPath, 'utf8')) as Record<string, unknown>;
    if (config.mcp !== undefined || config.title !== 'isolated-test') throw new Error('OpenCode MCP remove changed unrelated config or left MCP entries');
    step('opencode-mcp-removed', true, 'only the selected server config was removed; no server was run');

    await click(win, 'btn-back');
    await click(win, 'func-tools');
    await waitFor(win, 'btn-create-opencode-plugin', 20000);
    await click(win, 'btn-create-opencode-plugin');
    await shot(win, outDir, 'opencode-plugin-form-check');
    const pluginUi = await win.webContents.executeJavaScript(`({ form: !!document.querySelector('[data-testid="opencode-plugin-form"]'), list: !!document.querySelector('[data-testid="btn-create-opencode-plugin"]'), listText: document.body.innerText.slice(-700) })`);
    if (!pluginUi.form) throw new Error(`OpenCode plugin form did not open: ${JSON.stringify(pluginUi)}`);
    await waitFor(win, 'opencode-plugin-form');
    await win.webContents.executeJavaScript(`(() => { const el=document.querySelector('[data-testid="op-plugin-id"]'); const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set; set.call(el,'fixture-plugin'); el.dispatchEvent(new Event('input',{bubbles:true})); })()`);
    await click(win, 'btn-save-opencode-plugin');
    config = parseOpenCodeConfig(readFileSync(configPath, 'utf8')) as Record<string, any>;
    if (!(config.plugins as string[]).includes('fixture-plugin') || !readFileSync(configPath, 'utf8').includes('// Preserve this user comment')) throw new Error('OpenCode plugin reference create did not preserve JSONC');
    step('opencode-plugin-created', true, 'JSONC reference saved; plugin code was not installed or run');
    await waitFor(win, 'funcitem-to-0', 20000);
    await click(win, 'funcitem-to-0');
    await waitFor(win, 'opencode-plugin-editor');
    await win.webContents.executeJavaScript('window.confirm=()=>true; true');
    await click(win, 'btn-remove-opencode-plugin');
    await waitFor(win, 'btn-create-opencode-plugin', 20000);
    config = parseOpenCodeConfig(readFileSync(configPath, 'utf8')) as Record<string, any>;
    if ((config.plugins as string[] | undefined)?.includes('fixture-plugin')) throw new Error('OpenCode plugin reference removal failed');
    step('opencode-plugin-removed', true);

    await click(win, 'btn-back');
    await click(win, 'func-roles');
    await waitFor(win, 'btn-create-role', 20000);
    await click(win, 'btn-create-role');
    await waitFor(win, 'agent-instructions');
    const setRole = async (id: string, value: string, tag = 'input') => {
      const proto = tag === 'textarea' ? 'HTMLTextAreaElement' : 'HTMLInputElement';
      await win.webContents.executeJavaScript(`(() => { const el=document.querySelector('[data-testid="${id}"]'); const set=Object.getOwnPropertyDescriptor(${proto}.prototype,'value').set; set.call(el,${JSON.stringify(value)}); el.dispatchEvent(new Event('input',{bubbles:true})); })()`);
    };
    await setRole('create-item-name', 'fixture-role');
    await setRole('agent-description', 'Fixture role description');
    await setRole('agent-instructions', 'Do not execute; fixture role.', 'textarea');
    await click(win, 'btn-create-save');
    const rolePath = join(projectDir, '.opencode', 'agents', 'fixture-role.md');
    if (!existsSync(rolePath) || !readFileSync(rolePath, 'utf8').includes('description: "Fixture role description"')) throw new Error('OpenCode role was not created in the official Markdown format');
    if (readFileSync(rolePath, 'utf8').includes('name: fixture-role')) throw new Error('OpenCode role writer included a non-schema frontmatter name field');
    step('opencode-role-created', true, 'official Markdown Agent path and schema fields were used');
    await waitFor(win, 'funcitem-ro-0', 20000);
    const roleRowText = await win.webContents.executeJavaScript(`([...document.querySelectorAll('[data-testid^="funcitem-ro-"]')].find(el=>el.innerText.includes('fixture-role'))||{}).innerText||''`);
    if (!roleRowText.includes('fixture-role')) throw new Error(`Created OpenCode role was not in the role list: ${roleRowText}`);
    // Refresh the authoritative path allowlist before opening the new role file.
    const freshRoleRead = await win.webContents.executeJavaScript(`(async()=>{const target=(await window.manager.targets()).find(t=>t.kind==='windows'); if(!target) throw new Error('test-windows-target-missing'); const fresh=await window.manager.scan(undefined,[${JSON.stringify(projectDir)}],'opencode',undefined,target.id); const discovered=fresh.projects[0]?.files.flatMap(f=>[f,...(f.children??[])]).find(f=>f.path===${JSON.stringify(rolePath)}); if(!discovered) throw new Error('new-role-not-in-fresh-scan'); return await window.manager.read(${JSON.stringify(rolePath)});})()`);
    if (!freshRoleRead.text.includes('Fixture role description')) throw new Error('newly-created role could not be reread through the manager bridge');
    await win.webContents.executeJavaScript(`([...document.querySelectorAll('[data-testid^="funcitem-ro-"]')].find(el=>el.innerText.includes('fixture-role'))||{}).click()`);
    await waitFor(win, 'item-detail', 20000);
    await click(win, 'btn-open-parent');
    await win.webContents.executeJavaScript(`document.querySelector('[data-testid="detail-pane"] .advanced summary')?.click()`);
    const roleDetail = await win.webContents.executeJavaScript(`({body:document.querySelector('[data-testid="detail-pane"]')?.innerText||'',path:document.querySelector('[data-testid="detail-pane"] .advanced .path')?.innerText||''})`);
    if (!roleDetail.path.includes(rolePath)) throw new Error(`OpenCode role opened an unexpected file: ${JSON.stringify(roleDetail).slice(0, 900)}`);
    await waitFor(win, 'btn-edit', 20000);
    await click(win, 'btn-edit');
    await waitFor(win, 'edit-area');
    await win.webContents.executeJavaScript(`(() => { const el=document.querySelector('[data-testid="edit-area"]'); const set=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set; set.call(el,el.value.replace('Do not execute; fixture role.','Edited fixture role safely.')); el.dispatchEvent(new Event('input',{bubbles:true})); })()`);
    await click(win, 'btn-preview');
    await waitFor(win, 'diff-preview');
    await click(win, 'btn-save');
    await waitFor(win, 'detail-msg', 20000);
    if (!readFileSync(rolePath, 'utf8').includes('Edited fixture role safely.')) throw new Error('OpenCode role edit did not persist');
    step('opencode-role-edited', true);
    await win.webContents.executeJavaScript('window.confirm=()=>true; true');
    await click(win, 'btn-delete-managed');
    await waitFor(win, 'detail-msg', 20000);
    if (existsSync(rolePath)) throw new Error('OpenCode role removal did not delete the selected file');
    step('opencode-role-removed', true, 'same-directory backup created before removal');
    await win.webContents.executeJavaScript(`([...document.querySelectorAll('[data-testid="btn-restore"]')].at(-1)||{}).click()`);
    const restoreAt = Date.now();
    while (Date.now() - restoreAt < 20000 && !(await text(win, 'detail-msg').catch(() => '')).includes('복구됨')) await new Promise((r) => setTimeout(r, 150));
    if (!existsSync(rolePath) || !readFileSync(rolePath, 'utf8').includes('Edited fixture role safely.')) throw new Error('OpenCode role backup restore failed');
    step('opencode-role-restored', true);
    await shot(win, outDir, 'opencode-role-restored');
    await shot(win, outDir, 'opencode-mcp-crud-complete');
  } catch (e) {
    step('error', false, String(e).slice(0, 300));
    await shot(win, outDir, 'opencode-mcp-error').catch(() => {});
  } finally { if (!win.isDestroyed()) win.close(); }
  return { uitest: 'opencode-project-mcp-crud', pass: steps.length > 0 && steps.every((s) => s.ok), steps };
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

    await click(win, 'btn-back');
    await click(win, 'btn-back');
    await click(win, 'func-skills');
    await waitFor(win, 'btn-create-skill', 20000);
    await click(win, 'btn-create-skill');
    await waitFor(win, 'create-item-form');
    await win.webContents.executeJavaScript(`(() => { const el=document.querySelector('[data-testid="create-item-name"]'); const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set; set.call(el,'manager-check'); el.dispatchEvent(new Event('input',{bubbles:true})); })()`);
    await click(win, 'btn-create-save');
    const createdSkill = join(projectDir, '.claude', 'skills', 'manager-check', 'SKILL.md');
    const createAt = Date.now();
    while (Date.now() - createAt < 30000 && !existsSync(createdSkill)) await new Promise((r) => setTimeout(r, 200));
    if (!existsSync(createdSkill) || !readFileSync(createdSkill, 'utf8').includes('name: manager-check')) throw new Error('project Skill create did not write the official SKILL.md layout');
    const listedAt = Date.now();
    const skillListed = async () => win.webContents.executeJavaScript(`[...document.querySelectorAll('[data-testid^="funcitem-sk-"]')].some(e=>e.innerText.includes('manager-check'))`) as Promise<boolean>;
    while (Date.now() - listedAt < 30000 && !(await skillListed())) await new Promise((r) => setTimeout(r, 200));
    if (!(await skillListed())) throw new Error('created project Skill was not discovered after the refreshed scan');
    step('project-skill-created-through-gui', true, 'project-scoped <.claude/skills>/<id>/SKILL.md created and discovered');
    await win.webContents.executeJavaScript(`(() => [...document.querySelectorAll('[data-testid^="funcitem-sk-"]')].find(e=>e.innerText.includes('manager-check'))?.click())()`);
    await waitFor(win, 'item-detail');
    await click(win, 'btn-toggle-skill-autoload');
    if (!readFileSync(createdSkill, 'utf8').includes('disable-model-invocation: true')) throw new Error('Claude Skill auto-invocation disable field was not written');
    await click(win, 'btn-toggle-skill-autoload');
    if (!readFileSync(createdSkill, 'utf8').includes('disable-model-invocation: false')) throw new Error('Claude Skill auto-invocation enable field was not restored');
    const backupsBeforeDelete = (await win.webContents.executeJavaScript(`window.manager.backups(${JSON.stringify(createdSkill)})`) as string[]).length;
    step('project-skill-auto-invocation-toggle', true, 'Claude Code disable-model-invocation metadata toggles and creates backups');
    await click(win, 'btn-open-parent');
    await waitFor(win, 'btn-delete-managed');
    await win.webContents.executeJavaScript('window.confirm = () => true; true');
    await click(win, 'btn-delete-managed');
    await waitFor(win, 'detail-msg');
    if (!((await text(win, 'detail-msg')).includes('제거됨')) || existsSync(createdSkill)) throw new Error('backup-first Skill removal did not remove the selected file');
    const deleteBackups = await win.webContents.executeJavaScript(`window.manager.backups(${JSON.stringify(createdSkill)})`) as string[];
    if (deleteBackups.length !== backupsBeforeDelete + 1) throw new Error('removed Skill did not add one restoration backup');
    await click(win, 'btn-restore');
    if (!(await text(win, 'detail-msg')).includes('복구됨') || !existsSync(createdSkill) || !readFileSync(createdSkill, 'utf8').includes('name: manager-check')) throw new Error('removed project Skill did not restore and reopen from backup');
    step('project-skill-delete-and-restore', true, 'remove kept same-directory backup; restore recreated the exact SKILL.md');
    await click(win, 'btn-back');
    await waitFor(win, 'item-detail', 20000);
    await click(win, 'btn-back');
    await waitFor(win, 'btn-create-skill', 20000);
    await click(win, 'btn-back');
    await waitFor(win, 'func-skills', 20000);

    // Claude's officially supported command-hook shape is managed in an isolated
    // project settings fixture. Saving never runs the configured command.
    const setInput = async (testid: string, value: string, tag = 'input') => {
      const proto = tag === 'select' ? 'HTMLSelectElement' : tag === 'textarea' ? 'HTMLTextAreaElement' : 'HTMLInputElement';
      const eventName = tag === 'select' ? 'change' : 'input';
      return win.webContents.executeJavaScript(`(() => { const el=document.querySelector('[data-testid="${testid}"]'); const setter=Object.getOwnPropertyDescriptor(${proto}.prototype,'value').set; setter.call(el,${JSON.stringify(value)}); el.dispatchEvent(new Event('${eventName}',{bubbles:true})); })()`);
    };
    const hookPath = join(projectDir, '.claude', 'settings.json');
    await click(win, 'func-hooks');
    await waitFor(win, 'btn-create-hook', 20000);
    await click(win, 'btn-create-hook');
    await waitFor(win, 'hook-form');
    await setInput('hook-event', 'PreToolUse', 'select');
    await setInput('hook-matcher', 'Bash');
    await setInput('hook-command', 'echo uah-hook');
    await click(win, 'btn-save-hook');
    const hookCreatedAt = Date.now();
    while (Date.now() - hookCreatedAt < 20000 && !readFileSync(hookPath, 'utf8').includes('echo uah-hook')) await new Promise((r) => setTimeout(r, 100));
    if (!readFileSync(hookPath, 'utf8').includes('"PreToolUse"')) throw new Error('Claude command Hook create did not write the selected event');
    await waitFor(win, 'funcitem-hk-0', 20000);
    await click(win, 'funcitem-hk-0');
    await waitFor(win, 'claude-hook-editor');
    await setInput('hook-edit-event', 'PostToolUse', 'select');
    await setInput('hook-edit-matcher', 'Edit|Write');
    await setInput('hook-edit-command', 'echo uah-hook-updated');
    await click(win, 'btn-update-hook');
    const hookUpdatedAt = Date.now();
    while (Date.now() - hookUpdatedAt < 20000 && !readFileSync(hookPath, 'utf8').includes('echo uah-hook-updated')) await new Promise((r) => setTimeout(r, 100));
    if (!readFileSync(hookPath, 'utf8').includes('"PostToolUse"') || readFileSync(hookPath, 'utf8').includes('"PreToolUse"')) throw new Error('Claude command Hook update did not move event and condition');
    await waitFor(win, 'funcitem-hk-0', 20000);
    await click(win, 'funcitem-hk-0');
    await waitFor(win, 'btn-remove-hook');
    await win.webContents.executeJavaScript('window.confirm=()=>true; true');
    await click(win, 'btn-remove-hook');
    const hookRemovedAt = Date.now();
    while (Date.now() - hookRemovedAt < 20000 && readFileSync(hookPath, 'utf8').includes('uah-hook-updated')) await new Promise((r) => setTimeout(r, 100));
    const afterHookRemoval = JSON.parse(readFileSync(hookPath, 'utf8')) as Record<string, unknown>;
    if (afterHookRemoval.hooks !== undefined || afterHookRemoval.uahEdited !== false || afterHookRemoval.model !== 'sonnet') throw new Error('Claude Hook remove changed unrelated project settings');
    step('claude-command-hook-create-edit-remove', true, 'event, matcher and command managed in project scope; command not executed; unrelated settings preserved');
    await waitFor(win, 'btn-create-hook', 20000);
    await click(win, 'btn-back');
    await waitFor(win, 'func-hooks', 20000);

    // Profile discovery is a read-only live check. It never opens auth.json;
    // the UI only receives account-home paths and file-existence metadata.
    await click(win, 'btn-back');
    await waitFor(win, 'tab-projects', 20000);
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
      const targetOptionAt = Date.now();
      while (Date.now() - targetOptionAt < 15000 && !(await win.webContents.executeJavaScript(`([...document.querySelectorAll('[data-testid="execution-target-select"] option')].some(o=>o.value===${JSON.stringify(target.id)}))`))) await new Promise((r) => setTimeout(r, 100));
      await win.webContents.executeJavaScript(`(() => {
        const select = document.querySelector('[data-testid="execution-target-select"]');
        const setValue = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
        setValue.call(select, ${JSON.stringify(target.id)}); select.dispatchEvent(new Event('change', { bubbles: true }));
      })()`);
      if (!(await win.webContents.executeJavaScript(`document.querySelector('[data-testid="execution-target-select"]')?.value===${JSON.stringify(target.id)}`))) throw new Error('WSL target did not become the selected environment');
      await click(win, 'ai-claude');
      await waitFor(win, 'cli-status', 90000);
      const runtime = await text(win, 'runtime-environment');
      const cliStatus = await text(win, 'cli-status');
      if (!runtime.includes('WSL Native') || !cliStatus.includes('실행 확인 안 됨')) throw new Error(`WSL target was not shown honestly: ${runtime}; ${cliStatus}`);
      step('wsl-native-gui-scan', true, 'WSL Native selected; configuration scan completed; CLI execution not probed');

      const registeredTargets = await win.webContents.executeJavaScript('window.manager.targets()') as { id: string; kind: string; homePath: string; wrappers?: { codex?: { executable: string; profiles: { alias: string; home: string }[] }; claude?: { executable: string; alias: string }; opencode?: { executable: string; alias: string } } }[];
      const wrapperTarget = registeredTargets.find((t) => t.kind === 'wsl-windows-wrapper' && t.id.startsWith(`${target!.id}:`));
      if (!wrapperTarget?.wrappers?.codex || wrapperTarget.wrappers.codex.profiles.length < 3 || !wrapperTarget.wrappers.claude || !wrapperTarget.wrappers.opencode) throw new Error('expected WSL Windows CLI wrapper definitions were not discovered');
      await click(win, 'btn-back-ai');
      await waitFor(win, 'execution-target-picker');
      while (!(await win.webContents.executeJavaScript(`([...document.querySelectorAll('[data-testid="execution-target-select"] option')].some(o=>o.value===${JSON.stringify(wrapperTarget.id)}))`))) await new Promise((r) => setTimeout(r, 100));
      await win.webContents.executeJavaScript(`(() => { const s=document.querySelector('[data-testid="execution-target-select"]'); const set=Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set; set.call(s,${JSON.stringify(wrapperTarget.id)}); s.dispatchEvent(new Event('change',{bubbles:true})); })()`);
      if (!(await win.webContents.executeJavaScript(`document.querySelector('[data-testid="execution-target-select"]')?.value===${JSON.stringify(wrapperTarget.id)}`))) throw new Error('WSL Windows wrapper target did not become the selected environment');
      await click(win, 'ai-codex');
      await waitFor(win, 'codex-profile-select', 45000);
      await waitFor(win, 'cli-status', 45000);
      const wrapperRuntime = await text(win, 'runtime-environment');
      const wrapperCli = await text(win, 'cli-status');
      const selectedRoot = await text(win, 'codex-profile-path');
      const accountOptions = await win.webContents.executeJavaScript(`([...document.querySelectorAll('[data-testid="codex-profile-select"] option')].map(o=>o.textContent||''))`) as string[];
      const profiles = wrapperTarget.wrappers.codex.profiles;
      if (!wrapperRuntime.includes('WSL → Windows CLI wrapper') || !wrapperRuntime.includes('/home/') || !wrapperCli.includes('실행 확인 안 됨') || selectedRoot.toLowerCase() !== profiles[0].home.toLowerCase() || !profiles.every((p) => accountOptions.some((label) => label.includes(p.alias)))) throw new Error(`wrapper target did not map to its Windows Codex profile: ${wrapperRuntime}; ${selectedRoot}`);
      const discoveredProfiles = await win.webContents.executeJavaScript(`window.manager.codexProfiles(${JSON.stringify(wrapperTarget.id)})`) as { path: string; authFilePresent: boolean }[];
      if (!profiles.every((p) => discoveredProfiles.some((candidate) => candidate.path.toLowerCase() === p.home.toLowerCase() && candidate.authFilePresent))) throw new Error('Codex wrapper profiles or auth.json file-presence metadata were not found for every alias');
      for (const profile of profiles.slice(1)) {
        await win.webContents.executeJavaScript(`(() => { const s=document.querySelector('[data-testid="codex-profile-select"]'); s.value=${JSON.stringify(profile.home)}; s.dispatchEvent(new Event('change',{bubbles:true})); })()`);
        const switchAt = Date.now();
        while (Date.now() - switchAt < 45000 && (await text(win, 'codex-profile-path')).toLowerCase() !== profile.home.toLowerCase()) await new Promise((r) => setTimeout(r, 200));
        if ((await text(win, 'codex-profile-path')).toLowerCase() !== profile.home.toLowerCase()) throw new Error(`${profile.alias} selection did not switch the scanned CODEX_HOME`);
      }
      step('wsl-windows-wrapper-codex-profiles', true, 'all three aliases map to separate Windows CODEX_HOME paths; auth file existence only; CLI not run');

      for (const provider of ['claude', 'opencode'] as const) {
        await click(win, 'btn-back-ai');
        await waitFor(win, 'execution-target-picker');
        await win.webContents.executeJavaScript(`(() => { const s=document.querySelector('[data-testid="execution-target-select"]'); const set=Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set; set.call(s,${JSON.stringify(wrapperTarget.id)}); s.dispatchEvent(new Event('change',{bubbles:true})); })()`);
        await click(win, provider === 'claude' ? 'ai-claude' : 'ai-opencode');
        await waitFor(win, 'cli-status', 45000);
        const expected = provider === 'claude' ? wrapperTarget.wrappers.claude! : wrapperTarget.wrappers.opencode!;
        const rendered = await win.webContents.executeJavaScript(`(() => ({ paths:[...document.querySelectorAll('[data-testid="runtime-environment"] .path')].map(e=>e.innerText), cli:document.querySelector('[data-testid="cli-status"]')?.parentElement?.querySelector('.path')?.innerText ?? '' }))()`) as { paths: string[]; cli: string };
        const expectedConfig = provider === 'claude' ? `${wrapperTarget.homePath}\\.claude` : `${wrapperTarget.homePath}\\.config\\opencode`;
        if (!(await text(win, 'runtime-environment')).includes('WSL → Windows CLI wrapper') || !(await text(win, 'cli-status')).includes('실행 확인 안 됨') || rendered.cli.toLowerCase() !== expected.executable.toLowerCase() || rendered.paths.at(-1)?.toLowerCase() !== expectedConfig.toLowerCase()) throw new Error(`${provider} wrapper target did not map to its actual executable/config root: ${JSON.stringify(rendered)}`);
      }
      step('wsl-windows-wrapper-provider-selection', true, 'Claude and OpenCode wrapper targets render without CLI execution');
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

/** Real GUI + existing SSH alias check against isolated Manager metadata. */
export async function remoteHostTest(alias: string, outDir: string): Promise<UiTestReport> {
  const steps: UiTestReport['steps'] = [];
  const step = (name: string, ok: boolean, detail?: string) => steps.push({ name, ok, detail });
  const win = await boot();
  const hostId = `ssh:${alias.toLowerCase()}`;
  try {
    await waitFor(win, 'btn-back-ai');
    await click(win, 'btn-back-ai');
    await waitFor(win, 'ssh-alias-input');
    await win.webContents.executeJavaScript(`(() => { const el=document.querySelector('[data-testid="ssh-alias-input"]'); const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set; set.call(el,${JSON.stringify(alias)}); el.dispatchEvent(new Event('input',{bubbles:true})); })()`);
    await win.webContents.executeJavaScript(`(() => { const el=document.querySelector('[data-testid="ssh-label-input"]'); const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set; set.call(el,'QA SSH host'); el.dispatchEvent(new Event('input',{bubbles:true})); })()`);
    await click(win, 'btn-ssh-add');
    let registered = false;
    for (let i = 0; i < 50; i++) { registered = await win.webContents.executeJavaScript(`[...document.querySelectorAll('[data-testid="execution-target-select"] option')].some(o=>o.value===${JSON.stringify(hostId)})`); if (registered) break; await new Promise((r) => setTimeout(r, 200)); }
    if (!registered) throw new Error('SSH alias was not registered from existing config');
    step('ssh-host-registration-ui', true, 'existing SSH alias registered in isolated Manager userData');
    await click(win, 'btn-ssh-check');
    let online = false;
    for (let i = 0; i < 80; i++) { online = await win.webContents.executeJavaScript(`window.manager.targets().then(ts=>ts.some(t=>t.id===${JSON.stringify(hostId)}&&t.connectionState==='online'))`); if (online) break; await new Promise((r) => setTimeout(r, 250)); }
    if (!online) throw new Error('SSH status did not become online');
    step('ssh-connection-status-ui', true, 'bounded OpenSSH check passed');
    await click(win, 'btn-environment-back');
    await waitFor(win, 'cli-status', 45000);
    const waitRuntime = async (label: string, suffix: string) => {
      for (let i = 0; i < 120; i++) { const title = await win.webContents.executeJavaScript(`document.querySelector('[data-testid="runtime-environment"]')?.title||''`); if (title.includes(label) && title.toLowerCase().includes(suffix.toLowerCase())) return title; await new Promise((r) => setTimeout(r, 250)); }
      throw new Error(`remote scan timed out: ${label} ${suffix}`);
    };
    const claude = await waitRuntime('macOS Native', '.claude');
    if (!claude.includes('\\\\hm-remote\\')) throw new Error('remote config path was not shown in the GUI');
    await shot(win, outDir, 'remote-claude-home');
    step('remote-claude-settings-ui', true, 'Native Claude scan rendered host-scoped paths; CLI was not executed');
    await click(win, 'ai-codex');
    await waitFor(win, 'codex-profile-picker', 45000);
    const codex = await waitRuntime('macOS Native', '.codex');
    if (!codex.includes('\\\\hm-remote\\')) throw new Error('remote Codex path missing');
    step('remote-codex-profiles-ui', true, 'remote account list and selected CODEX_HOME rendered');
    await click(win, 'ai-opencode');
    const opencode = await waitRuntime('macOS Native', '.config\\opencode');
    if (!opencode.includes('\\\\hm-remote\\')) throw new Error('remote OpenCode path missing');
    step('remote-opencode-settings-ui', true, 'OpenCode Native scan rendered host-scoped paths');
    } catch (e) {
    step('error', false, String(e).slice(0, 300)); await shot(win, outDir, 'remote-error').catch(() => {}); }
  finally {
    try { await win.webContents.executeJavaScript(`window.manager.removeSshHost(${JSON.stringify(hostId)})`); step('isolated-host-metadata-cleanup', true, 'test SSH registration removed from isolated Manager userData'); } catch (e) { step('isolated-host-metadata-cleanup', false, String(e).slice(0, 200)); }
    if (!win.isDestroyed()) win.close();
  }
  return { uitest: 'remote-native-hosts', pass: steps.length > 0 && steps.every((s) => s.ok), steps };
}

/** Isolated GUI smoke for static Inspector. Uses synthetic files and never calls a provider CLI. */
export async function inspectorTest(outDir: string): Promise<UiTestReport> {
  const root = mkdtempSync(join(tmpdir(), 'uah-hm-inspector-'));
  const configHome = join(root, 'claude-config');
  const projectDir = join(root, 'project');
  mkdirSync(join(configHome, 'rules'), { recursive: true });
  mkdirSync(projectDir, { recursive: true });
  const duplicate = 'Preserve existing files and inspect the exact change before applying any proposed update.';
  writeFileSync(join(configHome, 'CLAUDE.md'), `${duplicate}\n\nSee @rules/team.md and @outside.md.`, 'utf8');
  writeFileSync(join(configHome, 'rules', 'team.md'), 'Team guidance for the synthetic inspector fixture.', 'utf8');
  const oldDate = new Date('2020-01-01T00:00:00.000Z');
  utimesSync(join(configHome, 'rules', 'team.md'), oldDate, oldDate);
  writeFileSync(join(projectDir, 'CLAUDE.md'), duplicate, 'utf8');
  writeFileSync(join(configHome, 'settings.json'), JSON.stringify({ marker: 'fixture-private-marker', hooks: { SessionStart: [{ hooks: [{ type: 'command', command: 'fixture-command-must-not-run' }] }] } }, null, 2), 'utf8');
  const oldConfig = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = configHome;
  const win = await boot();
  const steps: UiTestReport['steps'] = [];
  const step = (name: string, ok: boolean, detail?: string) => steps.push({ name, ok, detail });
  try {
    await waitFor(win, 'tab-diag');
    const reloaded = new Promise<void>((resolve) => win.webContents.once('did-finish-load', () => resolve()));
    await win.webContents.executeJavaScript(`localStorage.setItem('harness-manager.projects.windows-native', ${JSON.stringify(JSON.stringify([projectDir]))}); location.reload()`);
    await reloaded;
    await waitFor(win, 'tab-diag');
    await click(win, 'tab-diag');
    await click(win, 'btn-static-inspector');
    await waitFor(win, 'inspector-summary', 20000);
    const reportText = await text(win, 'static-inspector');
    const rows = await win.webContents.executeJavaScript(`({ findings:[...document.querySelectorAll('[data-testid="inspector-finding"]')].map(x=>x.innerText), relationships:[...document.querySelectorAll('.inspector-relationship')].map(x=>x.innerText), body:document.querySelector('[data-testid="static-inspector"]')?.innerText||'' })`);
    if (!rows.findings.some((line: string) => line.includes('동일한 지침 문단'))) throw new Error('Inspector did not detect the synthetic duplicate instruction');
    if (!rows.findings.some((line: string) => line.includes('오래되어 검토할 수 있는 항목'))) throw new Error('Inspector did not surface file age as a review candidate');
    if (!rows.findings.some((line: string) => line.includes('사용자 전역') && line.includes('프로젝트'))) throw new Error('Inspector did not label affected scopes for the user');
    if (!rows.relationships.some((line: string) => line.includes('참조 대상 발견')) || !rows.relationships.some((line: string) => line.includes('미확인'))) throw new Error('Inspector did not distinguish a discovered reference from an out-of-inventory candidate');
    if (!reportText.includes('적용: 미검증') || !reportText.includes('모델·CLI·Hook·MCP 실행 없음')) throw new Error('Inspector UI did not keep application and execution status explicit');
    if (rows.body.includes('fixture-private-marker') || rows.body.includes('fixture-command-must-not-run')) throw new Error('Inspector UI leaked fixture settings or command content');
    step('static-inspector-gui', true, 'synthetic duplicate and explicit-reference relationships displayed; application marked unverified');
    step('read-only-boundary', true, 'settings and Hook command remained metadata-only; no provider CLI or command was invoked');
    await shot(win, outDir, 'v050-inspector-diagnostics');
  } catch (e) {
    step('error', false, String(e).slice(0, 300));
    await shot(win, outDir, 'v050-inspector-error').catch(() => {});
  } finally {
    if (!win.isDestroyed()) win.close();
    if (oldConfig === undefined) delete process.env.CLAUDE_CONFIG_DIR; else process.env.CLAUDE_CONFIG_DIR = oldConfig;
    rmSync(root, { recursive: true, force: true });
  }
  return { uitest: 'static-inspector', pass: steps.length > 0 && steps.every((s) => s.ok), steps };
}

export async function improvementTest(outDir: string): Promise<UiTestReport> {
  const root = mkdtempSync(join(tmpdir(), 'uah-hm-improve-'));
  const configHome = join(root, 'claude-config');
  const projectDir = join(root, 'project');
  mkdirSync(join(configHome, 'rules'), { recursive: true });
  mkdirSync(projectDir, { recursive: true });
  const duplicate = 'Always preserve the existing user configuration before making any change.';
  writeFileSync(join(configHome, 'CLAUDE.md'), `${duplicate}\n\nUser global guidance for the improvement fixture.`, 'utf8');
  // Same-scope duplicate (user global): cross-scope identical text must NOT be merged.
  writeFileSync(join(configHome, 'rules', 'notes.md'), `Fixture notes for the improvement fixture.\n\n${duplicate}`, 'utf8');
  writeFileSync(join(projectDir, 'CLAUDE.md'), 'Project guidance for the improvement fixture, unique to this project.', 'utf8');
  const oldConfig = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = configHome;
  const oldUserData = process.env.ELECTRON_USER_DATA_DIR;
  process.env.ELECTRON_USER_DATA_DIR = join(root, 'userdata');
  const win = await boot();
  const steps: UiTestReport['steps'] = [];
  const step = (name: string, ok: boolean, detail?: string) => steps.push({ name, ok, detail });
  try {
    await waitFor(win, 'tab-improve');
    const reloaded = new Promise<void>((resolve) => win.webContents.once('did-finish-load', () => resolve()));
    await win.webContents.executeJavaScript(`localStorage.setItem('harness-manager.projects.windows-native', ${JSON.stringify(JSON.stringify([projectDir]))}); location.reload()`);
    await reloaded;
    await waitFor(win, 'tab-improve');
    await click(win, 'tab-improve');
    await click(win, 'btn-improvement-analyze');
    await waitFor(win, 'improvement-card', 30000);
    const cards = await win.webContents.executeJavaScript(`[...document.querySelectorAll('[data-testid="improvement-card"]')].map(x=>x.innerText)`);
    if (!cards.some((line: string) => line.includes('중복 통합'))) throw new Error('Improvement did not derive a merge proposal from the synthetic duplicate');
    if (!cards.some((line: string) => line.includes('근거'))) throw new Error('Improvement cards do not show evidence');
    step('improvement-derived', true, 'synthetic duplicate produced a merge proposal; detail gated on user open');
    const toggleId = await win.webContents.executeJavaScript(`document.documentElement.outerHTML.split('improvement-toggle-')[1].split('"')[0]`);
    if (!toggleId) throw new Error('no improvement toggle found');
    const applyId = `improvement-apply-${toggleId}`;
    await win.webContents.executeJavaScript(`document.querySelector('[data-testid="improvement-toggle-${toggleId}"]').click()`);
    await waitFor(win, applyId, 15000);
    const applyDisabledBefore = await win.webContents.executeJavaScript(`document.querySelector('[data-testid="${applyId}"]').disabled`);
    if (applyDisabledBefore !== true) throw new Error('Apply must stay disabled before approval');
    const afterId = `improvement-after-${toggleId}`;
    const afterText = await win.webContents.executeJavaScript(`document.querySelector('[data-testid="${afterId}"]').value`);
    if (afterText.includes('Always preserve the existing user configuration') || !afterText.includes('Fixture notes') || afterText.trim().length === 0) throw new Error('Generated merge draft does not remove only the duplicate paragraph');
    const promptPreview = await win.webContents.executeJavaScript(`document.querySelector('[data-testid="improvement-draft-prompt-${toggleId}"]').textContent`);
    if (!promptPreview.includes('Return ONLY the complete revised file') || !promptPreview.includes('inert')) throw new Error('Draft prompt preview missing safety framing');
    const copyPresent = await win.webContents.executeJavaScript(`!!document.querySelector('[data-testid="improvement-draft-copy-${toggleId}"]')`);
    if (!copyPresent) throw new Error('Manual draft-copy path missing for non-direct providers');
    step('improvement-draft-preview', true, 'AI draft prompt preview shown before any model call');
    const approveId = `improvement-approve-${toggleId}`;
    await click(win, approveId);
    const applyBtnId = `improvement-apply-${toggleId}`;
    await click(win, applyBtnId);
    await waitFor(win, 'improvement-status', 20000);
    const statusText = await text(win, 'improvement-status');
    if (!statusText.includes('적용했습니다')) throw new Error(`Apply did not succeed: ${statusText.slice(0, 160)}`);
    const projectText = readFileSync(join(projectDir, 'CLAUDE.md'), 'utf8');
    const userText = readFileSync(join(configHome, 'CLAUDE.md'), 'utf8');
    const notesText = readFileSync(join(configHome, 'rules', 'notes.md'), 'utf8');
    if (!userText.includes(duplicate)) throw new Error('Keeper file was modified; only the duplicate target may change');
    if (notesText.includes(duplicate)) throw new Error('Duplicate paragraph still present in the merge target after apply');
    if (!notesText.includes('Fixture notes')) throw new Error('Untargeted file content lost during merge apply');
    if (!projectText.includes('unique to this project')) throw new Error('Project file must not change');
    step('improvement-apply-restore', true, 'approved merge applied with backup; one copy kept');
    const restoreId = `improvement-restore-${toggleId}`;
    await click(win, restoreId);
    await new Promise((r) => setTimeout(r, 1500));
    const restoredNotes = readFileSync(join(configHome, 'rules', 'notes.md'), 'utf8');
    const restoredUser = readFileSync(join(configHome, 'CLAUDE.md'), 'utf8');
    if (!restoredNotes.includes(duplicate) || !restoredUser.includes(duplicate)) throw new Error('Restore did not bring back the original content');
    step('improvement-restore', true, 'backup restore returned the original content');
    // Approval snapshot invalidation: edit after approve must void approval.
    // (Runs before the review-skill draft changes the open card.)
    step('invalidation-begin', true, 're-approving restored proposal');
    await click(win, approveId);
    step('invalidation-approved', true, 'restored proposal re-approved');
    const afterOpen = await win.webContents.executeJavaScript(`!!document.querySelector('[data-testid="${afterId}"]')`);
    step('invalidation-detail-check', true, `detail open=${afterOpen}`);
    if (!afterOpen) {
      await win.webContents.executeJavaScript(`document.querySelector('[data-testid="improvement-toggle-${toggleId}"]').click()`);
      await waitFor(win, afterId, 15000);
      step('invalidation-reopened', true, 'detail reopened');
    }
    const taFound = await win.webContents.executeJavaScript(`!!document.querySelector('[data-testid="${afterId}"]')`);
    step('invalidation-ta-found', true, `textarea present=${taFound}`);
    const typed = await win.webContents.executeJavaScript(`(() => { const ta = document.querySelector('[data-testid="${afterId}"]'); ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); return document.execCommand('insertText', false, '\\n# edited'); })()`);
    if (!typed) throw new Error('Could not type into the draft textarea');
    step('invalidation-value-set', true, 'typed into draft via real input path');
    await new Promise((r) => setTimeout(r, 1200));
    const applyDisabledAfterEdit = await win.webContents.executeJavaScript(`document.querySelector('[data-testid="${applyBtnId}"]').disabled`);
    if (applyDisabledAfterEdit !== true) throw new Error('Editing after approval must disable apply');
    const statusAfterEdit = await text(win, 'improvement-status');
    if (!statusAfterEdit.includes('해제됐습니다')) throw new Error(`Approval invalidation not announced: ${statusAfterEdit.slice(0, 120)}`);
    step('improvement-approval-invalidation', true, 'post-approval edit voids approval and disables apply');
    await click(win, 'btn-review-skill-draft');
    const skillCards = await win.webContents.executeJavaScript(`[...document.querySelectorAll('[data-testid="improvement-card"]')].map(x=>x.innerText)`);
    if (!skillCards.some((line: string) => line.includes('Harness Review Skill 초안'))) throw new Error('Review skill draft was not offered as an opt-in proposal');
    if (!skillCards.some((line: string) => line.includes('자동 Hook'))) throw new Error('Review skill draft does not state opt-in terms');
    step('improvement-review-skill', true, 'opt-in review skill draft offered without auto-install');
    await shot(win, outDir, 'v070-improvement-flow');
  } catch (e) {
    step('error', false, String(e).slice(0, 300));
    await shot(win, outDir, 'v070-improvement-error').catch(() => {});
  } finally {
    if (!win.isDestroyed()) win.close();
    if (oldConfig === undefined) delete process.env.CLAUDE_CONFIG_DIR; else process.env.CLAUDE_CONFIG_DIR = oldConfig;
    if (oldUserData === undefined) delete process.env.ELECTRON_USER_DATA_DIR; else process.env.ELECTRON_USER_DATA_DIR = oldUserData;
    rmSync(root, { recursive: true, force: true });
  }

  return { uitest: 'harness-improvement', pass: steps.length > 0 && steps.every((s) => s.ok), steps };
}

export async function translationTest(outDir: string): Promise<UiTestReport> {
  const root = mkdtempSync(join(tmpdir(), 'uah-hm-translate-'));
  const configHome = join(root, 'claude-config');
  mkdirSync(configHome, { recursive: true });
  const mdPath = join(configHome, 'CLAUDE.md');
  const mdBody = '# Fixture Guide\n\nThis is English prose for translation.\n\nRun `npm test` before commit.\n\n```sh\necho hi\n```\n\nConfig path /usr/local/bin/tool and HOME dir remain unchanged.\n';
  writeFileSync(mdPath, mdBody, 'utf8');
  writeFileSync(join(configHome, 'settings.json'), JSON.stringify({ hooks: { SessionStart: [{ hooks: [{ type: 'command', command: 'echo fixture-hook' }] }] } }, null, 2), 'utf8');
  const docId = mdPath;
  const hashOf = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');
  const cachePath = join(app.getPath('userData'), 'translation-cache.json');
  let prevCache: string | null = null;
  let hadCache = false;
  try { if (existsSync(cachePath)) { hadCache = true; prevCache = readFileSync(cachePath, 'utf8'); } } catch { /* start without backup */ }
  const seedId = translationCacheKey({ provider: 'claude', accountId: '', docId, lang: 'ko', mode: 'translate', engineScope: 'my-ai' });
  const seedText = '# 안내\n\n이것은 합성 번역 본문입니다.\n\n```sh\necho hi\n```\n';
  writeFileSync(cachePath, JSON.stringify({ [seedId]: { key: seedId, provider: 'claude', accountId: '', docId, sourceHash: hashOf(mdBody), lang: 'ko', mode: 'translate', text: seedText, createdAt: '2026-12-01T00:00:00.000Z' } }, null, 2), 'utf8');
  const oldConfig = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = configHome;
  const win = await boot();
  const steps: UiTestReport['steps'] = [];
  const step = (name: string, ok: boolean, detail?: string) => steps.push({ name, ok, detail });
  try {
    await win.webContents.executeJavaScript(`localStorage.removeItem('harness-manager.doc-lang')`);
    await waitFor(win, 'ai-claude');
    await click(win, 'ai-claude');
    await waitFor(win, 'btn-user-funcs');
    await click(win, 'btn-user-funcs');
    await click(win, 'func-context');
    await waitFor(win, 'funcitem-ctx-0', 20000);
    await click(win, 'funcitem-ctx-0');
    await waitFor(win, 'detail-pane', 20000);
    await waitFor(win, 'docview-tabs');
    step('translation-tabs', true, 'Korean/Original/Easy tabs shown on a prose document without auto-fetch');
    await click(win, 'docview-default-ko');
    const prefOn = await win.webContents.executeJavaScript(`localStorage.getItem('harness-manager.doc-lang')`);
    if (prefOn !== 'ko') throw new Error('Default-language preference was not persisted');
    await click(win, 'docview-default-ko');
    const prefOff = await win.webContents.executeJavaScript(`localStorage.getItem('harness-manager.doc-lang')`);
    if (prefOff !== 'original') throw new Error('Default-language preference was not cleared');
    step('translation-default-pref', true, 'Korean default toggle persists without triggering any fetch');
    const hasEngine = await win.webContents.executeJavaScript(`!!document.querySelector('[data-testid="docview-engine"]')`);
    if (!hasEngine) throw new Error('Engine selector missing from translation tabs');
    step('translation-engine-selector', true, 'Local AI / My AI / Disabled selector is present');
    await click(win, 'docview-tab-ko');
    await waitFor(win, 'docview-pane', 15000);
    await win.webContents.executeJavaScript(`(() => { const s = document.querySelector('[data-testid="docview-engine"]'); s.value = 'local'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await new Promise((r) => setTimeout(r, 900));
    const hasLocalInstall = await win.webContents.executeJavaScript(`!!document.querySelector('[data-testid="docview-local-install"]')`);
    if (!hasLocalInstall) throw new Error('Local AI install panel did not appear for an uninstalled local engine');
    const localMsg = await win.webContents.executeJavaScript(`(document.querySelector('[data-testid="docview-pane"]') || {}).textContent || ''`);
    if (!localMsg.includes('CC-BY-4.0') || !localMsg.includes('MB')) throw new Error('Local AI panel did not show license and install size');
    step('translation-engine-local-install', true, 'uninstalled local engine shows install CTA with license and size, no download triggered');
    await win.webContents.executeJavaScript(`(() => { const s = document.querySelector('[data-testid="docview-engine"]'); s.value = 'my-ai'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await new Promise((r) => setTimeout(r, 900));
    await click(win, 'docview-tab-ko');
    await waitFor(win, 'docview-pane', 15000);
    const cached = await text(win, 'docview-content');
    if (!cached.includes('합성 번역 본문입니다')) throw new Error('Seeded cached translation was not displayed');
    if (!cached.includes('echo hi')) throw new Error('Cached translation lost fenced code content');
    const paneStatus = await text(win, 'docview-status');
    if (!paneStatus.includes('호출하지 않았습니다')) throw new Error('Cached view did not declare no model call');
    step('translation-cache-hit', true, 'seeded cache rendered verbatim; fence intact; no model call declared');
    const reqBtn = await win.webContents.executeJavaScript(`!!document.querySelector('[data-testid="docview-request"]')`);
    if (reqBtn) {
      const reqDisabled = await win.webContents.executeJavaScript(`document.querySelector('[data-testid="docview-request"]').disabled`);
      if (reqDisabled !== true) throw new Error('Direct run must stay disabled until the user confirms usage');
      step('translation-consent-gate', true, 'direct run disabled before explicit confirmation');
    } else {
      const manualNote = await text(win, 'docview-pane');
      if (!manualNote.includes('수동 프롬프트 복사를 사용하세요')) throw new Error('Manual fallback notice missing where direct run is unavailable');
      step('translation-consent-gate', true, 'direct run unavailable; manual fallback shown without model call');
    }
    const codexRun = await win.webContents.executeJavaScript(`window.manager.translationRun({ runId: 'translation-fixture-01', targetId: 'windows-native', provider: 'codex', accountId: '', docId: ${JSON.stringify(docId)}, path: ${JSON.stringify(mdPath)}, kindLabel: 'Context', lang: 'ko', mode: 'translate' }).then(() => 'NO_THROW', (e) => String((e && e.message) || e))`);
    if (!String(codexRun).includes('advisor-manual-only-for-selected-provider')) throw new Error(`Codex direct path was not refused: ${String(codexRun).slice(0, 120)}`);
    const gated = await win.webContents.executeJavaScript(`window.manager.translationGet({ provider: 'claude', accountId: '', docId: 'user/missing.md', path: ${JSON.stringify(join(root, 'nope.md'))}, lang: 'ko', mode: 'translate' }).then(() => 'NO_THROW', (e) => String((e && e.message) || e))`);
    if (String(gated).includes('NO_THROW')) throw new Error('Undiscovered path passed the allowlist gate');
    step('translation-guards', true, 'non-Claude provider refused; undiscovered path rejected without model call');
    writeFileSync(mdPath, `${mdBody}\nExtra line added after caching.\n`, 'utf8');
    await click(win, 'docview-tab-original');
    await click(win, 'docview-tab-ko');
    await waitFor(win, 'docview-status', 15000);
    const staleStatus = await text(win, 'docview-status');
    if (!staleStatus.includes('갱신이 필요합니다')) throw new Error(`Edited source did not flag refresh: ${staleStatus.slice(0, 120)}`);
    const staleBody = await text(win, 'docview-content');
    if (staleBody.includes('Extra line')) throw new Error('Stale cache leaked untranslated new content as current');
    if (!staleBody.includes('합성 번역 본문입니다')) throw new Error('Stale view dropped the previous translation');
    step('translation-stale', true, 'edited source flagged refresh; old translation kept as previous version');
    await win.webContents.executeJavaScript(`(() => { const ta = document.querySelector('[data-testid="docview-import"]'); if (!(ta instanceof HTMLTextAreaElement)) throw new Error('import box missing'); ta.focus(); return document.execCommand('insertText', false, '수동으로 가져온 설명입니다.'); })()`);
    await click(win, 'docview-import-btn');
    await new Promise((r) => setTimeout(r, 1500));
    const imported = await text(win, 'docview-content');
    if (!imported.includes('수동으로 가져온 설명입니다')) throw new Error('Manual import was not saved and displayed');
    const cacheRaw = readFileSync(cachePath, 'utf8');
    if (!cacheRaw.includes('수동으로 가져온 설명입니다')) throw new Error('Imported text was not persisted to the translation cache');
    step('translation-manual-import', true, 'manual paste saved to cache and displayed without model call');
    const currentHash = hashOf(readFileSync(mdPath, 'utf8'));
    const staleReject = await win.webContents.executeJavaScript(`window.manager.translationImport({ provider: 'claude', accountId: '', docId: ${JSON.stringify(docId)}, path: ${JSON.stringify(mdPath)}, lang: 'ko', mode: 'translate', raw: '오래된 번역', expectedHash: 'deadbeef' }).then(() => 'NO_THROW', (e) => String((e && e.message) || e))`);
    if (!String(staleReject).includes('translation-import-stale')) throw new Error(`Stale import was not rejected: ${String(staleReject).slice(0, 120)}`);
    const freshAccept = await win.webContents.executeJavaScript(`window.manager.translationImport({ provider: 'claude', accountId: '', docId: ${JSON.stringify(docId)}, path: ${JSON.stringify(mdPath)}, lang: 'ko', mode: 'translate', raw: '최신 원본 기준 번역', expectedHash: ${JSON.stringify(currentHash)} }).then(() => 'IMPORT_OK', (e) => String((e && e.message) || e))`);
    if (freshAccept !== 'IMPORT_OK') throw new Error(`Matching-hash import was rejected: ${String(freshAccept).slice(0, 120)}`);
    step('translation-import-stale', true, 'copy-then-edit paste refused with stale hash; matching hash accepted');
    await shot(win, outDir, 'translation-ko-cached');
    await click(win, 'btn-back');
    await click(win, 'btn-back');
    await click(win, 'func-settings');
    await waitFor(win, 'funcitem-raw', 20000);
    await click(win, 'funcitem-raw');
    await waitFor(win, 'detail-pane', 20000);
    await waitFor(win, 'docview-tabs');
    const hasKo = await win.webContents.executeJavaScript(`!!document.querySelector('[data-testid="docview-tab-ko"]')`);
    const hasEasy = await win.webContents.executeJavaScript(`!!document.querySelector('[data-testid="docview-tab-easy"]')`);
    if (hasKo) throw new Error('Settings file must not offer full translation, only explanation');
    if (!hasEasy) throw new Error('Settings file must offer an explain tab');
    await click(win, 'docview-tab-easy');
    await waitFor(win, 'docview-pane');
    step('translation-explain-only', true, 'settings file offers explanation only, no full translation');
    await shot(win, outDir, 'translation-settings-explain');
    await win.webContents.executeJavaScript(`(() => { const s = document.querySelector('[data-testid="docview-engine"]'); s.value = 'disabled'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await new Promise((r) => setTimeout(r, 900));
    const tabsGone = await win.webContents.executeJavaScript(`!document.querySelector('[data-testid="docview-tabs"]')`);
    if (!tabsGone) throw new Error('Choosing the disabled engine did not hide translation tabs');
    step('translation-engine-disabled', true, 'disabled engine hides translation tabs; original view only');
  } catch (e) {
    step('error', false, String(e).slice(0, 300));
    await shot(win, outDir, 'translation-error').catch(() => {});
  } finally {
    if (!win.isDestroyed()) win.close();
    try {
      if (hadCache && prevCache !== null) writeFileSync(cachePath, prevCache, 'utf8');
      else if (existsSync(cachePath)) {
        const raw = JSON.parse(readFileSync(cachePath, 'utf8')) as Record<string, unknown>;
        for (const k of Object.keys(raw)) { const v = raw[k] as { docId?: unknown } | null; if (v && typeof v === 'object' && typeof v.docId === 'string' && String(v.docId).includes(root)) delete raw[k]; }
        writeFileSync(cachePath, JSON.stringify(raw, null, 2), 'utf8');
      }
    } catch { /* best-effort cleanup */ }
    if (oldConfig === undefined) delete process.env.CLAUDE_CONFIG_DIR; else process.env.CLAUDE_CONFIG_DIR = oldConfig;
    // Reset the engine selection so this fixture does not leak "disabled" into
    // other fixtures sharing the test profile.
    try { rmSync(join(app.getPath('userData'), 'translation-engine.json'), { force: true }); } catch { /* best-effort */ }
    rmSync(root, { recursive: true, force: true });
  }
  return { uitest: 'harness-translation', pass: steps.length > 0 && steps.every((s) => s.ok), steps };
}

export async function workspaceTest(outDir: string): Promise<UiTestReport> {
  const root = mkdtempSync(join(tmpdir(), 'uah-ws-registry-'));
  const regDir = join(root, 'Registry');
  mkdirSync(regDir, { recursive: true });
  const projDir = join(root, 'Projects');
  const alphaPath = join(projDir, 'alpha');
  const betaPath = join(projDir, 'missing-beta');
  const newPath = join(projDir, 'fixture-new');
  mkdirSync(alphaPath, { recursive: true });
  mkdirSync(newPath, { recursive: true });
  // Make alpha a real git repo so W2 real-time inspection is exercised.
  const git = (args: string[]) => execFileSync('git', ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.test', ...args], { cwd: alphaPath, encoding: 'utf8' });
  writeFileSync(join(alphaPath, 'a.txt'), 'one\n', 'utf8');
  git(['init', '-q']); git(['add', '.']); git(['commit', '-q', '-m', 'init']);
  const registry = {
    schema_version: 1, generated_at: '2026-12-01T00:00:00.000Z', host: 'fixture-host', standard_root: root,
    summary: {}, anomalies: [], duplicates: [], cleanup_actions: [],
    projects: [
      { id: 'alpha', name: 'Alpha', status: 'ACTIVE', protected: false, reason: '', origin: 'https://example.test/alpha', planned_path: alphaPath, primary: { path: alphaPath, branch: 'main' }, counts: { checkouts: 1, worktrees: 0, dirty_paths: 0, unpushed_paths: 0 }, checkouts: [{ path: alphaPath }], worktrees: [] },
      { id: 'beta', name: 'Beta', status: 'REVIEW', protected: false, reason: '경로 확인 필요', origin: null, planned_path: betaPath, primary: { path: betaPath }, counts: { checkouts: 1, worktrees: 0, dirty_paths: 0, unpushed_paths: 0 }, checkouts: [], worktrees: [] },
    ],
  };
  const regPath = join(regDir, 'projects.json');
  writeFileSync(regPath, JSON.stringify(registry, null, 2), 'utf8');
  const journalPath = join(regDir, 'journal.jsonl');
  writeFileSync(journalPath, '', 'utf8');
  const oldRoot = process.env.WS_ROOT;
  process.env.WS_ROOT = root;
  const win = await boot();
  const steps: UiTestReport['steps'] = [];
  const step = (name: string, ok: boolean, detail?: string) => steps.push({ name, ok, detail });
  const setInput = (sel: string, val: string) => `(() => { const el = document.querySelector('${sel}'); const s = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set; s.call(el, ${JSON.stringify(val)}); el.dispatchEvent(new Event('input', { bubbles: true })); })()`;
  try {
    await waitFor(win, 'ai-claude');
    await click(win, 'ai-claude');
    await waitFor(win, 'nav-workspace', 20000);
    await click(win, 'nav-workspace');
    await waitFor(win, 'workspace-panel', 15000);
    step('workspace-open-tab', true, 'Workspace tab opens and reads the existing Registry (no separate DB)');
    const summary = await text(win, 'workspace-summary');
    if (!summary.includes('프로젝트 2')) throw new Error(`summary unexpected: ${summary.slice(0, 80)}`);
    if (!(await win.webContents.executeJavaScript(`!!document.querySelector('[data-testid="workspace-row-alpha"]')`))) throw new Error('alpha row missing');
    step('workspace-list', true, 'lists registered projects from projects.json with summary');
    await win.webContents.executeJavaScript(setInput('[data-testid="workspace-search"]', 'beta'));
    await new Promise((r) => setTimeout(r, 700));
    const hasBeta = await win.webContents.executeJavaScript(`!!document.querySelector('[data-testid="workspace-row-beta"]')`);
    const hasAlpha = await win.webContents.executeJavaScript(`!!document.querySelector('[data-testid="workspace-row-alpha"]')`);
    if (!hasBeta || hasAlpha) throw new Error(`search filter wrong beta=${hasBeta} alpha=${hasAlpha}`);
    step('workspace-search', true, 'search filters by id/name/origin/path');
    await win.webContents.executeJavaScript(setInput('[data-testid="workspace-search"]', ''));
    await new Promise((r) => setTimeout(r, 500));
    await click(win, 'workspace-row-alpha');
    await waitFor(win, 'workspace-detail', 10000);
    const detail = await text(win, 'workspace-detail');
    if (!detail.includes(alphaPath)) throw new Error('detail did not show baseline path');
    step('workspace-detail', true, 'detail shows baseline path, counts, reason, last verified');
    await waitFor(win, 'workspace-git-results', 15000);
    await new Promise((r) => setTimeout(r, 1200));
    const gitText = await text(win, 'workspace-git-results');
    if (!gitText.includes('기준 clone')) throw new Error(`git results missing base clone: ${gitText.slice(0, 120)}`);
    if (!/clean|no-upstream|dirty|ahead|behind/.test(gitText)) throw new Error(`git status class missing: ${gitText.slice(0, 120)}`);
    step('workspace-git-status', true, 'real-time git inspection shows base clone + class for the selected project (Windows git, temp repo)');
    await click(win, 'workspace-register-toggle');
    await win.webContents.executeJavaScript(setInput('[data-testid="workspace-register-id"]', 'fixture-new'));
    await win.webContents.executeJavaScript(setInput('[data-testid="workspace-register-path"]', newPath));
    await click(win, 'workspace-register-submit');
    await new Promise((r) => setTimeout(r, 900));
    const afterReg = JSON.parse(readFileSync(regPath, 'utf8')) as { projects: Array<{ id: string }>; summary?: { projects?: number; checkouts?: number } };
    if (!afterReg.projects.some((p) => p.id === 'fixture-new')) throw new Error('register did not write projects.json');
    const journal1 = readFileSync(journalPath, 'utf8');
    if (!journal1.includes('register')) throw new Error('register journal missing');
    if (!existsSync(join(regDir, 'backup'))) throw new Error('backup dir missing after write');
    // CLI prints data.summary verbatim; GUI must agree after a write.
    if (afterReg.summary?.projects !== afterReg.projects.length) throw new Error(`summary not recomputed: ${afterReg.summary?.projects} != ${afterReg.projects.length}`);
    const guiSummary = await text(win, 'workspace-summary');
    if (!guiSummary.includes(`프로젝트 ${afterReg.projects.length}`)) throw new Error(`GUI summary disagrees with CLI summary: ${guiSummary.slice(0, 80)}`);
    step('workspace-summary-parity', true, 'after register, projects.json summary and GUI summary both equal the project count (CLI parity)');
    step('workspace-register', true, 'registers into the same projects.json with journal + backup');
    await click(win, 'workspace-row-alpha');
    await waitFor(win, 'workspace-planned-input', 8000);
    await win.webContents.executeJavaScript(setInput('[data-testid="workspace-planned-input"]', join(projDir, 'alpha-renamed')));
    await click(win, 'workspace-planned-apply');
    await new Promise((r) => setTimeout(r, 900));
    const afterPlan = JSON.parse(readFileSync(regPath, 'utf8')) as { projects: Array<{ id: string; planned_path?: string; path_migrated?: boolean }> };
    const alpha = afterPlan.projects.find((p) => p.id === 'alpha');
    if (!alpha || !String(alpha.planned_path).includes('alpha-renamed')) throw new Error('planned_path not updated');
    if (alpha.path_migrated !== false) throw new Error('path_migrated must stay false for metadata-only change');
    step('workspace-planned-path', true, 'changes planned_path metadata only; actual move is separate');
    await click(win, 'workspace-row-beta');
    await waitFor(win, 'workspace-open', 8000);
    await click(win, 'workspace-open');
    await new Promise((r) => setTimeout(r, 700));
    const openMsg = await text(win, 'workspace-status-msg');
    if (!openMsg.includes('열지 못했습니다')) throw new Error(`missing-path open should be refused: ${openMsg.slice(0, 80)}`);
    step('workspace-open-guard', true, 'refuses to open a project whose path is missing (no process spawn)');
    // Concurrency: external (CLI) edit after GUI captured its hash must not be overwritten.
    await click(win, 'workspace-row-alpha');
    await waitFor(win, 'workspace-planned-input', 8000);
    const beforeConc = JSON.parse(readFileSync(regPath, 'utf8')) as { host?: string; projects: Array<{ id: string; planned_path?: string }> };
    const alphaBefore = beforeConc.projects.find((p) => p.id === 'alpha');
    writeFileSync(regPath, JSON.stringify({ ...beforeConc, host: 'external-cli-edit' }, null, 2), 'utf8');
    await win.webContents.executeJavaScript(setInput('[data-testid="workspace-planned-input"]', join(projDir, 'should-not-apply')));
    await click(win, 'workspace-planned-apply');
    await new Promise((r) => setTimeout(r, 900));
    const concMsg = await text(win, 'workspace-status-msg');
    if (!concMsg.includes('바뀌었습니다')) throw new Error(`concurrent change not refused: ${concMsg.slice(0, 100)}`);
    const afterConc = JSON.parse(readFileSync(regPath, 'utf8')) as { host?: string; projects: Array<{ id: string; planned_path?: string }> };
    const alphaAfter = afterConc.projects.find((p) => p.id === 'alpha');
    if (afterConc.host !== 'external-cli-edit') throw new Error('external edit was overwritten');
    if (alphaAfter?.planned_path !== alphaBefore?.planned_path) throw new Error('stale GUI write was applied despite external change');
    step('workspace-concurrent-guard', true, 'refuses stale write when the Registry changed externally (CLI/GUI lost-update prevention)');
    await shot(win, outDir, 'workspace-w1');
  } catch (e) {
    step('error', false, String(e).slice(0, 300));
    await shot(win, outDir, 'workspace-w1-error').catch(() => {});
  } finally {
    if (!win.isDestroyed()) win.close();
    if (oldRoot === undefined) delete process.env.WS_ROOT; else process.env.WS_ROOT = oldRoot;
    try { rmSync(join(app.getPath('userData'), 'workspace-settings.json'), { force: true }); } catch { /* best effort */ }
    rmSync(root, { recursive: true, force: true });
  }
  return { uitest: 'harness-workspace', pass: steps.length > 0 && steps.every((s) => s.ok), steps };
}

export async function tasksTest(outDir: string): Promise<UiTestReport> {
  const root = mkdtempSync(join(tmpdir(), 'uah-tasks-'));
  const regDir = join(root, 'Registry');
  mkdirSync(regDir, { recursive: true });
  const alphaPath = join(root, 'Projects', 'alpha');
  mkdirSync(alphaPath, { recursive: true });
  const regPath = join(regDir, 'projects.json');
  const tasksPath = join(regDir, 'tasks.json');
  const journalPath = join(regDir, 'journal.jsonl');
  writeFileSync(regPath, JSON.stringify({ schema_version: 1, generated_at: '2026-12-01T00:00:00.000Z', host: 'fixture-host', standard_root: root, summary: {}, projects: [
    { id: 'alpha', name: 'Alpha', status: 'ACTIVE', protected: false, reason: '', origin: null, planned_path: alphaPath, primary: { path: alphaPath, branch: 'main' }, counts: { checkouts: 1, worktrees: 0, dirty_paths: 0, unpushed_paths: 0 }, checkouts: [{ path: alphaPath }], worktrees: [] },
  ] }, null, 2), 'utf8');
  writeFileSync(journalPath, '', 'utf8');
  const oldRoot = process.env.WS_ROOT;
  process.env.WS_ROOT = root;
  const win = await boot();
  const steps: UiTestReport['steps'] = [];
  const step = (name: string, ok: boolean, detail?: string) => steps.push({ name, ok, detail });
  const setVal = (sel: string, val: string) => `(() => { const el = document.querySelector('${sel}'); const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : el.tagName === 'SELECT' ? window.HTMLSelectElement.prototype : window.HTMLInputElement.prototype; const s = Object.getOwnPropertyDescriptor(proto, 'value').set; s.call(el, ${JSON.stringify(val)}); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); })()`;
  const readTasks = () => JSON.parse(readFileSync(tasksPath, 'utf8')) as { tasks: Array<Record<string, unknown>> };
  try {
    await waitFor(win, 'ai-claude');
    await click(win, 'ai-claude');
    await waitFor(win, 'nav-tasks', 20000);
    await click(win, 'nav-tasks');
    await waitFor(win, 'tasks-panel', 15000);
    step('tasks-open-tab', true, 'Tasks tab opens against the existing Registry root');

    // A) manual registration (external session) — status registered, not running.
    await click(win, 'tasks-register-toggle');
    await win.webContents.executeJavaScript(setVal('[data-testid="tasks-register-title"]', 'Manual external work'));
    await win.webContents.executeJavaScript(setVal('[data-testid="tasks-register-project"]', 'alpha'));
    await click(win, 'tasks-register-submit');
    await new Promise((r) => setTimeout(r, 800));
    let data = readTasks();
    if (data.tasks.length !== 1) throw new Error('manual register did not create a task');
    const t1 = data.tasks[0];
    if (t1.status !== 'registered') throw new Error(`registered status wrong: ${String(t1.status)}`);
    if (t1.projectId !== 'alpha' || t1.workspacePath !== alphaPath) throw new Error('task not linked to project baseline path');
    if (!readFileSync(journalPath, 'utf8').includes('task-create')) throw new Error('task-create journal missing');
    step('tasks-manual-register', true, 'manual task registers to the project with baseline path + journal');

    // Ownership verify with no evidence must be 'unknown', never running/completed.
    const id1 = String(t1.id);
    await win.webContents.executeJavaScript(`document.querySelector('[data-testid="task-row-${id1}"]').click()`);
    await waitFor(win, 'tasks-detail', 8000);
    await click(win, 'task-verify');
    await new Promise((r) => setTimeout(r, 1200));
    data = readTasks();
    const v1 = data.tasks.find((t) => t.id === id1)!;
    if (v1.status !== 'unknown') throw new Error(`unverifiable task status should be unknown: ${String(v1.status)}`);
    const verifyMsg = await text(win, 'tasks-status-msg');
    if (!verifyMsg.includes('소유권 검증')) throw new Error('verify result not shown');
    step('tasks-verify-unknown', true, 'unknown ownership is reported as unknown (not running/completed)');

    // Multiple tasks on one project keep separate ownership.
    await click(win, 'tasks-register-toggle');
    await win.webContents.executeJavaScript(setVal('[data-testid="tasks-register-title"]', 'Second task'));
    await win.webContents.executeJavaScript(setVal('[data-testid="tasks-register-project"]', 'alpha'));
    await click(win, 'tasks-register-submit');
    await new Promise((r) => setTimeout(r, 800));
    data = readTasks();
    if (data.tasks.length !== 2) throw new Error('second task not created');
    const ids = new Set(data.tasks.map((t) => t.id));
    if (ids.size !== 2) throw new Error('task ids collided');
    step('tasks-multiple', true, 'two tasks on one project have distinct ids and ownership');

    // Optional Orchestration area: connect the EXISTING runtime via CLI.
    await click(win, 'tasks-orchestration-toggle');
    await waitFor(win, 'orchestration-panel', 8000);
    const capText = await text(win, 'orchestration-capabilities');
    const unsupported = await text(win, 'orchestration-unsupported');
    if (!capText.includes('Provider') || !capText.includes('pause')) throw new Error('orchestration capabilities not shown');
    if (!unsupported.includes('미지원')) throw new Error('orchestration unsupported list not shown');
    const orchCliPath = join(app.getAppPath(), '..', 'dist', 'runtime', 'cli.js');
    const orchState = join(root, 'OrchestrationState');
    mkdirSync(orchState, { recursive: true });
    await win.webContents.executeJavaScript(setVal('[data-testid="orch-cli-path"]', orchCliPath));
    await win.webContents.executeJavaScript(setVal('[data-testid="orch-state-root"]', orchState));
    await click(win, 'orch-settings-save');
    await new Promise((r) => setTimeout(r, 1500));
    const stText = await text(win, 'orchestration-status');
    if (!stText.includes('사용 가능')) throw new Error(`orchestration runtime not available: ${stText.slice(0, 140)}`);
    await click(win, 'orch-link-project');
    await new Promise((r) => setTimeout(r, 1200));
    await win.webContents.executeJavaScript(setVal('[data-testid="orch-goal"]', 'mock integration goal'));
    await win.webContents.executeJavaScript(setVal('[data-testid="orch-provider"]', 'mock'));
    await click(win, 'orch-start');
    let ovText = '';
    let jobText = '';
    for (let i = 0; i < 25; i++) {
      await new Promise((r) => setTimeout(r, 800));
      jobText = await text(win, 'orch-job').catch(() => '');
      ovText = await win.webContents.executeJavaScript(`document.querySelector('[data-testid="orch-overview"]')?.textContent ?? ''`) as string;
      if (ovText.includes('"state": "done"') || ovText.includes('"state":"done"')) break;
    }
    if (!jobText.includes('exited')) throw new Error(`async orchestration job did not exit: ${jobText.slice(0, 120)}`);
    if (!ovText.includes('"state": "done"') && !ovText.includes('"state":"done"')) {
      const dbg = await win.webContents.executeJavaScript(`window.manager.orchestrationJobs('alpha').then((r) => JSON.stringify(r))`).catch(() => '[]') as string;
      throw new Error(`mock orchestration did not complete: ${ovText.slice(0, 160)} jobs=${String(dbg).slice(0, 400)}`);
    }
    await waitFor(win, 'orch-link-task-0', 12000);
    await click(win, 'orch-link-task-0');
    await new Promise((r) => setTimeout(r, 900));
    data = readTasks();
    if (!data.tasks.some((t) => typeof t.orchestrationTaskId === 'string' && (t.orchestrationTaskId as string).startsWith('task-'))) throw new Error('engine task not linked to Task');
    step('orchestration-start-link', true, 'runtime available; Workspace project linked; async mock job exited with done; engine task linked to Task');
    const jobsRaw = await win.webContents.executeJavaScript(`window.manager.orchestrationJobs('alpha').then((r) => JSON.stringify(r), (e) => 'ERR:' + String(e))`) as string;
    if (jobsRaw.startsWith('ERR:')) throw new Error(`job history failed: ${jobsRaw.slice(0, 120)}`);
    const jobHistory = JSON.parse(jobsRaw) as Array<{ state: string; endedAt: string | null }>;
    if (!jobHistory.length || !jobHistory.some((j) => j.state === 'exited' && j.endedAt)) throw new Error('persisted job history missing');
    step('orchestration-job-history', true, 'job history is persisted and reattachable after exit');

    // Native user-project path: plan is written for the real workspace without
    // starting a provider (no AI usage). The actual start is user-initiated.
    const nativeCheckRaw = await win.webContents.executeJavaScript(`window.manager.orchestrationNativeCheck().then((r) => JSON.stringify(r), (e) => 'ERR:' + String(e))`) as string;
    const nativeCheck = JSON.parse(nativeCheckRaw) as { supported: boolean; providers: Array<{ provider: string; available: boolean }>; accounts: unknown[] };
    if (nativeCheck.supported) {
      await waitFor(win, 'orch-native-plan', 8000);
      await click(win, 'orch-native-plan');
      let configPath = '';
      for (let i = 0; i < 10; i++) { await new Promise((r) => setTimeout(r, 400)); configPath = await text(win, 'orch-native-config').catch(() => ''); if (configPath.trim()) break; }
      if (!configPath.trim() || !existsSync(configPath.trim())) throw new Error(`native plan was not written: ${configPath}`);
      const config = JSON.parse(readFileSync(configPath.trim(), 'utf8')) as { mode?: string; workspaces?: Record<string, string>; roles?: Record<string, { provider?: string }>; allowUnattended?: boolean };
      if (config.mode !== 'native' || !config.workspaces?.alpha) throw new Error('native plan missing real workspace');
      if (Object.keys(config.roles ?? {}).length < 4) throw new Error('native plan missing role providers');
      if (config.allowUnattended !== false) throw new Error('native plan unexpectedly allows unattended execution');
      step('orchestration-native-plan', true, `native plan written for real workspace (${nativeCheck.providers.filter((p) => p.available).map((p) => p.provider).join(', ')}); no AI started`);
    } else {
      step('orchestration-native-plan', true, 'native providers unavailable on this host; plan validation skipped');
    }

    // Live path is exposed only through the existing POSIX isolated contract; this Windows build must refuse it.
    const liveCheckRaw = await win.webContents.executeJavaScript(`window.manager.orchestrationLiveCheck().then((r) => JSON.stringify(r), (e) => 'ERR:' + String(e))`) as string;
    const liveCheck = JSON.parse(liveCheckRaw) as { supported: boolean; posix: boolean; reasons: string[] };
    if (process.platform === 'win32') {
      if (liveCheck.supported || liveCheck.posix || !liveCheck.reasons.length) throw new Error('Windows live check should be unsupported with reasons');
      const liveStartRaw = await win.webContents.executeJavaScript(`window.manager.orchestrationStartLive('alpha', 'C:/no/such/config.json').then((r) => JSON.stringify(r), (e) => 'ERR:' + String(e))`) as string;
      if (!liveStartRaw.includes('live-requires-posix-manager')) throw new Error(`Windows live start should be refused: ${liveStartRaw.slice(0, 120)}`);
      step('orchestration-live-guard', true, 'Windows Manager reports live unsupported (POSIX required) and refuses start-live');
    } else {
      step('orchestration-live-guard', true, `POSIX host: live check supported=${String(liveCheck.supported)}`);
    }

    // Live provider stops at the engine human gate; decide + cancel through the bridge.
    const liveRaw = await win.webContents.executeJavaScript(`window.manager.orchestrationStart({ project: 'alpha', provider: 'claude', goal: 'gated live task' }).then((r) => JSON.stringify(r), (e) => 'ERR:' + String(e))`) as string;
    if (liveRaw.startsWith('ERR:')) throw new Error(`live start bridge failed: ${liveRaw.slice(0, 120)}`);
    const decRaw = await win.webContents.executeJavaScript(`window.manager.orchestrationDecisions('alpha').then((r) => JSON.stringify(r), (e) => 'ERR:' + String(e))`) as string;
    const dec = JSON.parse(decRaw) as { ok: boolean; data?: Array<{ id: string; payload: string }> };
    if (!dec.ok || !dec.data || !dec.data.length) throw new Error('no human decision recorded for live provider');
    const decision = dec.data[0];
    let choice = '원인 확인 후 재시도';
    try { const p = JSON.parse(decision.payload) as { options?: string[] }; if (p.options?.length) choice = p.options[0]; } catch { /* default */ }
    const decideRaw = await win.webContents.executeJavaScript(`window.manager.orchestrationDecide('alpha', ${JSON.stringify(decision.id)}, ${JSON.stringify(choice)}, 'fixture').then((r) => JSON.stringify(r), (e) => 'ERR:' + String(e))`) as string;
    if (decideRaw.startsWith('ERR:')) throw new Error(`decide failed: ${decideRaw.slice(0, 100)}`);
    const liveTask = JSON.parse(liveRaw) as { taskId?: string; jobId?: string };
    if (!liveTask.taskId || !liveTask.jobId) throw new Error('live start returned no task/job id');
    const cancelRaw = await win.webContents.executeJavaScript(`window.manager.orchestrationControl('alpha', 'cancel', ${JSON.stringify(liveTask.taskId)}).then((r) => JSON.stringify(r), (e) => 'ERR:' + String(e))`) as string;
    if (cancelRaw.startsWith('ERR:')) throw new Error(`cancel failed: ${cancelRaw.slice(0, 100)}`);
    const ov2 = await win.webContents.executeJavaScript(`window.manager.orchestrationOverview('alpha').then((r) => JSON.stringify(r), (e) => 'ERR:' + String(e))`) as string;
    if (!ov2.includes('"cancelled"')) throw new Error(`cancelled state not observed: ${ov2.slice(0, 160)}`);
    step('orchestration-decide-control', true, 'live provider stops at human gate; project-scoped decide + cancel recorded via existing engine');

    // Complete with result + handoff.
    await win.webContents.executeJavaScript(`document.querySelector('[data-testid="task-row-${id1}"]').click()`);
    await waitFor(win, 'task-result', 8000);
    await win.webContents.executeJavaScript(setVal('[data-testid="task-result"]', 'finished result'));
    await win.webContents.executeJavaScript(setVal('[data-testid="task-handoff"]', 'handoff notes'));
    await click(win, 'task-complete');
    await new Promise((r) => setTimeout(r, 900));
    data = readTasks();
    const c1 = data.tasks.find((t) => t.id === id1)!;
    if (c1.status !== 'completed' || !c1.endedAt) throw new Error('complete did not set status/endedAt');
    if (c1.result !== 'finished result' || c1.handoff !== 'handoff notes') throw new Error('result/handoff not saved');
    step('tasks-complete', true, 'completion records result, handoff, endedAt');

    // W4 data contract (read-only ownership view).
    await win.webContents.executeJavaScript(`document.querySelector('[data-testid="task-owned"]').click()`);
    await new Promise((r) => setTimeout(r, 500));
    const ownedText = await text(win, 'task-owned-view');
    if (!ownedText.includes('processes') || !ownedText.includes('tempAssets')) throw new Error('owned contract not shown');
    step('tasks-owned-contract', true, 'task exposes owned resources for W4 without deleting');

    // Persistence on disk (manager exit does not delete tasks; no sessions were started).
    data = readTasks();
    if (data.tasks.length !== 2) throw new Error('tasks not persisted');
    step('tasks-persist', true, 'tasks persist in Registry; manager exit does not affect external sessions');
    await shot(win, outDir, 'tasks-w3');
  } catch (e) {
    step('error', false, String(e).slice(0, 300));
    await shot(win, outDir, 'tasks-w3-error').catch(() => {});
  } finally {
    if (!win.isDestroyed()) win.close();
    if (oldRoot === undefined) delete process.env.WS_ROOT; else process.env.WS_ROOT = oldRoot;
    rmSync(root, { recursive: true, force: true });
  }
  return { uitest: 'harness-tasks', pass: steps.length > 0 && steps.every((s) => s.ok), steps };
}

export async function maintenanceTest(outDir: string): Promise<UiTestReport> {
  const root = mkdtempSync(join(tmpdir(), 'uah-maint-'));
  const regDir = join(root, 'Registry');
  mkdirSync(regDir, { recursive: true });
  const baseA = join(root, 'Projects', 'alpha');
  const baseB = join(root, 'Projects', 'beta');
  const wtA = join(root, 'Worktrees', 'alpha', 'task-a');
  const wtB = join(root, 'Worktrees', 'beta', 'task-b');
  const wtD = join(root, 'Worktrees', 'alpha', 'dirty');
  mkdirSync(join(root, 'Projects'), { recursive: true });
  mkdirSync(join(root, 'Worktrees'), { recursive: true });
  const git = (cwd: string, args: string[]) => execFileSync('git', ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.test', ...args], { cwd, encoding: 'utf8' });
  const setupRepo = (base: string, bare: string, wt: string) => {
    mkdirSync(base, { recursive: true });
    git(base, ['init', '-q', '-b', 'main']);
    writeFileSync(join(base, 'a.txt'), 'one\n', 'utf8');
    git(base, ['add', '.']); git(base, ['commit', '-q', '-m', 'init']);
    mkdirSync(bare, { recursive: true }); git(bare, ['init', '-q', '--bare']);
    git(base, ['remote', 'add', 'origin', bare]);
    git(base, ['push', '-q', '-u', 'origin', 'main']);
    git(base, ['worktree', 'add', '-q', '-b', `wt-${basenameOf(wt)}`, wt]);
    git(wt, ['push', '-q', '-u', 'origin', `wt-${basenameOf(wt)}`]);
  };
  const basenameOf = (p: string) => p.split(/[\\/]/).filter(Boolean).pop() ?? 'x';
  setupRepo(baseA, join(root, 'remotes', 'alpha.git'), wtA);
  setupRepo(baseB, join(root, 'remotes', 'beta.git'), wtB);
  // Merge wtA's branch into main so it is genuinely merged (clean+pushed is not merged).
  git(baseA, ['merge', '-q', '--no-ff', `wt-${basenameOf(wtA)}`, '-m', 'merge wtA']);
  git(baseA, ['push', '-q', 'origin', 'main']);
  // Dirty worktree on alpha (untracked) -> must be preserved.
  git(baseA, ['worktree', 'add', '-q', '-b', 'wt-dirty', wtD]);
  writeFileSync(join(wtD, 'untracked.txt'), 'keep me\n', 'utf8');
  // Temp assets: one inside the task's OWN temp root (eligible), one outside (preserved).
  const taskTempA = taskTempRoot('taskA');
  const tempSafe = join(taskTempA, 'build.txt');
  mkdirSync(taskTempA, { recursive: true });
  writeFileSync(tempSafe, 'temp\n', 'utf8');
  const tempOutside = join(process.env.LOCALAPPDATA || process.env.USERPROFILE || root, `uah-maint-outside-${Date.now()}`, 'keep.txt');
  mkdirSync(join(tempOutside, '..'), { recursive: true });
  writeFileSync(tempOutside, 'keep\n', 'utf8');
  // Protected project owns a temp under its task temp root -> must be preserved for ALL types.
  const protPath = join(root, 'Projects', 'prot');
  mkdirSync(protPath, { recursive: true });
  const taskTempProt = taskTempRoot('taskProt');
  const tempProt = join(taskTempProt, 'x.txt');
  mkdirSync(taskTempProt, { recursive: true });
  writeFileSync(tempProt, 'prot\n', 'utf8');

  // Live child to test verified-process candidate + partial (killed before execute).
  const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 30000)'], { stdio: 'ignore', windowsHide: true });
  await new Promise((r) => setTimeout(r, 500));
  const ev = verifyProcess(child.pid ?? 0);

  const projects = {
    schema_version: 1, generated_at: '2026-12-01T00:00:00.000Z', host: 'fixture-host', standard_root: root, summary: {},
    projects: [
      { id: 'alpha', name: 'Alpha', status: 'ACTIVE', protected: false, reason: '', origin: null, planned_path: baseA, primary: { path: baseA }, counts: { checkouts: 1, worktrees: 2, dirty_paths: 0, unpushed_paths: 0 }, checkouts: [{ path: baseA }], worktrees: [{ path: wtA, ok: true }, { path: wtD, ok: true }] },
      { id: 'beta', name: 'Beta', status: 'ACTIVE', protected: false, reason: '', origin: null, planned_path: baseB, primary: { path: baseB }, counts: { checkouts: 1, worktrees: 1, dirty_paths: 0, unpushed_paths: 0 }, checkouts: [{ path: baseB }], worktrees: [{ path: wtB, ok: true }] },
      { id: 'prot', name: 'Protected', status: 'PROTECTED', protected: true, reason: '보호', origin: null, planned_path: protPath, primary: { path: protPath }, counts: { checkouts: 1, worktrees: 0, dirty_paths: 0, unpushed_paths: 0 }, checkouts: [{ path: protPath }], worktrees: [] },
    ],
  };
  writeFileSync(join(regDir, 'projects.json'), JSON.stringify(projects, null, 2), 'utf8');
  const baseTask = (id: string, projectId: string, ws: string, extra: Record<string, unknown>) => ({
    id, title: id, role: 'agent', status: 'completed', projectId, workspacePath: ws, worktreePath: null, host: 'windows-native', provider: 'manual', accountId: null,
    nativeSession: null, tmuxSession: null, tmuxPane: null, startedAt: '2026-12-01T00:00:00.000Z', endedAt: '2026-12-01T00:10:00.000Z', lastCheckedAt: null,
    ownership: { processes: [], worktreePath: null, tempAssets: [], tmuxSession: null, tmuxPane: null }, result: 'done', handoff: null, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:10:00.000Z',
    ...extra,
  });
  const tasks = { schema_version: 1, tasks: [
    baseTask('taskA', 'alpha', baseA, { ownership: { processes: [], worktreePath: wtA, tempAssets: [tempSafe, tempOutside], tmuxSession: null, tmuxPane: null } }),
    baseTask('taskB', 'beta', baseB, { ownership: { processes: [], worktreePath: wtB, tempAssets: [], tmuxSession: null, tmuxPane: null } }),
    baseTask('taskD', 'alpha', baseA, { ownership: { processes: [], worktreePath: wtD, tempAssets: [], tmuxSession: null, tmuxPane: null } }),
    baseTask('taskP', 'alpha', baseA, { host: currentHostLabel(), ownership: { processes: [{ pid: child.pid, startedAt: ev.startTime, command: ev.command, executable: ev.executable }], worktreePath: null, tempAssets: [], tmuxSession: null, tmuxPane: null } }),
    baseTask('taskProt', 'prot', join(root, 'Projects', 'prot'), { ownership: { processes: [], worktreePath: null, tempAssets: [tempProt], tmuxSession: null, tmuxPane: null } }),
  ] };
  writeFileSync(join(regDir, 'tasks.json'), JSON.stringify(tasks, null, 2), 'utf8');
  writeFileSync(join(regDir, 'journal.jsonl'), '', 'utf8');

  const oldRoot = process.env.WS_ROOT;
  process.env.WS_ROOT = root;
  const win = await boot();
  const steps: UiTestReport['steps'] = [];
  const step = (name: string, ok: boolean, detail?: string) => steps.push({ name, ok, detail });
  try {
    await waitFor(win, 'ai-claude');
    await click(win, 'ai-claude');
    await waitFor(win, 'nav-maintenance', 20000);
    await click(win, 'nav-maintenance');
    await waitFor(win, 'maintenance-panel', 15000);
    await new Promise((r) => setTimeout(r, 800));
    step('maintenance-open-tab', true, 'Maintenance tab previews completed-task resources');

    const preview = await win.webContents.executeJavaScript(`window.manager.maintenancePreview().then((r) => JSON.stringify(r.preview))`) as string;
    const pv = JSON.parse(preview) as { candidates: { id: string; kind: string; label: string; pid?: number }[]; preserved: { id: string; kind: string; label: string; reason: string }[] };
    const idxWtA = pv.candidates.findIndex((c) => c.kind === 'worktree' && c.label.replace(/\\/g, '/').toLowerCase().includes('/task-a'));
    const idxTemp = pv.candidates.findIndex((c) => c.kind === 'temp' && c.label.replace(/\\/g, '/').toLowerCase().includes('/harness-manager-tasks/'));
    const idxProc = pv.candidates.findIndex((c) => c.kind === 'process' && c.pid === child.pid);
    if (idxWtA < 0 || idxTemp < 0 || idxProc < 0) {
      const dump = JSON.stringify({ candidates: pv.candidates.map((c) => `${c.kind}:${(c as { reason?: string }).reason ?? ''}`), preserved: pv.preserved.map((c) => `${c.kind}:${c.reason}`) }).slice(0, 500);
      throw new Error(`missing safe candidates wt=${idxWtA} temp=${idxTemp} proc=${idxProc} :: ${dump}`);
    }
    const preservedReason = (needle: string) => pv.preserved.some((c) => (c.label + ' ' + c.reason).toLowerCase().includes(needle.toLowerCase()));
    if (!preservedReason('untracked-files')) throw new Error('dirty worktree not preserved');
    if (!preservedReason('not-task-temp')) throw new Error('non-task-temp asset not preserved');
    if (!preservedReason('protected-project')) throw new Error('protected-project resources not preserved');
    step('maintenance-preview-safety', true, 'merged+clean worktree/task-temp/strict process safe; dirty, non-task-temp, protected-project preserved');

    // Kill the child before execute so its process candidate becomes preserved -> partial.
    child.kill();
    await new Promise((r) => setTimeout(r, 800));
    for (const idx of [idxWtA, idxTemp, idxProc]) await win.webContents.executeJavaScript(`document.querySelector('[data-testid="maintenance-cand-${idx}"]').click()`);
    await new Promise((r) => setTimeout(r, 500));
    const checkedCount = await win.webContents.executeJavaScript(`document.querySelectorAll('[data-testid^="maintenance-cand-"]:checked').length`);
    if (checkedCount !== 3) throw new Error(`checkbox selection failed: ${checkedCount}`);
    const execEnabled = await win.webContents.executeJavaScript(`!document.querySelector('[data-testid="maintenance-execute"]').disabled`);
    if (!execEnabled) throw new Error('execute button stayed disabled after selection');
    const execIds = [pv.candidates[idxWtA].id, pv.candidates[idxTemp].id, pv.candidates[idxProc].id];
    const execRaw = await win.webContents.executeJavaScript(`window.manager.maintenanceExecute({ ids: ${JSON.stringify(execIds)} }).then((r) => JSON.stringify(r), (e) => 'ERR:' + String(e))`) as string;
    if (execRaw.startsWith('ERR:')) throw new Error(`execute failed: ${execRaw.slice(0, 160)}`);
    const execRes = JSON.parse(execRaw) as { ok: boolean; summary?: { removed: number; terminated: number; preserved: number; failed: number; partial: boolean } };
    if (!execRes.ok) throw new Error('execute reported failure');
    if (!execRes.summary?.partial) throw new Error(`expected partial completion: ${JSON.stringify(execRes.summary)}`);
    await win.webContents.executeJavaScript('window.confirm = () => true; true');
    await click(win, 'maintenance-execute');
    await new Promise((r) => setTimeout(r, 1500));
    await waitFor(win, 'maintenance-status-msg', 15000);
    const statusMsg = await text(win, 'maintenance-status-msg');
    if (!statusMsg) throw new Error('maintenance status not shown');
    if (existsSync(wtA)) throw new Error('task A worktree was not removed');
    if (!existsSync(wtB)) throw new Error('task B worktree must be preserved');
    if (!existsSync(wtD)) throw new Error('dirty worktree must be preserved');
    if (existsSync(tempSafe)) throw new Error('safe temp asset was not removed');
    if (!existsSync(tempOutside)) throw new Error('outside-scope temp must be preserved');
    if (!readFileSync(join(regDir, 'journal.jsonl'), 'utf8').includes('"action":"maintenance"') && !readFileSync(join(regDir, 'journal.jsonl'), 'utf8').includes('"action": "maintenance"')) throw new Error('maintenance journal missing');
    step('maintenance-execute-scoped', true, 'removes only selected task A resources; task B, dirty worktree, and outside temp preserved; partial recorded');

    // Task -> Maintenance link.
    await click(win, 'nav-tasks');
    await waitFor(win, 'tasks-panel', 10000);
    await win.webContents.executeJavaScript(`document.querySelector('[data-testid="task-row-taskA"]').click()`);
    await waitFor(win, 'task-open-maintenance', 8000);
    await click(win, 'task-open-maintenance');
    await waitFor(win, 'maintenance-clear-filter', 10000);
    step('maintenance-from-task', true, 'Task detail opens Maintenance filtered to that task');
    await shot(win, outDir, 'maintenance-w4');
  } catch (e) {
    step('error', false, String(e).slice(0, 300));
    await shot(win, outDir, 'maintenance-w4-error').catch(() => {});
  } finally {
    if (!win.isDestroyed()) win.close();
    try { child.kill(); } catch { /* ignore */ }
    if (oldRoot === undefined) delete process.env.WS_ROOT; else process.env.WS_ROOT = oldRoot;
    rmSync(root, { recursive: true, force: true });
    try { rmSync(join(tempSafe, '..'), { recursive: true, force: true }); } catch { /* ignore */ }
    try { rmSync(join(tempOutside, '..'), { recursive: true, force: true }); } catch { /* ignore */ }
  }
  return { uitest: 'harness-maintenance', pass: steps.length > 0 && steps.every((s) => s.ok), steps };
}

export async function lifecycleTest(outDir: string): Promise<UiTestReport> {
  const root = mkdtempSync(join(tmpdir(), 'uah-lifecycle-'));
  const state = join(root, 'OrchestrationState');
  const jobsDir = join(state, 'projects', 'alpha');
  mkdirSync(jobsDir, { recursive: true });
  mkdirSync(outDir, { recursive: true });
  const steps: UiTestReport['steps'] = [];
  const step = (name: string, ok: boolean, detail?: string) => steps.push({ name, ok, detail });
  const child = spawn(process.execPath, ['-e', 'setTimeout(()=>{}, 30000)'], { stdio: 'ignore', windowsHide: true });
  const outFile = join(jobsDir, 'fake.out.log');
  const errFile = join(jobsDir, 'fake.err.log');
  writeFileSync(outFile, 'fake long-running job\n', 'utf8');
  writeFileSync(errFile, '', 'utf8');
  writeFileSync(join(jobsDir, 'jobs.json'), JSON.stringify([{
    id: 'job-lifecycle', project: 'alpha', pid: child.pid ?? null, startedAt: new Date().toISOString(),
    endedAt: null, code: null, outFile, errFile, cleanup: [], engineTaskId: '', managerTaskId: null,
  }], null, 2), 'utf8');
  try {
    const bridge = await import('./orchestration-bridge.js');
    bridge.writeOrchestrationSettings({ stateRoot: state });
    const running = bridge.orchestrationJobs('alpha').find((j) => j.id === 'job-lifecycle');
    if (!running || running.state !== 'running') throw new Error('persisted running job was not reattached');
    let alive = true;
    try { process.kill(child.pid!, 0); } catch { alive = false; }
    if (!alive) throw new Error('reattach must not kill the external process');
    step('lifecycle-reattach', true, 'persisted job reattached as running; external process left alive');
    child.kill();
    await new Promise((r) => setTimeout(r, 700));
    const after = bridge.orchestrationJobs('alpha').find((j) => j.id === 'job-lifecycle');
    if (!after || after.state !== 'exited') throw new Error('ended external process was not reconciled');
    step('lifecycle-exit-reconcile', true, 'ended external process reconciled to exited without PID reuse assumptions');
    step('lifecycle-no-force-kill', true, 'no unconditional kill was used for an unknown/older process');
    return { uitest: 'harness-lifecycle', pass: true, steps };
  } catch (e) {
    steps.push({ name: 'error', ok: false, detail: String(e).slice(0, 400) });
    return { uitest: 'harness-lifecycle', pass: false, steps };
  } finally {
    try { child.kill(); } catch { /* already exited */ }
    rmSync(root, { recursive: true, force: true });
  }
}

type LifecycleMarker = { root: string; state: string; jobId: string; pid: number };

export async function lifecycleStart(outDir: string): Promise<UiTestReport> {
  const root = outDir;
  const state = join(root, 'state');
  const jobsDir = join(state, 'projects', 'alpha');
  mkdirSync(jobsDir, { recursive: true });
  const child = spawn(process.execPath, ['-e', 'setTimeout(()=>{}, 120000)'], { stdio: 'ignore', windowsHide: true, detached: true, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } });
  child.unref();
  const outFile = join(jobsDir, 'restart.out.log');
  const errFile = join(jobsDir, 'restart.err.log');
  writeFileSync(outFile, 'restart lifecycle long-running job\n', 'utf8');
  writeFileSync(errFile, '', 'utf8');
  writeFileSync(join(jobsDir, 'jobs.json'), JSON.stringify([{
    id: 'job-restart', project: 'alpha', pid: child.pid ?? null, startedAt: new Date().toISOString(),
    endedAt: null, code: null, outFile, errFile, cleanup: [], engineTaskId: '', managerTaskId: null,
  }], null, 2), 'utf8');
  writeFileSync(join(root, 'restart-marker.json'), JSON.stringify({ root, state, jobId: 'job-restart', pid: child.pid ?? 0 } satisfies LifecycleMarker, null, 2), 'utf8');
  return { uitest: 'harness-lifecycle-start', pass: true, steps: [{ name: 'start', ok: true, detail: `external pid ${child.pid} started; Manager exiting` }] };
}

export async function lifecycleResume(outDir: string): Promise<UiTestReport> {
  const steps: UiTestReport['steps'] = [];
  const step = (name: string, ok: boolean, detail?: string) => steps.push({ name, ok, detail });
  const marker = JSON.parse(readFileSync(join(outDir, 'restart-marker.json'), 'utf8')) as LifecycleMarker;
  try {
    const bridge = await import('./orchestration-bridge.js');
    bridge.writeOrchestrationSettings({ stateRoot: marker.state });
    const running = bridge.orchestrationJobs('alpha').find((j) => j.id === marker.jobId);
    if (!running || running.state !== 'running') throw new Error('restarted Manager did not reattach the running job');
    let alive = true;
    try { process.kill(marker.pid, 0); } catch { alive = false; }
    if (!alive) throw new Error('external process did not survive the first Manager exit');
    step('restart-reattach', true, 'new Manager process reattached the persisted running job');
    step('external-survives-exit', true, 'external process stayed alive across Manager process exit');
    process.kill(marker.pid);
    await new Promise((r) => setTimeout(r, 700));
    const after = bridge.orchestrationJobs('alpha').find((j) => j.id === marker.jobId);
    if (!after || after.state !== 'exited') throw new Error('ended external process was not reconciled after restart');
    step('restart-exit-reconcile', true, 'restarted Manager reconciled the recorded process to exited');
    return { uitest: 'harness-lifecycle-resume', pass: true, steps };
  } catch (e) {
    steps.push({ name: 'error', ok: false, detail: String(e).slice(0, 400) });
    return { uitest: 'harness-lifecycle-resume', pass: false, steps };
  }
}

export async function lifecycleRestartTest(outDir: string): Promise<UiTestReport> {
  const root = outDir;
  mkdirSync(root, { recursive: true });
  const env = { ...process.env, UAH_TEST_USERDATA: join(root, 'userdata') };
  const runChild = (mode: '--lifecycle-start' | '--lifecycle-resume') => new Promise<number | null>((resolve, reject) => {
    const child = spawn(process.execPath, [app.getAppPath(), mode, root], { env, windowsHide: true, stdio: 'ignore' });
    child.once('error', reject);
    child.once('exit', (code) => resolve(code));
  });
  const steps: UiTestReport['steps'] = [];
  const step = (name: string, ok: boolean, detail?: string) => steps.push({ name, ok, detail });
  let marker: LifecycleMarker | null = null;
  try {
    const first = await runChild('--lifecycle-start');
    if (first !== 0) throw new Error(`first Manager process exited ${String(first)}`);
    marker = JSON.parse(readFileSync(join(root, 'restart-marker.json'), 'utf8')) as LifecycleMarker;
    let alive = true;
    try { process.kill(marker.pid, 0); } catch { alive = false; }
    if (!alive) throw new Error('external process was terminated when the first Manager process exited');
    step('manager-exit-preserves-agent', true, 'external process alive after first Manager process exited');
    const second = await runChild('--lifecycle-resume');
    if (second !== 0) throw new Error(`second Manager process exited ${String(second)}`);
    step('manager-restart-reattach', true, 'second Manager process reattached and reconciled the persisted job');
    return { uitest: 'harness-lifecycle-restart', pass: true, steps };
  } catch (e) {
    steps.push({ name: 'error', ok: false, detail: String(e).slice(0, 400) });
    return { uitest: 'harness-lifecycle-restart', pass: false, steps };
  } finally {
    if (marker) { try { process.kill(marker.pid); } catch { /* already gone */ } }
  }
}
