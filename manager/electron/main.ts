// Harness Manager shell. Compact window, IPC scan bridge, headless smoke test.
// No model calls or hook execution. Explicit file writes use the scan allowlist,
// change hash, format validation, and local backup in files.ts.
import { app, BrowserWindow, dialog, ipcMain } from 'electron';
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { join, dirname, win32, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir, tmpdir } from 'node:os';
import { Worker } from 'node:worker_threads';
import { scanClaude, scanSettingsLayers } from './scan.js';
import { scanCodex, scanOpencode } from './providers.js';
import { codexAgentTest, hookTest, improvementTest, inspectorTest, lifecycleRestartTest, lifecycleResume, lifecycleStart, lifecycleTest, maintenanceTest, mcpTest, memoryTest, openCodeMcpTest, remoteHostTest, shotTour, tasksTest, translationTest, uiTest, workspaceTest } from './shots.js';
import { readManaged, writeManaged, createManaged, deleteManaged, listBackups, restoreBackup } from './files.js';
import { buildPolicy, checkEdit, checkCreate, checkDelete, type EditPolicy } from './policy.js';
import { currentProviderConfigHome } from './environment.js';
import { discoverCodexProfiles, readCodexProfileRegistry, registerCodexProfile, unregisterCodexProfile } from './profiles.js';
import { buildExecutionTargets, defaultWslHomePickerPath, discoverWslDistributions, readWslHomeRegistry, unregisterWslHome, validateWslHome, wslShareRoot, type ExecutionTarget } from './targets.js';
import type { RuntimeEnvironment } from './environment.js';
import { addRemoteHost, discoverSshAliases, readRemoteHosts, sshConfigPath, writeRemoteHosts, remoteVirtualPath } from './remote-hosts.js';
import { remoteFileOperation, remoteRawPath, remoteRequest, scanRemote } from './remote-scan.js';
import { parseAdvisorReport, parseAdvisorDraftResult, type AdvisorCheck, type AdvisorProvider, type AdvisorReport } from './advisor.js';
import { buildAdvisorPayload, buildDraftPrompt, scrubAdvisorText, type AdvisorSource } from './advisor-shared.js';
import { buildTranslationPrompt, buildExplainPrompt, translationCacheKey, lookupTranslationCache, pruneTranslationCache, TRANSLATION_MAX_INPUT_CHARS, TRANSLATION_MAX_OUTPUT_CHARS, type TranslationCacheEntry, type TranslationLang, type TranslationMode } from './translation.js';
import { advisorCli, cancelAdvisorRun, runClaudeAdvisor, runExternalAdvisor } from './advisor-runtime.js';
import type { ImprovementProposal } from './improvement.js';
import { coerceEngine, engineCacheScope, parseEngineSettings, type EngineSettings, type TranslationEngine } from './engines.js';
import { disposeLocalModel, installLocalModel, localStatus, readLocalState, removeLocalModel, runLocalSelfTest, translateDocumentLocal } from './local-mt.js';
import { chooseRoot as chooseWorkspaceRoot, getState as getWorkspaceState, gitStatusForProject, journalTail as workspaceJournalTail, launchProject as launchWorkspaceProject, openProject as openWorkspaceProject, planProjectLaunch, registerProject as registerWorkspaceProject, search as searchWorkspace, updatePlannedPath as updateWorkspacePlannedPath } from './workspace-store.js';
import { getTasksState, createTaskRecord, updateTaskRecord, completeTaskRecord, verifyTaskOwnership, linkProcessToTask, filterTasks as filterTaskList, ownedResources as taskOwnedResources } from './tasks-store.js';
import { executeMaintenance, previewMaintenance } from './maintenance-store.js';
import { orchestrationControl, orchestrationDecide, orchestrationDelivery, orchestrationDecisions, orchestrationJob, orchestrationJobs, orchestrationLinkProject, orchestrationLiveCheck, orchestrationLiveConfigTemplate, orchestrationNativeCheck, orchestrationNativePlan, orchestrationOverview, orchestrationStart, orchestrationStartLive, orchestrationStartNative, orchestrationStatus, orchestrationTree, orchestrationWorkers, resolveCli, writeOrchestrationSettings } from './orchestration-bridge.js';
import { inspectHarnessAssets } from './harness-assets.js';
import { checkForUpdates, downloadUpdate, openReleasePage } from './update.js';

const here = dirname(fileURLToPath(import.meta.url));
const APP_START = Date.now();

// Automated UI fixtures can isolate Electron's profile registry and other app
// metadata from the user's real Manager installation.
const fixtureFlag = process.argv.findIndex((a) => /^--(?:improvement|translation|local-mt(?:-install|-dispose)?|inspector|lifecycle(?:-restart)?|tasks|workspace|maintenance|advisor|ui|mcp|hook|memory|codex-agent|open-code-mcp|remote-host)-test$/.test(a));
if (!process.env.UAH_TEST_USERDATA && fixtureFlag >= 0) {
  const out = process.argv[fixtureFlag + 1];
  process.env.UAH_TEST_USERDATA = join(out && !out.startsWith('--') ? dirname(out) : tmpdir(), `uah-fixture-userdata-${process.pid}`);
}
if (process.env.UAH_TEST_USERDATA) {
  mkdirSync(process.env.UAH_TEST_USERDATA, { recursive: true });
  app.setPath('userData', process.env.UAH_TEST_USERDATA);
}

// Path allowlist from the latest scan. Reads/writes/creates/restores are
// refused unless the path was discovered as an editable official file/dir.
let policy: EditPolicy = { files: new Set(), removable: new Set(), createFiles: new Set(), skillRoots: new Set(), agentRoots: new Set(), ruleRoots: new Set(), memoryRoots: new Set() };
let scanVersion = 0;
function gateEdit(path: string) {
  const c = checkEdit(String(path), policy);
  if (c.ok) return;
  const knownCreateShape = checkCreate(String(path), policy);
  if (!knownCreateShape.ok) throw new Error(c.reason);
}
function gateCreate(path: string) {
  const c = checkCreate(String(path), policy);
  if (!c.ok) throw new Error(c.reason);
}
function gateRestore(path: string) {
  const edit = checkEdit(String(path), policy);
  if (edit.ok) return;
  const create = checkCreate(String(path), policy);
  if (!create.ok) throw new Error(create.reason);
}
function gateDelete(path: string) {
  const c = checkDelete(String(path), policy);
  if (!c.ok) throw new Error(c.reason);
}

function codexProfileRegistryPath() { return join(app.getPath('userData'), 'codex-profiles.json'); }
function wslHomeRegistryPath() { return join(app.getPath('userData'), 'wsl-homes.json'); }
function sshHostRegistryPath() { return join(app.getPath('userData'), 'ssh-hosts.json'); }
function executionTargets(): ExecutionTarget[] {
  const distros = new Set(discoverWslDistributions().map((x) => x.name.toLocaleLowerCase('en-US')));
  const records = readWslHomeRegistry(wslHomeRegistryPath()).flatMap((record) => {
    if (!distros.has(record.distribution.toLocaleLowerCase('en-US'))) return [];
    try {
      const validated = validateWslHome(record.distribution, record.homePath, () => true);
      return validated.linuxHome === record.linuxHome ? [validated] : [];
    } catch { return []; }
  });
  const local = buildExecutionTargets(homedir(), records);
  const hosts = readRemoteHosts(sshHostRegistryPath());
  const stateLabel: Record<string, string> = { 'not-checked': '확인 전', offline: '오프라인', 'auth-required': 'SSH 인증 필요', 'permission-denied': '권한 부족', timeout: '연결 시간 초과', 'agent-unavailable': '원격 Node 필요' };
  return [...local, ...hosts.map((host) => ({ id: host.id, kind: 'ssh-native' as const, label: `${host.label} · ${host.platform === 'macos' ? 'macOS' : host.platform === 'linux' ? 'Linux' : 'SSH'}${host.state === 'online' ? '' : ` · ${stateLabel[host.state] ?? host.state}`}`, homePath: host.homePath ? remoteVirtualPath(host.alias, host.homePath) : remoteVirtualPath(host.alias, '/'), runtimeHome: host.homePath ?? '/', sshAlias: host.alias, connectionState: stateLabel[host.state] ?? host.state }))];
}
function executionTarget(id?: string | null): ExecutionTarget {
  const target = executionTargets().find((x) => x.id === (id || 'windows-native'));
  if (!target) throw new Error('execution-target-not-registered');
  return target;
}
function runIoWorker<T>(workerData: unknown, timeoutMs = 30000): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const worker = new Worker(join(here, 'io-worker.js'), { workerData });
    const timer = setTimeout(() => { void worker.terminate(); reject(new Error('wsl-filesystem-operation-timeout')); }, timeoutMs);
    worker.once('message', (message: { ok: boolean; result?: T; error?: string }) => {
      clearTimeout(timer);
      void worker.terminate();
      if (message.ok) resolve(message.result as T); else reject(new Error(message.error ?? 'filesystem-operation-failed'));
    });
    worker.once('error', (error) => { clearTimeout(timer); reject(error); });
    worker.once('exit', (code) => { if (code !== 0) { clearTimeout(timer); reject(new Error(`filesystem-worker-exit-${code}`)); } });
  });
}
function isWslShare(path: string) { return path.toLocaleLowerCase('en-US').startsWith('\\\\wsl$\\'); }
function codexProfiles(targetId?: string | null) {
  const target = executionTarget(targetId);
  const wsl = target.kind === 'wsl';
  const registered = readCodexProfileRegistry(codexProfileRegistryPath()).filter((record) => {
    const rel = win32.relative(win32.resolve(target.homePath), win32.resolve(record.path));
    return !rel.startsWith('..') && !win32.isAbsolute(rel);
  });
  const profiles = discoverCodexProfiles({ home: target.homePath, platform: process.platform, env: wsl ? {} : process.env, registered });
  return profiles.filter((profile) => !/\\appdata\\roaming\\orca\\codex-accounts\\/i.test(profile.path));
}

ipcMain.handle('manager:targets', () => executionTargets());
ipcMain.handle('manager:add-ssh-host', (_e, alias: string, label?: string) => {
  const known = new Set(discoverSshAliases().map((x) => x.toLowerCase()));
  if (!known.has(String(alias).toLowerCase())) throw new Error('ssh-alias-not-found-in-user-config');
  const path = sshHostRegistryPath();
  writeRemoteHosts(path, addRemoteHost(readRemoteHosts(path), alias, label));
  return executionTargets();
});
ipcMain.handle('manager:check-ssh-host', async (_e, id: string) => {
  const hosts = readRemoteHosts(sshHostRegistryPath());
  const host = hosts.find((x) => x.id === String(id));
  if (!host) throw new Error('ssh-host-not-registered');
  try {
    const info = await remoteRequest(host.alias, { op: 'ping' }, sshConfigPath(), 12000);
    host.state = 'online'; host.checkedAt = new Date().toISOString(); host.platform = info.platform;
    host.homePath = info.home;
    host.label = host.label || host.alias;
  } catch (e) {
    const m = String(e); host.state = m.includes('auth-required') ? 'auth-required' : m.includes('permission-denied') ? 'permission-denied' : m.includes('timeout') ? 'timeout' : m.includes('agent-unavailable') ? 'agent-unavailable' : 'offline'; host.checkedAt = new Date().toISOString();
  }
  writeRemoteHosts(sshHostRegistryPath(), hosts);
  return executionTargets();
});
ipcMain.handle('manager:remove-ssh-host', (_e, id: string) => {
  const path = sshHostRegistryPath();
  writeRemoteHosts(path, readRemoteHosts(path).filter((host) => host.id !== String(id)));
  return executionTargets();
});
ipcMain.handle('manager:pick-project-directory', async () => {
  const picked = await dialog.showOpenDialog({ title: '프로젝트 폴더 선택', properties: ['openDirectory'] });
  return picked.canceled ? null : picked.filePaths[0] ?? null;
});
ipcMain.handle('manager:wsl-distributions', () => discoverWslDistributions());
ipcMain.handle('manager:register-wsl-home', async (_e, distribution: string, homePath?: string | null) => {
  const distro = discoverWslDistributions().find((x) => x.name.toLocaleLowerCase('en-US') === String(distribution).toLocaleLowerCase('en-US'));
  if (!distro) throw new Error('wsl-distribution-not-registered');
  let selectedPath = homePath?.trim();
  if (!selectedPath) {
    const picked = await dialog.showOpenDialog({ title: 'WSL 사용자 홈 폴더 선택', defaultPath: defaultWslHomePickerPath(distro.name), properties: ['openDirectory'] });
    if (picked.canceled || !picked.filePaths[0]) return executionTargets();
    selectedPath = picked.filePaths[0];
  }
  await runIoWorker({ operation: 'register-wsl-home', registryPath: wslHomeRegistryPath(), distribution: distro.name, homePath: selectedPath }, 60000);
  return executionTargets();
});
ipcMain.handle('manager:unregister-wsl-home', (_e, id: string) => {
  const target = executionTargets().find((item) => item.id === String(id));
  const baseId = target?.kind === 'wsl-windows-wrapper' ? target.id.replace(/:windows-wrappers$/, '') : String(id);
  unregisterWslHome(wslHomeRegistryPath(), baseId);
  return executionTargets();
});
ipcMain.handle('manager:codex-profiles', async (_e, targetId?: string) => {
  const target = executionTarget(targetId);
  if (target.kind === 'ssh-native') {
    const result = await remoteRequest(target.sshAlias!, { op: 'profiles' }, sshConfigPath(), 15000);
    return result.map((profile: any) => ({ ...profile, path: remoteVirtualPath(target.sshAlias!, profile.path) }));
  }
  if (target.kind !== 'wsl') return codexProfiles(target.id);
  const registered = readCodexProfileRegistry(codexProfileRegistryPath()).filter((record) => {
    const rel = win32.relative(win32.resolve(target.homePath), win32.resolve(record.path));
    return !rel.startsWith('..') && !win32.isAbsolute(rel);
  });
  return runIoWorker({ operation: 'codex-profiles', home: target.homePath, platform: process.platform, env: {}, registered }, 60000);
});
ipcMain.handle('manager:register-codex-profile', async (_e, name?: string, targetId?: string, profilePath?: string) => {
  const target = executionTarget(targetId);
  if (target.kind === 'ssh-native') throw new Error('remote-codex-profile-registration-unsupported');
  const pickedPath = profilePath?.trim();
  const picked = pickedPath ? { canceled: false, filePaths: [pickedPath] } : await dialog.showOpenDialog({ title: 'Codex home 폴더 선택', defaultPath: target.homePath, properties: ['openDirectory'] });
  if (!picked.canceled && picked.filePaths[0]) {
    const rel = win32.relative(win32.resolve(target.homePath), win32.resolve(picked.filePaths[0]));
    if (!rel || rel.startsWith('..') || win32.isAbsolute(rel)) throw new Error('codex-profile-outside-selected-home');
    if (isWslShare(picked.filePaths[0])) await runIoWorker({ operation: 'register-codex-profile', registryPath: codexProfileRegistryPath(), homePath: picked.filePaths[0], platform: process.platform, name }, 60000);
    else registerCodexProfile(codexProfileRegistryPath(), picked.filePaths[0], process.platform, name);
  }
  return codexProfiles(target.id);
});
ipcMain.handle('manager:unregister-codex-profile', (_e, profileId: string, targetId?: string) => {
  unregisterCodexProfile(codexProfileRegistryPath(), String(profileId), process.platform);
  return codexProfiles(targetId);
});

async function scanWsl(provider: 'claude' | 'codex' | 'opencode', target: ExecutionTarget, projects: string[], configHome: string) {
  const runtime: RuntimeEnvironment = { platform: 'linux', kind: 'wsl', label: `WSL Native · ${target.distribution}`, home: target.runtimeHome };
  const relativeCli = provider === 'claude' ? '.local/share/uah/toolchain/claude-home/.local/bin/claude'
    : provider === 'opencode' ? '.local/share/uah/toolchain/npm/bin/opencode'
      : '.local/share/uah/toolchain/npm/bin/codex';
  const cliPath = posix.join(target.runtimeHome, relativeCli);
  const cli = { found: null, path: cliPath, version: null, error: '로컬 인수인계 기록의 경로입니다. Windows Native 앱에서 Linux CLI를 실행하지 않았으므로 현재 존재·버전은 확인되지 않았습니다.' };
  return await new Promise<ReturnType<typeof scanClaude>>((resolve, reject) => {
    const worker = new Worker(join(here, 'scan-worker.js'), { workerData: { provider, home: target.homePath, configHome, projects, options: { runtime, cli, queryCli: false, queryMcp: false } } });
    const timer = setTimeout(() => { void worker.terminate(); reject(new Error('wsl-filesystem-scan-timeout')); }, 90000);
    worker.once('message', (message: { ok: boolean; result?: ReturnType<typeof scanClaude>; error?: string }) => {
      clearTimeout(timer);
      void worker.terminate();
      if (message.ok && message.result) resolve(message.result); else reject(new Error(message.error ?? 'wsl-scan-failed'));
    });
    worker.once('error', (error) => { clearTimeout(timer); reject(error); });
  });
}

function scanWslWindowsWrapper(provider: 'claude' | 'codex' | 'opencode', target: ExecutionTarget, projects: string[], configHome: string) {
  const wrapper = target.wrappers?.[provider];
  const cli = { found: wrapper ? true : false, path: wrapper?.executable ?? null, version: null,
    error: wrapper ? `WSL 별칭 경로를 읽었습니다 (${provider === 'codex' ? target.wrappers?.codex?.profiles.map((p) => p.alias).join(', ') : ('alias' in wrapper ? wrapper.alias : '')}). GUI에서 CLI를 실행하지 않았습니다.` : '이 WSL 홈에서 해당 Windows CLI 래퍼를 찾지 못했습니다.' };
  const runtime: RuntimeEnvironment = {
    platform: 'win32', kind: 'windows', label: `WSL → Windows CLI wrapper · ${target.distribution}`,
    home: target.homePath, invocationHome: target.runtimeHome,
  };
  const options = { runtime, cli, queryCli: false, queryMcp: false };
  if (provider === 'codex') return scanCodex(target.homePath, projects, configHome, options);
  if (provider === 'opencode') return scanOpencode(target.homePath, projects, configHome, options);
  return scanClaude(target.homePath, projects, configHome, options);
}

ipcMain.handle('manager:harness-assets', async () => inspectHarnessAssets());
ipcMain.handle('manager:scan', async (_e, home: string | null, projects: string[], provider?: string, codexHome?: string | null, targetId?: string | null) => {
  const requestVersion = ++scanVersion;
  const target = executionTarget(targetId);
  const h = home ?? target.homePath;
  const ps = Array.isArray(projects) ? projects : [];
  const normalizedProvider = provider === 'codex' || provider === 'opencode' ? provider : 'claude';
  if (target.kind === 'ssh-native') {
    const profile = normalizedProvider === 'codex' && codexHome ? remoteRawPath(codexHome)?.path : undefined;
    if (normalizedProvider === 'codex' && codexHome && !profile) throw new Error('codex-profile-not-registered-for-target');
    const result = await scanRemote(target.sshAlias!, normalizedProvider, ps, profile, sshConfigPath());
    if (requestVersion === scanVersion) policy = buildPolicy(result);
    return result;
  }
  const selected = normalizedProvider === 'codex' && codexHome ? codexProfiles(target.id).find((p) => p.path === codexHome)?.path : undefined;
  if (normalizedProvider === 'codex' && codexHome && !selected) throw new Error('codex-profile-not-registered-for-target');
  const wsl = target.kind === 'wsl';
  const wrapper = target.kind === 'wsl-windows-wrapper';
  const pathJoin = process.platform === 'win32' ? win32.join : join;
  const claudeHome = wsl ? pathJoin(h, '.claude') : wrapper ? win32.join(h, '.claude') : currentProviderConfigHome('claude', h).path;
  const codexRoot = selected ?? (wsl ? pathJoin(h, '.codex') : wrapper ? win32.join(h, '.codex') : currentProviderConfigHome('codex', h).path);
  const opencodeHome = wsl ? pathJoin(h, '.config', 'opencode') : wrapper ? win32.join(h, '.config', 'opencode') : currentProviderConfigHome('opencode', h).path;
  const runtime = wsl ? { platform: 'linux' as const, kind: 'wsl' as const, label: `WSL Native · ${target.distribution}`, home: target.runtimeHome } : undefined;
  const r = wsl
    ? await scanWsl(normalizedProvider, target, ps, normalizedProvider === 'claude' ? claudeHome : normalizedProvider === 'codex' ? codexRoot : opencodeHome)
    : wrapper ? scanWslWindowsWrapper(normalizedProvider, target, ps, normalizedProvider === 'claude' ? claudeHome : normalizedProvider === 'codex' ? codexRoot : opencodeHome)
    : normalizedProvider === 'codex' ? scanCodex(h, ps, codexRoot) : normalizedProvider === 'opencode' ? scanOpencode(h, ps, opencodeHome) : scanClaude(h, ps, claudeHome);
  if (runtime) r.runtime = runtime;
  // Concurrent refreshes must not let an older scan finish last and replace
  // the current file allowlist with stale paths (or remove just-created paths).
  if (requestVersion === scanVersion) policy = buildPolicy(r);
  return r;
});
ipcMain.handle('manager:layers', (_e, home: string | null, project: string | null, targetId?: string | null) => {
  const target = executionTarget(targetId);
  if (target.kind === 'ssh-native') throw new Error('remote-layer-analysis-unsupported');
  const h = home ?? target.homePath;
  const configHome = target.kind === 'wsl' ? win32.join(h, '.claude') : currentProviderConfigHome('claude', h).path;
  const managedPath = target.kind === 'wsl' ? win32.join(wslShareRoot(target.distribution!), 'etc', 'claude-code', 'managed-settings.json') : undefined;
  if (target.kind === 'wsl') return new Promise((resolve, reject) => {
    const worker = new Worker(join(here, 'scan-worker.js'), { workerData: { operation: 'layers', home: h, project: project ?? undefined, configHome, managedConfigPath: managedPath } });
    const timer = setTimeout(() => { void worker.terminate(); reject(new Error('wsl-filesystem-scan-timeout')); }, 60000);
    worker.once('message', (message: { ok: boolean; result?: ReturnType<typeof scanSettingsLayers>; error?: string }) => {
      clearTimeout(timer);
      void worker.terminate();
      if (message.ok && message.result) resolve(message.result); else reject(new Error(message.error ?? 'wsl-layers-scan-failed'));
    });
    worker.once('error', (error) => { clearTimeout(timer); reject(error); });
  });
  return scanSettingsLayers(h, project ?? undefined, configHome, managedPath);
},
);
const advisorChecks = new Set<AdvisorCheck>(['full', 'conflicts', 'memory', 'optimize', 'context', 'skills', 'hooks', 'roles', 'rules', 'tools', 'settings']);
const advisorProviders = new Set<AdvisorProvider>(['claude', 'codex', 'opencode']);
function advisorHistoryPath() { return join(app.getPath('userData'), 'advisor-history.json'); }
function advisorHistory(): AdvisorReport[] {
  try {
    const value = JSON.parse(readFileSync(advisorHistoryPath(), 'utf8'));
    return Array.isArray(value) ? value.slice(0, 20) as AdvisorReport[] : [];
  } catch { return []; }
}
function saveAdvisorReport(report: AdvisorReport) {
  const rows = [report, ...advisorHistory().filter((existing) => existing.id !== report.id)].slice(0, 20);
  writeFileSync(advisorHistoryPath(), JSON.stringify(rows, null, 2), 'utf8');
  return rows;
}
function safeAdvisorInput(input: unknown): { provider: AdvisorProvider; check: AdvisorCheck } {
  if (!input || typeof input !== 'object') throw new Error('advisor-input-invalid');
  const value = input as Record<string, unknown>;
  if (!advisorProviders.has(value.provider as AdvisorProvider) || !advisorChecks.has(value.check as AdvisorCheck)) throw new Error('advisor-input-invalid');
  return { provider: value.provider as AdvisorProvider, check: value.check as AdvisorCheck };
}
function safeAdvisorSourceIds(value: Record<string, unknown>) {
  if (!Array.isArray(value.sourceIds) || value.sourceIds.length > 120 || value.sourceIds.some((id) => typeof id !== 'string' || id.length > 80)) throw new Error('advisor-source-list-invalid');
  return [...new Set(value.sourceIds as string[])];
}
function safeAdvisorSources(value: unknown): AdvisorSource[] {
  if (!Array.isArray(value) || value.length > 120) throw new Error('advisor-source-list-invalid');
  return value.map((item) => {
    if (!item || typeof item !== 'object') throw new Error('advisor-source-invalid');
    const row = item as Record<string, unknown>;
    if (typeof row.id !== 'string' || !/^src-\d{1,3}$/.test(row.id) || typeof row.title !== 'string' || typeof row.kind !== 'string' || typeof row.scope !== 'string' || typeof row.content !== 'string' || row.content.length > 256_000) throw new Error('advisor-source-invalid');
    const path = row.path === undefined ? undefined : typeof row.path === 'string' && row.path.length <= 1024 && !/[\x00-\x1f]/.test(row.path) ? row.path : null;
    if (path === null) throw new Error('advisor-source-invalid');
    return { id: row.id, title: row.title.slice(0, 120), kind: row.kind.slice(0, 40), scope: row.scope.slice(0, 60), content: row.content, ...(path ? { path } : {}) };
  });
}
function safeImportSourceIds(value: Record<string, unknown>) {
  if (!Array.isArray(value.sourceIds) || value.sourceIds.length > 120 || value.sourceIds.some((id) => typeof id !== 'string' || id.length > 80)) throw new Error('advisor-source-list-invalid');
  return [...new Set(value.sourceIds as string[])];
}
ipcMain.handle('manager:advisor-history', () => advisorHistory());
const improvementKinds = new Set(['merge-duplicate', 'fix-reference', 'new-draft', 'keep-and-verify', 'review-only', 'advisor-suggestion']);
const improvementStatuses = new Set(['draft', 'approved', 'applied', 'held', 'rejected']);
function improvementHistoryPath() { return join(app.getPath('userData'), 'improvement-history.json'); }
function improvementHistory(): ImprovementProposal[] {
  try {
    const value = JSON.parse(readFileSync(improvementHistoryPath(), 'utf8'));
    return Array.isArray(value) ? value.slice(0, 100) as ImprovementProposal[] : [];
  } catch { return []; }
}
function safeImprovementProposal(input: unknown): ImprovementProposal {
  if (!input || typeof input !== 'object') throw new Error('improvement-invalid');
  const row = input as Record<string, unknown>;
  if (typeof row.id !== 'string' || row.id.length > 120 || !improvementKinds.has(row.kind as string) || !improvementStatuses.has(row.status as string)) throw new Error('improvement-invalid');
  if (typeof row.title !== 'string' || typeof row.problem !== 'string' || typeof row.reason !== 'string' || typeof row.expectedEffect !== 'string') throw new Error('improvement-invalid');
  if (!Array.isArray(row.evidence) || !Array.isArray(row.targetPaths) || !Array.isArray(row.needsCheck)) throw new Error('improvement-invalid');
  for (const list of [row.evidence, row.targetPaths, row.needsCheck]) {
    if ((list as unknown[]).length > 30 || (list as unknown[]).some((item) => typeof item !== 'string' || item.length > 1200)) throw new Error('improvement-invalid');
  }
  for (const text of [row.beforeText, row.afterText]) {
    if (text !== undefined && (typeof text !== 'string' || text.length > 256_000)) throw new Error('improvement-too-large');
  }
  if (typeof row.provider !== 'string' || typeof row.scope !== 'string' || typeof row.findingCode !== 'string' || typeof row.findingId !== 'string') throw new Error('improvement-invalid');
  if (typeof row.editable !== 'boolean' || typeof row.preserveExisting !== 'boolean') throw new Error('improvement-invalid');
  return input as ImprovementProposal;
}
ipcMain.handle('manager:improvement-history', () => improvementHistory());
ipcMain.handle('manager:improvement-save', (_e, input: unknown) => {
  const proposal = safeImprovementProposal(input);
  const rows = [proposal, ...improvementHistory().filter((existing) => existing.id !== proposal.id)].slice(0, 100);
  writeFileSync(improvementHistoryPath(), JSON.stringify(rows, null, 2), 'utf8');
  return rows;
});
ipcMain.handle('manager:advisor-cancel', (_e, runId: string) => cancelAdvisorRun(String(runId).slice(0, 100)));
ipcMain.handle('manager:advisor-import', (_e, input: unknown) => {
  const value = input && typeof input === 'object' ? input as Record<string, unknown> : {};
  const safe = safeAdvisorInput(value);
  if (typeof value.raw !== 'string' || value.raw.length > 512_000) throw new Error('advisor-import-too-large');
  const report = parseAdvisorReport(value.raw, { ...safe, sourceIds: safeImportSourceIds(value), mode: 'manual-import' });
  saveAdvisorReport(report);
  return report;
});
ipcMain.handle('manager:advisor-run', async (_e, input: unknown) => {
  const value = input && typeof input === 'object' ? input as Record<string, unknown> : {};
  const safe = safeAdvisorInput(value);
  if (value.targetId !== 'windows-native') throw new Error('advisor-manual-only-for-selected-environment');
  if (typeof value.runId !== 'string' || !/^[A-Za-z0-9_-]{8,100}$/.test(value.runId)) throw new Error('advisor-run-id-invalid');
  const sources = safeAdvisorSources(value.sources);
  const payload = buildAdvisorPayload({ provider: safe.provider, check: safe.check, sources, includeMemory: value.includeMemory === true });
  if (payload.content.length > 64_000 || payload.sourceIds.length === 0) throw new Error('advisor-payload-empty-or-too-large');
  const model = typeof value.model === 'string' && value.model.trim() ? value.model.trim().slice(0, 200) : null;
  if (model && /[\0\r\n]/.test(model)) throw new Error('advisor-model-invalid');
  const accountHome = typeof value.accountHome === 'string' && value.accountHome.trim() ? value.accountHome.trim() : null;
  if (accountHome && (/[\0\r\n]/.test(accountHome) || accountHome.length > 1024 || !existsSync(accountHome))) throw new Error('advisor-account-home-invalid');
  let result: { stdout: string; stderr: string };
  if (safe.provider === 'claude') {
    const cli = scanClaude(homedir()).cli;
    result = await runClaudeAdvisor({ runId: value.runId, targetId: 'windows-native', cliPath: cli.path, prompt: payload.content, check: safe.check, model });
  } else {
    const cliPath = advisorCli(safe.provider);
    if (!cliPath) throw new Error(`advisor-manual-only:${safe.provider}-cli-not-found`);
    result = await runExternalAdvisor({ runId: value.runId, provider: safe.provider, cliPath, prompt: payload.content, model, accountHome: safe.provider === 'codex' ? accountHome : null });
  }
  const report = parseAdvisorReport(result.stdout, { ...safe, sourceIds: payload.sourceIds, mode: 'direct' });
  saveAdvisorReport(report);
  return report;
});
const translationModes = new Set<TranslationMode>(['translate', 'explain']);
const translationLangs = new Set<TranslationLang>(['ko']);
function translationCachePath() { return join(app.getPath('userData'), 'translation-cache.json'); }
function engineSettingsPath() { return join(app.getPath('userData'), 'translation-engine.json'); }
function readEngineSettings(): EngineSettings {
  try {
    return parseEngineSettings(JSON.parse(readFileSync(engineSettingsPath(), 'utf8')) as unknown);
  } catch { return parseEngineSettings(null); }
}
function writeEngineSettings(next: EngineSettings): EngineSettings {
  writeFileSync(engineSettingsPath(), JSON.stringify(next, null, 2), 'utf8');
  return next;
}
// Reconcile the stored installed-model version with what is actually on disk.
function currentEngineSettings(): EngineSettings {
  const settings = readEngineSettings();
  const state = readLocalState();
  return { ...settings, localModelVersion: state?.version ?? null };
}
function engineScope(): string {
  const s = currentEngineSettings();
  return engineCacheScope(s.engine, s.localModelVersion);
}
function readTranslationCache(): Record<string, TranslationCacheEntry> {
  try {
    const value = JSON.parse(readFileSync(translationCachePath(), 'utf8')) as unknown;
    if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, TranslationCacheEntry>;
  } catch { /* start empty on missing/corrupt cache */ }
  return {};
}
function safeTranslationKey(input: unknown): { provider: AdvisorProvider; accountId: string; docId: string; path: string; lang: TranslationLang; mode: TranslationMode } {
  if (!input || typeof input !== 'object') throw new Error('translation-input-invalid');
  const value = input as Record<string, unknown>;
  if (!advisorProviders.has(value.provider as AdvisorProvider)) throw new Error('translation-input-invalid');
  if (typeof value.accountId !== 'string' || value.accountId.length > 200) throw new Error('translation-input-invalid');
  if (typeof value.docId !== 'string' || value.docId.length === 0 || value.docId.length > 300) throw new Error('translation-input-invalid');
  if (typeof value.path !== 'string' || value.path.length === 0 || value.path.length > 1024) throw new Error('translation-input-invalid');
  if (!translationLangs.has(value.lang as TranslationLang) || !translationModes.has(value.mode as TranslationMode)) throw new Error('translation-input-invalid');
  return { provider: value.provider as AdvisorProvider, accountId: value.accountId, docId: value.docId.slice(0, 300), path: value.path, lang: value.lang as TranslationLang, mode: value.mode as TranslationMode };
}
ipcMain.handle('manager:workspace-get', async () => getWorkspaceState());
ipcMain.handle('manager:workspace-choose-root', async () => {
  const picked = await dialog.showOpenDialog({ title: 'Workspace Registry 루트 폴더 선택 (Registry/projects.json 포함)', properties: ['openDirectory'] });
  if (picked.canceled || !picked.filePaths[0]) return { state: getWorkspaceState(), canceled: true as const };
  return { state: chooseWorkspaceRoot(picked.filePaths[0]), canceled: false as const };
});
ipcMain.handle('manager:workspace-clear-root', async () => chooseWorkspaceRoot(null));
ipcMain.handle('manager:workspace-search', async (_e, query: unknown, status: unknown, protectedOnly: unknown) =>
  searchWorkspace(typeof query === 'string' ? query.slice(0, 200) : '', typeof status === 'string' ? status.slice(0, 40) : undefined, protectedOnly === true));
ipcMain.handle('manager:workspace-register', async (_e, input: unknown) => {
  const value = input && typeof input === 'object' ? input as Record<string, unknown> : {};
  const result = registerWorkspaceProject({
    id: typeof value.id === 'string' ? value.id.slice(0, 120) : '',
    name: typeof value.name === 'string' ? value.name.slice(0, 200) : undefined,
    origin: typeof value.origin === 'string' ? value.origin.slice(0, 1024) : undefined,
    path: typeof value.path === 'string' ? value.path.slice(0, 2048) : '',
    plannedPath: typeof value.plannedPath === 'string' ? value.plannedPath.slice(0, 2048) : undefined,
    protected: value.protected === true,
  }, typeof value.expectedHash === 'string' ? value.expectedHash.slice(0, 128) : undefined);
  return { ...result, state: getWorkspaceState() };
});
ipcMain.handle('manager:workspace-planned-path', async (_e, id: unknown, plannedPath: unknown, expectedHash?: unknown) => {
  const result = updateWorkspacePlannedPath(typeof id === 'string' ? id.slice(0, 120) : '', typeof plannedPath === 'string' ? plannedPath.slice(0, 2048) : '', typeof expectedHash === 'string' ? expectedHash.slice(0, 128) : undefined);
  return { ...result, state: getWorkspaceState() };
});
ipcMain.handle('manager:workspace-open', async (_e, id: unknown) => openWorkspaceProject(typeof id === 'string' ? id.slice(0, 120) : ''));
ipcMain.handle('manager:workspace-git-status', async (_e, id: unknown, opts: unknown) => {
  const o = opts && typeof opts === 'object' ? opts as Record<string, unknown> : {};
  return gitStatusForProject(typeof id === 'string' ? id.slice(0, 120) : '', {
    offset: typeof o.offset === 'number' ? o.offset : undefined,
    limit: typeof o.limit === 'number' ? o.limit : undefined,
  });
});
ipcMain.handle('manager:workspace-launch-plan', async (_e, id: unknown, req: unknown) => {
  const value = req && typeof req === 'object' ? req as Record<string, unknown> : {};
  return planProjectLaunch(typeof id === 'string' ? id.slice(0, 120) : '', {
    mode: value.mode === 'provider' ? 'provider' : value.mode === 'wsl-tmux' ? 'wsl-tmux' : 'terminal',
    provider: value.provider === 'claude' || value.provider === 'codex' || value.provider === 'opencode' ? value.provider : undefined,
    codexHome: typeof value.codexHome === 'string' ? value.codexHome.slice(0, 2048) : null,
    session: typeof value.session === 'string' ? value.session.slice(0, 40) : null,
  });
});
ipcMain.handle('manager:workspace-launch', async (_e, id: unknown, req: unknown) => {
  const value = req && typeof req === 'object' ? req as Record<string, unknown> : {};
  return launchWorkspaceProject(typeof id === 'string' ? id.slice(0, 120) : '', {
    mode: value.mode === 'provider' ? 'provider' : value.mode === 'wsl-tmux' ? 'wsl-tmux' : 'terminal',
    provider: value.provider === 'claude' || value.provider === 'codex' || value.provider === 'opencode' ? value.provider : undefined,
    codexHome: typeof value.codexHome === 'string' ? value.codexHome.slice(0, 2048) : null,
    session: typeof value.session === 'string' ? value.session.slice(0, 40) : null,
  });
});
ipcMain.handle('manager:tasks-get', async () => getTasksState());
ipcMain.handle('manager:tasks-list', async (_e, filter: unknown) => {
  const f = filter && typeof filter === 'object' ? filter as Record<string, unknown> : {};
  const st = getTasksState();
  return filterTaskList(st.tasks, {
    query: typeof f.query === 'string' ? f.query.slice(0, 200) : undefined,
    projectId: typeof f.projectId === 'string' ? f.projectId.slice(0, 120) : undefined,
    host: typeof f.host === 'string' ? f.host.slice(0, 80) : undefined,
    provider: typeof f.provider === 'string' ? f.provider.slice(0, 40) : undefined,
    status: typeof f.status === 'string' ? f.status.slice(0, 20) : undefined,
  });
});
ipcMain.handle('manager:task-create', async (_e, input: unknown) => {
  const v = input && typeof input === 'object' ? input as Record<string, unknown> : {};
  return createTaskRecord({
    title: typeof v.title === 'string' ? v.title.slice(0, 200) : '',
    role: typeof v.role === 'string' ? v.role.slice(0, 60) : '',
    projectId: typeof v.projectId === 'string' ? v.projectId.slice(0, 120) : '',
    workspacePath: typeof v.workspacePath === 'string' ? v.workspacePath.slice(0, 2048) : '',
    worktreePath: typeof v.worktreePath === 'string' ? v.worktreePath.slice(0, 2048) : null,
    host: typeof v.host === 'string' ? v.host.slice(0, 80) : '',
    provider: typeof v.provider === 'string' ? v.provider.slice(0, 40) : 'manual',
    accountId: typeof v.accountId === 'string' ? v.accountId.slice(0, 2048) : null,
    status: v.status === 'registered' || v.status === 'started' || v.status === 'running' || v.status === 'completed' || v.status === 'failed' || v.status === 'unknown' ? v.status : undefined,
    tmuxSession: typeof v.tmuxSession === 'string' ? v.tmuxSession.slice(0, 40) : null,
    tmuxPane: typeof v.tmuxPane === 'string' ? v.tmuxPane.slice(0, 40) : null,
    nativeSession: typeof v.nativeSession === 'string' ? v.nativeSession.slice(0, 120) : null,
    orchestrationTaskId: typeof v.orchestrationTaskId === 'string' ? v.orchestrationTaskId.slice(0, 120) : null,
    expectedHash: typeof v.expectedHash === 'string' ? v.expectedHash.slice(0, 128) : undefined,
  });
});
ipcMain.handle('manager:task-update', async (_e, id: unknown, patch: unknown) => {
  const p = patch && typeof patch === 'object' ? patch as Record<string, unknown> : {};
  return updateTaskRecord(typeof id === 'string' ? id.slice(0, 120) : '', {
    ...(typeof p.title === 'string' ? { title: p.title.slice(0, 200) } : {}),
    ...(typeof p.role === 'string' ? { role: p.role.slice(0, 60) } : {}),
    ...(typeof p.status === 'string' ? { status: p.status as never } : {}),
    ...(typeof p.result === 'string' ? { result: p.result.slice(0, 8000) } : {}),
    ...(typeof p.handoff === 'string' ? { handoff: p.handoff.slice(0, 8000) } : {}),
    ...(typeof p.orchestrationTaskId === 'string' ? { orchestrationTaskId: p.orchestrationTaskId.slice(0, 120) } : {}),
    ...(typeof p.expectedHash === 'string' ? { expectedHash: p.expectedHash.slice(0, 128) } : {}),
  });
});
ipcMain.handle('manager:task-complete', async (_e, id: unknown, input: unknown) => {
  const v = input && typeof input === 'object' ? input as Record<string, unknown> : {};
  return completeTaskRecord(typeof id === 'string' ? id.slice(0, 120) : '', {
    result: typeof v.result === 'string' ? v.result.slice(0, 8000) : null,
    handoff: typeof v.handoff === 'string' ? v.handoff.slice(0, 8000) : null,
    expectedHash: typeof v.expectedHash === 'string' ? v.expectedHash.slice(0, 128) : undefined,
  });
});
ipcMain.handle('manager:task-verify', async (_e, id: unknown) => verifyTaskOwnership(typeof id === 'string' ? id.slice(0, 120) : ''));
ipcMain.handle('manager:task-link-process', async (_e, id: unknown, pid: unknown) => linkProcessToTask(typeof id === 'string' ? id.slice(0, 120) : '', typeof pid === 'number' && Number.isInteger(pid) ? pid : 0));
ipcMain.handle('manager:task-owned', async (_e, id: unknown) => {
  const st = getTasksState();
  const task = st.tasks.find((t) => t.id === (typeof id === 'string' ? id : ''));
  return task ? taskOwnedResources(task) : null;
});
ipcMain.handle('manager:maintenance-preview', async (_e, taskId: unknown) => previewMaintenance(typeof taskId === 'string' && taskId ? taskId.slice(0, 120) : undefined));
ipcMain.handle('manager:maintenance-execute', async (_e, input: unknown) => {
  const v = input && typeof input === 'object' ? input as Record<string, unknown> : {};
  const ids = Array.isArray(v.ids) ? (v.ids as unknown[]).filter((x): x is string => typeof x === 'string').slice(0, 200) : [];
  return executeMaintenance(ids, typeof v.taskId === 'string' && v.taskId ? v.taskId.slice(0, 120) : undefined);
});
ipcMain.handle('manager:orchestration-status', async (_e, force: unknown) => orchestrationStatus(force === true));
ipcMain.handle('manager:orchestration-settings-get', async () => ({ settings: resolveCli(), cliPath: resolveCli().cliPath, status: orchestrationStatus(true) }));
ipcMain.handle('manager:orchestration-settings-set', async (_e, input: unknown) => {
  const v = input && typeof input === 'object' ? input as Record<string, unknown> : {};
  writeOrchestrationSettings({ cliPath: typeof v.cliPath === 'string' ? v.cliPath : null, stateRoot: typeof v.stateRoot === 'string' ? v.stateRoot : null });
  return orchestrationStatus(true);
});
ipcMain.handle('manager:orchestration-overview', async (_e, project: unknown) => orchestrationOverview(typeof project === 'string' && project ? project.slice(0, 120) : undefined));
ipcMain.handle('manager:orchestration-workers', async (_e, project: unknown) => orchestrationWorkers(typeof project === 'string' && project ? project.slice(0, 120) : undefined));
ipcMain.handle('manager:orchestration-tree', async (_e, project: unknown) => orchestrationTree(typeof project === 'string' ? project.slice(0, 120) : ''));
ipcMain.handle('manager:orchestration-decisions', async (_e, project: unknown) => orchestrationDecisions(typeof project === 'string' && project ? project.slice(0, 120) : undefined));
ipcMain.handle('manager:orchestration-delivery', async (_e, project: unknown, task: unknown) => orchestrationDelivery(typeof project === 'string' && project ? project.slice(0, 120) : undefined, typeof task === 'string' && task ? task.slice(0, 120) : undefined));
ipcMain.handle('manager:orchestration-link-project', async (_e, input: unknown) => {
  const v = input && typeof input === 'object' ? input as Record<string, unknown> : {};
  return orchestrationLinkProject(typeof v.projectId === 'string' ? v.projectId.slice(0, 120) : '', typeof v.root === 'string' ? v.root.slice(0, 2048) : '', typeof v.slots === 'number' ? v.slots : 1, typeof v.priority === 'number' ? v.priority : 0);
});
ipcMain.handle('manager:orchestration-control', async (_e, project: unknown, action: unknown, id: unknown) => orchestrationControl(typeof project === 'string' && project ? project.slice(0, 120) : '', action === 'pause' || action === 'resume' || action === 'cancel' ? action : 'pause', typeof id === 'string' ? id.slice(0, 120) : ''));
ipcMain.handle('manager:orchestration-decide', async (_e, project: unknown, id: unknown, choice: unknown, actor: unknown) => orchestrationDecide(typeof project === 'string' && project ? project.slice(0, 120) : '', typeof id === 'string' ? id.slice(0, 120) : '', typeof choice === 'string' ? choice : '', typeof actor === 'string' ? actor : 'manager-gui'));
ipcMain.handle('manager:orchestration-start', async (_e, input: unknown) => {
  const v = input && typeof input === 'object' ? input as Record<string, unknown> : {};
  return orchestrationStart({ project: typeof v.project === 'string' ? v.project : '', provider: typeof v.provider === 'string' ? v.provider : '', goal: typeof v.goal === 'string' ? v.goal : '' });
});
ipcMain.handle('manager:orchestration-job', async (_e, jobId: unknown) => orchestrationJob(typeof jobId === 'string' ? jobId.slice(0, 80) : ''));
ipcMain.handle('manager:orchestration-jobs', async (_e, project: unknown) => orchestrationJobs(typeof project === 'string' && project ? project.slice(0, 120) : ''));
ipcMain.handle('manager:orchestration-live-check', async () => orchestrationLiveCheck());
ipcMain.handle('manager:orchestration-live-template', async (_e, project: unknown, root: unknown) => orchestrationLiveConfigTemplate(typeof project === 'string' ? project.slice(0, 120) : '', typeof root === 'string' ? root.slice(0, 2048) : ''));
ipcMain.handle('manager:orchestration-start-live', async (_e, project: unknown, configPath: unknown) => orchestrationStartLive(typeof project === 'string' ? project.slice(0, 120) : '', typeof configPath === 'string' ? configPath.slice(0, 2048) : ''));
ipcMain.handle('manager:orchestration-native-check', async () => orchestrationNativeCheck());
ipcMain.handle('manager:orchestration-native-plan', async (_e, input: unknown) => {
  const v = input && typeof input === 'object' ? input as Record<string, unknown> : {};
  return orchestrationNativePlan(typeof v.project === 'string' ? v.project.slice(0, 80) : '', typeof v.workspace === 'string' ? v.workspace.slice(0, 2048) : '', v.roles, v.allowUnattended === true, typeof v.timeoutMs === 'number' ? v.timeoutMs : 300_000, v.verifier);
});
ipcMain.handle('manager:orchestration-start-native', async (_e, input: unknown) => {
  const v = input && typeof input === 'object' ? input as Record<string, unknown> : {};
  return orchestrationStartNative({
    project: typeof v.project === 'string' ? v.project.slice(0, 80) : '',
    workspace: typeof v.workspace === 'string' ? v.workspace.slice(0, 2048) : '',
    goal: typeof v.goal === 'string' ? v.goal.slice(0, 2000) : '',
    roles: v.roles && typeof v.roles === 'object' ? v.roles as Record<string, { provider: string }> : undefined,
    allowUnattended: v.allowUnattended === true,
    timeoutMs: typeof v.timeoutMs === 'number' ? v.timeoutMs : undefined,
    verifier: v.verifier && typeof v.verifier === 'object' ? v.verifier as { command: string; args?: string[] } : undefined,
  });
});
ipcMain.handle('manager:workspace-journal', async (_e, tail: unknown) => workspaceJournalTail(typeof tail === 'number' ? tail : 30));
ipcMain.handle('manager:translation-engine-get', async () => {
  return { settings: currentEngineSettings(), local: localStatus() };
});
ipcMain.handle('manager:update-check', async (_e, cfg?: any) => await checkForUpdates(cfg || {}));
ipcMain.handle('manager:update-download', async (_e, state: any) => await downloadUpdate(state));
ipcMain.handle('manager:update-open-release', async (_e, url: string | null) => { await openReleasePage(url); return {ok:true}; });
ipcMain.handle('manager:translation-engine-set', async (_e, engine: unknown) => {
  const next = coerceEngine(engine) as TranslationEngine;
  const settings = writeEngineSettings({ engine: next, localModelVersion: readLocalState()?.version ?? null });
  return { settings, local: localStatus() };
});
ipcMain.handle('manager:local-mt-install', async () => {
  return { settings: currentEngineSettings(), local: await installLocalModel() };
});
ipcMain.handle('manager:local-mt-remove', async () => {
  return { settings: currentEngineSettings(), local: await removeLocalModel() };
});
ipcMain.handle('manager:local-mt-test', async () => {
  return { local: localStatus(), test: await runLocalSelfTest() };
});
ipcMain.handle('manager:translation-get', async (_e, input: unknown) => {
  const key = safeTranslationKey(input);
  gateEdit(key.path);
  const read = readManaged(key.path);
  const cache = readTranslationCache();
  const id = translationCacheKey({ provider: key.provider, accountId: key.accountId, docId: key.docId, lang: key.lang, mode: key.mode, engineScope: engineScope() });
  const found = lookupTranslationCache(cache, id, read.hash);
  if (found.status === 'miss') return { status: 'miss' as const, sourceHash: read.hash };
  const entry = found.entry;
  return { status: found.status, text: entry.text, createdAt: entry.createdAt, sourceHash: read.hash, masked: scrubAdvisorText(read.text) !== read.text, ...(entry.usage ? { usage: entry.usage } : {}) };
});
ipcMain.handle('manager:translation-run', async (_e, input: unknown) => {
  const value = input && typeof input === 'object' ? input as Record<string, unknown> : {};
  const key = safeTranslationKey(value);
  const settings = currentEngineSettings();
  if (settings.engine === 'disabled') throw new Error('translation-engine-disabled');
  if (typeof value.runId !== 'string' || !/^[A-Za-z0-9_-]{8,100}$/.test(value.runId)) throw new Error('advisor-run-id-invalid');
  gateEdit(key.path);
  const read = readManaged(key.path);
  if (read.text.length > TRANSLATION_MAX_INPUT_CHARS) throw new Error('translation-too-large');

  // Local AI: free offline ONNX model. Only prose is translated; code/config
  // and inline syntax are preserved. Simple translation only (no explain).
  if (settings.engine === 'local') {
    if (key.mode !== 'translate') throw new Error('translation-local-explain-unsupported');
    if (!localStatus().versionMatches) throw new Error('translation-local-not-installed');
    const out = await translateDocumentLocal(read.text);
    if (out.text.length > TRANSLATION_MAX_OUTPUT_CHARS) throw new Error('translation-incomplete');
    const cache = readTranslationCache();
    const id = translationCacheKey({ provider: key.provider, accountId: key.accountId, docId: key.docId, lang: key.lang, mode: key.mode, engineScope: engineScope() });
    const pruned: Record<string, TranslationCacheEntry> = pruneTranslationCache({ ...cache, [id]: {
      key: id, provider: key.provider, accountId: key.accountId, docId: key.docId,
      sourceHash: read.hash, lang: key.lang, mode: key.mode, text: out.text, createdAt: new Date().toISOString(),
    } });
    writeFileSync(translationCachePath(), JSON.stringify(pruned, null, 2), 'utf8');
    return { status: 'fresh' as const, engine: 'local' as const, text: out.text, createdAt: new Date().toISOString(), sourceHash: read.hash, masked: false };
  }

  // My AI: existing Claude direct-run path (existing subscription / usage).
  if (value.targetId !== 'windows-native') throw new Error('advisor-manual-only-for-selected-environment');
  if (key.provider !== 'claude') throw new Error('advisor-manual-only-for-selected-provider');
  const prompt = key.mode === 'explain'
    ? buildExplainPrompt({ fileLabel: key.path, kindLabel: typeof value.kindLabel === 'string' ? value.kindLabel.slice(0, 40) : 'file', mode: key.mode, currentContent: read.text })
    : buildTranslationPrompt({ fileLabel: key.path, kindLabel: typeof value.kindLabel === 'string' ? value.kindLabel.slice(0, 40) : 'file', mode: key.mode, currentContent: read.text });
  if (prompt.length > 64_000) throw new Error('advisor-payload-empty-or-too-large');
  const cli = scanClaude(homedir()).cli;
  const result = await runClaudeAdvisor({ runId: value.runId, targetId: 'windows-native', cliPath: cli.path, prompt, check: 'context' });
  // Same envelope as drafts: only the inner result body becomes a translation.
  const draft = parseAdvisorDraftResult(result.stdout);
  if (draft.text.length > TRANSLATION_MAX_OUTPUT_CHARS) throw new Error('translation-incomplete');
  const cache = readTranslationCache();
  const id = translationCacheKey({ provider: key.provider, accountId: key.accountId, docId: key.docId, lang: key.lang, mode: key.mode, engineScope: engineScope() });
  const pruned: Record<string, TranslationCacheEntry> = pruneTranslationCache({ ...cache, [id]: {
    key: id, provider: key.provider, accountId: key.accountId, docId: key.docId,
    sourceHash: read.hash, lang: key.lang, mode: key.mode, text: draft.text,
    createdAt: new Date().toISOString(), ...(draft.usage ? { usage: draft.usage } : {}),
  } });
  writeFileSync(translationCachePath(), JSON.stringify(pruned, null, 2), 'utf8');
  return { status: 'fresh' as const, engine: 'my-ai' as const, text: draft.text, createdAt: new Date().toISOString(), sourceHash: read.hash, masked: scrubAdvisorText(read.text) !== read.text, ...(draft.usage ? { usage: draft.usage } : {}) };
});
ipcMain.handle('manager:translation-import', async (_e, input: unknown) => {
  const value = input && typeof input === 'object' ? input as Record<string, unknown> : {};
  const key = safeTranslationKey(value);
  if (typeof value.raw !== 'string' || !value.raw.trim() || value.raw.length > 65536) throw new Error('translation-import-invalid');
  if (value.expectedHash !== undefined && (typeof value.expectedHash !== 'string' || value.expectedHash.length > 128)) throw new Error('translation-import-invalid');
  gateEdit(key.path);
  const read = readManaged(key.path);
  if (typeof value.expectedHash === 'string' && value.expectedHash !== read.hash) throw new Error('translation-import-stale');
  const text = String(value.raw).trim().replace(/^```[a-zA-Z]*\s*/, '').replace(/\s*```$/, '').trim().slice(0, 65536);
  if (!text) throw new Error('translation-import-invalid');
  const cache = readTranslationCache();
  const id = translationCacheKey({ provider: key.provider, accountId: key.accountId, docId: key.docId, lang: key.lang, mode: key.mode, engineScope: engineScope() });
  const pruned = pruneTranslationCache({ ...cache, [id]: {
    key: id, provider: key.provider, accountId: key.accountId, docId: key.docId,
    sourceHash: read.hash, lang: key.lang, mode: key.mode, text, createdAt: new Date().toISOString(),
  } });
  writeFileSync(translationCachePath(), JSON.stringify(pruned, null, 2), 'utf8');
  return { status: 'fresh' as const, text, createdAt: new Date().toISOString(), sourceHash: read.hash };
});
ipcMain.handle('manager:advisor-draft', async (_e, input: unknown) => {
  const value = input && typeof input === 'object' ? input as Record<string, unknown> : {};
  const safe = safeAdvisorInput(value);
  if (value.targetId !== 'windows-native') throw new Error('advisor-manual-only-for-selected-environment');
  if (typeof value.runId !== 'string' || !/^[A-Za-z0-9_-]{8,100}$/.test(value.runId)) throw new Error('advisor-run-id-invalid');
  if (safe.provider !== 'claude') throw new Error('advisor-manual-only-for-selected-provider');
  if (typeof value.path !== 'string' || value.path.length > 1024) throw new Error('advisor-draft-path-invalid');
  gateEdit(String(value.path));
  const read = readManaged(String(value.path));
  // No partial-file application: oversized input is an explicit unsupported case.
  if (read.text.length > 8000) throw new Error('advisor-draft-too-large');
  const recommendations = Array.isArray(value.recommendations) ? value.recommendations.filter((r): r is string => typeof r === 'string').slice(0, 5) : [];
  const sentContent = read.text;
  const prompt = buildDraftPrompt({
    fileLabel: String(value.path),
    kindLabel: typeof value.kindLabel === 'string' ? value.kindLabel.slice(0, 40) : 'file',
    findingTitle: typeof value.title === 'string' ? value.title.slice(0, 160) : 'improvement draft',
    problem: typeof value.problem === 'string' ? value.problem.slice(0, 600) : '',
    recommendations, currentContent: sentContent,
  });
  if (prompt.length > 64_000) throw new Error('advisor-payload-empty-or-too-large');
  const cli = scanClaude(homedir()).cli;
  const result = await runClaudeAdvisor({ runId: value.runId, targetId: 'windows-native', cliPath: cli.path, prompt, check: 'context' });
  // The CLI returns a JSON envelope, not raw text. Only the inner result body
  // may become a draft; errors, malformed or empty bodies never do.
  const draft = parseAdvisorDraftResult(result.stdout);
  return { text: draft.text, hash: read.hash, size: read.size, masked: scrubAdvisorText(sentContent) !== sentContent, sentContent, ...(draft.usage ? { usage: draft.usage } : {}) };
});
ipcMain.handle('manager:read', (_e, path: string) => { gateEdit(path); const remote = remoteRawPath(String(path)); return remote ? remoteFileOperation(remote.alias, 'read', String(path), {}, sshConfigPath()) : isWslShare(String(path)) ? runIoWorker({ operation: 'read', path: String(path) }) : readManaged(String(path)); });
ipcMain.handle('manager:write', (_e, path: string, text: string, expectedHash: string) => {
  gateEdit(path);
  const remote = remoteRawPath(String(path)); if (remote) return remoteFileOperation(remote.alias, 'write', String(path), { text: String(text), hash: String(expectedHash) }, sshConfigPath());
  return isWslShare(String(path)) ? runIoWorker({ operation: 'write', path: String(path), text: String(text), hash: String(expectedHash) }) : writeManaged(String(path), String(text), String(expectedHash));
});
ipcMain.handle('manager:create', (_e, path: string, text: string) => {
  gateCreate(path);
  const remote = remoteRawPath(String(path)); if (remote) return remoteFileOperation(remote.alias, 'create', String(path), { text: String(text) }, sshConfigPath());
  return isWslShare(String(path)) ? runIoWorker({ operation: 'create', path: String(path), text: String(text) }) : createManaged(String(path), String(text));
});
ipcMain.handle('manager:delete', (_e, path: string, expectedHash: string) => {
  gateDelete(String(path));
  const remote = remoteRawPath(String(path)); if (remote) return remoteFileOperation(remote.alias, 'delete', String(path), { hash: String(expectedHash) }, sshConfigPath());
  return isWslShare(String(path)) ? runIoWorker({ operation: 'delete', path: String(path), hash: String(expectedHash) }) : deleteManaged(String(path), String(expectedHash));
});
ipcMain.handle('manager:backups', async (_e, path: string) => { gateRestore(path); const remote = remoteRawPath(String(path)); if (remote) return remoteFileOperation(remote.alias, 'backups', String(path), {}, sshConfigPath()); return isWslShare(String(path)) ? runIoWorker({ operation: 'backups', path: String(path) }) : listBackups(String(path)); });
ipcMain.handle('manager:restore', (_e, path: string, backup: string, expectedHash: string | undefined) => {
  gateRestore(path);
  const remote = remoteRawPath(String(path)); if (remote) { const b = remoteRawPath(String(backup)); if (!b || b.alias.toLowerCase() !== remote.alias.toLowerCase()) throw new Error('backup-outside-dir'); return remoteFileOperation(remote.alias, 'restore', String(path), { backup: b.path, hash: expectedHash === undefined ? undefined : String(expectedHash) }, sshConfigPath()); }
  return isWslShare(String(path)) ? runIoWorker({ operation: 'restore', path: String(path), backup: String(backup), hash: expectedHash === undefined ? undefined : String(expectedHash) }) : restoreBackup(String(path), String(backup), expectedHash === undefined ? undefined : String(expectedHash));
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
    width: 650,
    height: 690,
    minWidth: 560,
    maxWidth: 920,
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
  uiTest(process.argv[i + 1], process.argv[i + 2] ?? join(here, '..', 'uitest-out'), process.argv[i + 3]).then(
    (rep) => { console.log(JSON.stringify(rep)); process.exit(rep.pass ? 0 : 1); },
    (e) => { console.error(JSON.stringify({ uitest: 'failed', error: String(e).slice(0, 500) })); process.exit(1); },
  );
} else if (process.argv.includes('--hooktest')) {
  const i = process.argv.indexOf('--hooktest');
  hookTest(process.argv[i + 1], process.argv[i + 2] ?? join(here, '..', 'hooktest-out')).then(
    (rep) => { console.log(JSON.stringify(rep)); process.exit(rep.pass ? 0 : 1); },
    (e) => { console.error(JSON.stringify({ hooktest: 'failed', error: String(e).slice(0, 500) })); process.exit(1); },
  );
} else if (process.argv.includes('--mcptest')) {
  const i = process.argv.indexOf('--mcptest');
  mcpTest(process.argv[i + 1], process.argv[i + 2] ?? join(here, '..', 'mcptest-out')).then(
    (rep) => { console.log(JSON.stringify(rep)); process.exit(rep.pass ? 0 : 1); },
    (e) => { console.error(JSON.stringify({ mcptest: 'failed', error: String(e).slice(0, 500) })); process.exit(1); },
  );
} else if (process.argv.includes('--codex-agent-test')) {
  const i = process.argv.indexOf('--codex-agent-test');
  codexAgentTest(process.argv[i + 1], process.argv[i + 2] ?? join(here, '..', 'codex-agent-test-out')).then(
    (rep) => { console.log(JSON.stringify(rep)); process.exit(rep.pass ? 0 : 1); },
    (e) => { console.error(JSON.stringify({ codexAgentTest: 'failed', error: String(e).slice(0, 500) })); process.exit(1); },
  );
} else if (process.argv.includes('--opencode-mcp-test')) {
  const i = process.argv.indexOf('--opencode-mcp-test');
  openCodeMcpTest(process.argv[i + 1], process.argv[i + 2] ?? join(here, '..', 'opencode-mcp-test-out')).then(
    (rep) => { console.log(JSON.stringify(rep)); process.exit(rep.pass ? 0 : 1); },
    (e) => { console.error(JSON.stringify({ opencodeMcpTest: 'failed', error: String(e).slice(0, 500) })); process.exit(1); },
  );
} else if (process.argv.includes('--startup-measure')) {
  app.whenReady().then(async () => {
    try {
      let windowReady = 0, loadDone = 0;
      const win = new BrowserWindow({
        width: 650, height: 690, minWidth: 560, maxWidth: 920, show: false,
        backgroundColor: '#0e0e11', title: 'Harness Manager', autoHideMenuBar: true,
        webPreferences: { preload: join(here, 'preload.cjs') },
      });
      win.once('ready-to-show', () => { windowReady = Date.now() - APP_START; win.show(); });
      const loaded = new Promise<void>((resolve) => win.webContents.once('did-finish-load', () => { loadDone = Date.now() - APP_START; resolve(); }));
      await win.loadFile(join(here, '..', '..', 'dist-ui', 'index.html'));
      await loaded;
      await new Promise((r) => setTimeout(r, 600));
      const paint = await win.webContents.executeJavaScript(`JSON.stringify({ paint: performance.getEntriesByType('paint').map((e) => ({ name: e.name, startTime: Math.round(e.startTime) })), dom: Math.round(performance.now()) })`);
      console.log(JSON.stringify({ startupMeasure: true, readyToShowMs: windowReady, loadFinishMs: loadDone, renderer: JSON.parse(paint) }));
      win.destroy();
      app.exit(0);
    } catch (e) {
      console.error(JSON.stringify({ startupMeasure: false, error: String(e).slice(0, 400) }));
      app.exit(1);
    }
  });
} else if (process.argv.includes('--lifecycle-restart-test')) {
  const i = process.argv.indexOf('--lifecycle-restart-test');
  lifecycleRestartTest(process.argv[i + 1] ?? join(here, '..', 'lifecycle-restart-out')).then(
    (rep) => { console.log(JSON.stringify(rep)); process.exit(rep.pass ? 0 : 1); },
    (e) => { console.error(JSON.stringify({ lifecycleRestartTest: 'failed', error: String(e).slice(0, 500) })); process.exit(1); },
  );
} else if (process.argv.includes('--lifecycle-start')) {
  const i = process.argv.indexOf('--lifecycle-start');
  lifecycleStart(process.argv[i + 1] ?? join(here, '..', 'lifecycle-start-out')).then(
    (rep) => { console.log(JSON.stringify(rep)); process.exit(0); },
    (e) => { console.error(JSON.stringify({ lifecycleStart: 'failed', error: String(e).slice(0, 500) })); process.exit(1); },
  );
} else if (process.argv.includes('--lifecycle-resume')) {
  const i = process.argv.indexOf('--lifecycle-resume');
  lifecycleResume(process.argv[i + 1] ?? join(here, '..', 'lifecycle-resume-out')).then(
    (rep) => { console.log(JSON.stringify(rep)); process.exit(rep.pass ? 0 : 1); },
    (e) => { console.error(JSON.stringify({ lifecycleResume: 'failed', error: String(e).slice(0, 500) })); process.exit(1); },
  );
} else if (process.argv.includes('--lifecycle-test')) {
  const i = process.argv.indexOf('--lifecycle-test');
  lifecycleTest(process.argv[i + 1] ?? join(here, '..', 'lifecycle-test-out')).then(
    (rep) => { console.log(JSON.stringify(rep)); process.exit(rep.pass ? 0 : 1); },
    (e) => { console.error(JSON.stringify({ lifecycleTest: 'failed', error: String(e).slice(0, 500) })); process.exit(1); },
  );
} else if (process.argv.includes('--memory-test')) {
  const i = process.argv.indexOf('--memory-test');
  memoryTest(process.argv[i + 1], process.argv[i + 2] ?? join(here, '..', 'memory-test-out')).then(
    (rep) => { console.log(JSON.stringify(rep)); process.exit(rep.pass ? 0 : 1); },
    (e) => { console.error(JSON.stringify({ memoryTest: 'failed', error: String(e).slice(0, 500) })); process.exit(1); },
  );
} else if (process.argv.includes('--remote-host-test')) {
  const i = process.argv.indexOf('--remote-host-test');
  remoteHostTest(process.argv[i + 1] ?? 'mac', process.argv[i + 2] ?? join(here, '..', 'remote-host-test-out')).then(
    (rep) => { console.log(JSON.stringify(rep)); process.exit(rep.pass ? 0 : 1); },
    (e) => { console.error(JSON.stringify({ remoteHostTest: 'failed', error: String(e).slice(0, 500) })); process.exit(1); },
  );
} else if (process.argv.includes('--inspector-test')) {
  const i = process.argv.indexOf('--inspector-test');
  inspectorTest(process.argv[i + 1] ?? join(here, '..', 'inspector-test-out')).then(
    (rep) => { console.log(JSON.stringify(rep)); process.exit(rep.pass ? 0 : 1); },
    (e) => { console.error(JSON.stringify({ inspectorTest: 'failed', error: String(e).slice(0, 500) })); process.exit(1); },
  );
} else if (process.argv.includes('--improvement-test')) {
  const i = process.argv.indexOf('--improvement-test');
  improvementTest(process.argv[i + 1] ?? join(here, '..', 'improvement-test-out')).then(
    (rep) => { console.log(JSON.stringify(rep)); process.exit(rep.pass ? 0 : 1); },
    (e) => { console.error(JSON.stringify({ improvementTest: 'failed', error: String(e).slice(0, 500) })); process.exit(1); },
  );
} else if (process.argv.includes('--maintenance-test')) {
  const i = process.argv.indexOf('--maintenance-test');
  maintenanceTest(process.argv[i + 1] ?? join(here, '..', 'maintenance-test-out')).then(
    (rep) => { console.log(JSON.stringify(rep)); process.exit(rep.pass ? 0 : 1); },
    (e) => { console.error(JSON.stringify({ maintenanceTest: 'failed', error: String(e).slice(0, 500) })); process.exit(1); },
  );
} else if (process.argv.includes('--tasks-test')) {
  const i = process.argv.indexOf('--tasks-test');
  tasksTest(process.argv[i + 1] ?? join(here, '..', 'tasks-test-out')).then(
    (rep) => { console.log(JSON.stringify(rep)); process.exit(rep.pass ? 0 : 1); },
    (e) => { console.error(JSON.stringify({ tasksTest: 'failed', error: String(e).slice(0, 500) })); process.exit(1); },
  );
} else if (process.argv.includes('--workspace-test')) {
  const i = process.argv.indexOf('--workspace-test');
  workspaceTest(process.argv[i + 1] ?? join(here, '..', 'workspace-test-out')).then(
    (rep) => { console.log(JSON.stringify(rep)); process.exit(rep.pass ? 0 : 1); },
    (e) => { console.error(JSON.stringify({ workspaceTest: 'failed', error: String(e).slice(0, 500) })); process.exit(1); },
  );
} else if (process.argv.includes('--translation-test')) {
  const i = process.argv.indexOf('--translation-test');
  translationTest(process.argv[i + 1] ?? join(here, '..', 'translation-test-out')).then(
    (rep) => { console.log(JSON.stringify(rep)); process.exit(rep.pass ? 0 : 1); },
    (e) => { console.error(JSON.stringify({ translationTest: 'failed', error: String(e).slice(0, 500) })); process.exit(1); },
  );
} else if (process.argv.includes('--local-mt-install-test')) {
  // Full install path: download + integrity + self-test into the active userData.
  app.whenReady().then(async () => {
    try {
      const status = await installLocalModel();
      console.log(JSON.stringify({ localMtInstallTest: status.versionMatches, status }));
      process.exit(status.versionMatches ? 0 : 1);
    } catch (e) {
      console.error(JSON.stringify({ localMtInstallTest: false, error: String(e).slice(0, 400) }));
      process.exit(1);
    }
  });
} else if (process.argv.includes('--local-mt-dispose-test')) {
  // Prove the idle dispose actually releases ONNX resources: after dispose the
  // encoder file must no longer be locked by our process (rename succeeds).
  app.whenReady().then(async () => {
    try {
      const out = await translateDocumentLocal('Hello world.');
      await disposeLocalModel();
      const enc = join(localStatus().dir, 'onnx', 'encoder_model_quantized.onnx');
      let released = false;
      for (let i = 0; i < 40; i++) {
        await new Promise((r) => setTimeout(r, 200));
        try { renameSync(enc, `${enc}.probe`); renameSync(`${enc}.probe`, enc); released = true; break; }
        catch { /* still locked */ }
      }
      const pass = released && /[\uAC00-\uD7A3]/.test(out.text);
      console.log(JSON.stringify({ localMtDisposeTest: pass, released, text: out.text }));
      process.exit(pass ? 0 : 1);
    } catch (e) {
      console.error(JSON.stringify({ localMtDisposeTest: false, error: String(e).slice(0, 400) }));
      process.exit(1);
    }
  });
} else if (process.argv.includes('--local-mt-test')) {
  // Headless Local AI adapter check: requires the model already installed under
  // the active userData (see docs). Verifies Korean output + code preservation.
  app.whenReady().then(async () => {
    try {
      const status = localStatus();
      const doc = '# Guide\n\nThis is English prose for translation.\n\n```sh\necho hi\n```\n';
      const out = await translateDocumentLocal(doc);
      const codePreserved = out.text.includes('echo hi') && out.text.includes('```sh');
      const korean = /[\uAC00-\uD7A3]/.test(out.text);
      const pass = status.versionMatches && codePreserved && korean;
      console.log(JSON.stringify({ localMtTest: pass, status, codePreserved, korean, text: out.text }));
      process.exit(pass ? 0 : 1);
    } catch (e) {
      console.error(JSON.stringify({ localMtTest: false, error: String(e).slice(0, 400) }));
      process.exit(1);
    }
  });
} else if (process.argv.includes('--idle-hold')) {
  // Hidden window that stays alive for resource measurement (no foreground steal).
  app.whenReady().then(() => createWindow(true));
  app.on('window-all-closed', () => {});
} else {
  app.whenReady().then(() => createWindow(false));
  app.on('window-all-closed', () => app.quit());
}
app.on('before-quit', () => { /* external Agent jobs intentionally survive Manager exit; reattach on next start */ });
