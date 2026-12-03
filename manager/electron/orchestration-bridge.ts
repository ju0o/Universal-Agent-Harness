// Bridge to the EXISTING orchestration engine (runtime/cli.ts). No new engine.
// - Per-project state dirs so `run` only drains the selected project's queue.
// - Async jobs so long runs do not block the GUI.
// - Live provider execution uses the engine's own isolated `start <config>`
//   contract (POSIX-only by engine invariant); on Windows it is reported as
//   unsupported, never faked as success.
import { app } from 'electron';
import { existsSync, readFileSync, writeFileSync, mkdirSync, unlinkSync, readdirSync, statSync, openSync, closeSync } from 'node:fs';
import { join } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { resolveExecutable, currentHostLabel } from './process-verify.js';
import { createTaskRecord, updateTaskRecord, completeTaskRecord, linkProcessToTask } from './tasks-store.js';

const PROVIDERS = new Set(['mock', 'claude', 'codex', 'opencode']);
const TIMEOUT_MS = 180_000;

interface OrchestrationSettings { cliPath: string | null; stateRoot: string | null }
function settingsPath(): string { return join(app.getPath('userData'), 'orchestration-settings.json'); }
function readSettings(): OrchestrationSettings {
  try {
    const raw = JSON.parse(readFileSync(settingsPath(), 'utf8')) as unknown;
    if (raw && typeof raw === 'object') {
      const o = raw as Record<string, unknown>;
      return { cliPath: typeof o.cliPath === 'string' ? o.cliPath : null, stateRoot: typeof o.stateRoot === 'string' ? o.stateRoot : null };
    }
  } catch { /* none */ }
  return { cliPath: null, stateRoot: null };
}
export function writeOrchestrationSettings(input: { cliPath?: string | null; stateRoot?: string | null }): OrchestrationSettings {
  const next: OrchestrationSettings = { cliPath: input.cliPath?.trim() || null, stateRoot: input.stateRoot?.trim() || null };
  writeFileSync(settingsPath(), JSON.stringify(next, null, 2), 'utf8');
  return next;
}

export type CliSource = 'setting' | 'env' | 'packaged' | 'dev';
export function resolveCli(): { cliPath: string | null; source: CliSource } {
  const s = readSettings().cliPath;
  if (s) return { cliPath: s, source: 'setting' };
  const env = process.env.UAH_ORCH_CLI;
  if (env && env.trim()) return { cliPath: env.trim(), source: 'env' };
  if (app.isPackaged) {
    const p = join(process.resourcesPath, 'orchestration', 'dist', 'runtime', 'cli.js');
    if (existsSync(p)) return { cliPath: p, source: 'packaged' };
  }
  const dev = join(app.getAppPath(), '..', 'dist', 'runtime', 'cli.js');
  if (existsSync(dev)) return { cliPath: dev, source: 'dev' };
  return { cliPath: null, source: 'dev' };
}

function safeProject(project: string): string { return project.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 80) || 'default'; }
export function resolveStateRoot(): string {
  const base = readSettings().stateRoot || process.env.UAH_ORCH_STATE || join(app.getPath('userData'), 'orchestration-state');
  try { mkdirSync(base, { recursive: true }); } catch { /* ignore */ }
  return base;
}
function stateRootFor(project?: string): string {
  const base = resolveStateRoot();
  if (!project) return base;
  const dir = join(base, 'projects', safeProject(project));
  try { mkdirSync(dir, { recursive: true }); } catch { /* ignore */ }
  return dir;
}

interface CliResult { ok: boolean; code: number | null; json: unknown; stdout: string; stderr: string; error?: string }
function parseJson(stdout: string): unknown {
  const t = stdout.trim();
  if (!t) return null;
  try { return JSON.parse(t); } catch { /* fallthrough */ }
  const start = t.indexOf('{'); const end = t.lastIndexOf('}');
  if (start >= 0 && end > start) { try { return JSON.parse(t.slice(start, end + 1)); } catch { /* ignore */ } }
  const as = t.indexOf('['); const ae = t.lastIndexOf(']');
  if (as >= 0 && ae > as) { try { return JSON.parse(t.slice(as, ae + 1)); } catch { /* ignore */ } }
  return null;
}

function cliContext(): { cliPath: string; exe: string; env: NodeJS.ProcessEnv } | null {
  const { cliPath } = resolveCli();
  if (!cliPath || !existsSync(cliPath)) return null;
  const systemNode = resolveExecutable('node');
  const exe = systemNode ?? process.execPath;
  const env: NodeJS.ProcessEnv = { ...process.env };
  if (!systemNode) env.ELECTRON_RUN_AS_NODE = '1';
  delete env.UAH_HOME;
  return { cliPath, exe, env };
}

function runCli(args: string[], project?: string, timeoutMs = TIMEOUT_MS): CliResult {
  const ctx = cliContext();
  if (!ctx) return { ok: false, code: null, json: null, stdout: '', stderr: '', error: 'cli-not-found' };
  const state = stateRootFor(project);
  try { mkdirSync(state, { recursive: true }); } catch { /* ignore */ }
  const r = spawnSync(ctx.exe, [ctx.cliPath, ...args], { encoding: 'utf8', timeout: timeoutMs, env: { ...ctx.env, UAH_STATE: state }, windowsHide: true });
  if (r.error) return { ok: false, code: null, json: null, stdout: r.stdout ?? '', stderr: r.stderr ?? '', error: String(r.error).slice(0, 200) };
  return { ok: r.status === 0, code: r.status, json: parseJson(r.stdout ?? ''), stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
}

// ---- async jobs (long runs) ----
export interface JobView { id: string; project: string; state: 'running' | 'exited'; code: number | null; startedAt: string; endedAt: string | null; stdoutTail: string; stderrTail: string; engineTaskId: string | null; managerTaskId: string | null }
interface JobRecord {
  id: string; project: string; pid: number | null; startedAt: string; endedAt: string | null; code: number | null;
  outFile: string; errFile: string; cleanup: string[]; engineTaskId: string | null; managerTaskId: string | null;
}
interface Job extends JobRecord { child: ReturnType<typeof spawn> | null; lastSync: number }
const jobs = new Map<string, Job>();
const MAX_TAIL = 40_000;

function pruneNativeFiles(state: string): void {
  try {
    const entries = readdirSync(state).filter((n) => n.startsWith('native-run-') || n.startsWith('native-task-'));
    const now = Date.now();
    const withTime = entries.map((name) => ({ name, mtime: statSync(join(state, name)).mtimeMs })).sort((a, b) => b.mtime - a.mtime);
    for (const [index, entry] of withTime.entries()) {
      if (index >= 40 || now - entry.mtime > 7 * 24 * 3600_000) { try { unlinkSync(join(state, entry.name)); } catch { /* ignore */ } }
    }
  } catch { /* ignore */ }
}

function jobsPath(project: string): string { return join(stateRootFor(project), 'jobs.json'); }
function readJobRecords(project: string): JobRecord[] {
  try {
    const raw = JSON.parse(readFileSync(jobsPath(project), 'utf8')) as unknown;
    return Array.isArray(raw) ? raw.filter((j): j is JobRecord => !!j && typeof j === 'object' && typeof (j as JobRecord).id === 'string') : [];
  } catch { return []; }
}
function writeJobRecords(project: string, records: JobRecord[]): void {
  const bounded = records.sort((a, b) => b.startedAt.localeCompare(a.startedAt)).filter((j, i) => i < 50 || !j.endedAt);
  writeFileSync(jobsPath(project), JSON.stringify(bounded, null, 2), 'utf8');
}
function persist(job: Job): void {
  const records = readJobRecords(job.project).filter((j) => j.id !== job.id);
  records.push({ id: job.id, project: job.project, pid: job.pid, startedAt: job.startedAt, endedAt: job.endedAt, code: job.code, outFile: job.outFile, errFile: job.errFile, cleanup: job.cleanup, engineTaskId: job.engineTaskId, managerTaskId: job.managerTaskId });
  writeJobRecords(job.project, records);
}
function alive(pid: number | null): boolean {
  if (!pid || !Number.isInteger(pid)) return false;
  try { process.kill(pid, 0); return true; } catch { return false; }
}
function tail(file: string): string {
  try { const raw = readFileSync(file); return raw.subarray(Math.max(0, raw.length - MAX_TAIL)).toString('utf8'); } catch { return ''; }
}
function view(job: Job): JobView {
  return { id: job.id, project: job.project, state: job.endedAt ? 'exited' : 'running', code: job.code, startedAt: job.startedAt, endedAt: job.endedAt, stdoutTail: tail(job.outFile), stderrTail: tail(job.errFile), engineTaskId: job.engineTaskId, managerTaskId: job.managerTaskId };
}

type TaskRecord = { task: { id: string; state: string }; results: Array<{ role: string; outcome: string; [k: string]: unknown }>; workers: Array<{ processes: Array<{ pid: number | null; command?: string }> }> };
function readTaskRecord(project: string, taskId: string): TaskRecord | null {
  const r = runCli(['task-record', taskId], project, 20_000);
  if (!r.ok || !r.json || typeof r.json !== 'object') return null;
  return r.json as TaskRecord;
}
function finalizeManagerTask(job: Job): void {
  if (!job.managerTaskId || !job.engineTaskId) return;
  const rec = readTaskRecord(job.project, job.engineTaskId);
  if (!rec) return;
  const state = rec.task.state;
  const status = state === 'done' ? 'completed' : state === 'cancelled' ? 'failed' : state === 'waiting_human' ? 'unknown' : 'started';
  const results = rec.results ?? [];
  const result = results.length ? results.map((h) => `${h.role}:${h.outcome}`).join(' · ') : null;
  const handoff = results.length ? JSON.stringify(results[results.length - 1]) : null;
  const processes = (rec.workers ?? []).flatMap((w) => w.processes ?? []).filter((p) => p.pid).map((p) => ({ pid: p.pid as number, command: p.command, verified: false }));
  const ownership = { processes, worktreePath: null, tempAssets: [], tmuxSession: null, tmuxPane: null };
  if (status === 'completed') completeTaskRecord(job.managerTaskId, { result, handoff });
  else updateTaskRecord(job.managerTaskId, { status: status as never, result, handoff, ownership, endedAt: job.endedAt ?? undefined } as never);
}
function syncLiveOwnership(job: Job): void {
  if (!job.managerTaskId || !job.engineTaskId || job.endedAt || Date.now() - job.lastSync < 8000) return;
  job.lastSync = Date.now();
  const rec = readTaskRecord(job.project, job.engineTaskId);
  if (!rec) return;
  for (const p of (rec.workers ?? []).flatMap((w) => w.processes ?? [])) {
    if (p.pid) linkOwnedProcess(job.managerTaskId, p.pid);
  }
}
function linkOwnedProcess(managerTaskId: string, pid: number): void {
  try { linkProcessToTask(managerTaskId, pid); }
  catch { /* engine still owns it; never claim unverified ownership */ }
}
function finish(job: Job, code: number | null): void {
  if (job.endedAt) return;
  job.code = code; job.endedAt = new Date().toISOString();
  persist(job);
  for (const file of job.cleanup) { try { unlinkSync(file); } catch { /* keep for inspection */ } }
  finalizeManagerTask(job);
  job.lastSync = -1;
}
function loadJobs(project: string): Job[] {
  for (const record of readJobRecords(project)) {
    if (jobs.has(record.id)) continue;
    const job: Job = { ...record, child: null, lastSync: 0 };
    jobs.set(job.id, job);
  }
  const list = [...jobs.values()].filter((j) => j.project === project);
  for (const job of list) {
    if (!job.endedAt && job.child === null && !alive(job.pid)) finish(job, null);
    else if (job.endedAt && job.managerTaskId && job.lastSync !== -1) { job.lastSync = -1; finalizeManagerTask(job); }
  }
  return list.sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}
function spawnJob(args: string[], project: string, cleanup: string[] = [], links: { engineTaskId: string; managerTaskId: string | null }): { ok: true; jobId: string } | { ok: false; error: string } {
  const ctx = cliContext();
  if (!ctx) return { ok: false, error: 'cli-not-found' };
  const state = stateRootFor(project);
  try { mkdirSync(state, { recursive: true }); } catch { /* ignore */ }
  const logs = join(state, 'job-logs');
  try { mkdirSync(logs, { recursive: true }); } catch { /* ignore */ }
  const id = randomUUID();
  const outFile = join(logs, `${id}.out.log`), errFile = join(logs, `${id}.err.log`);
  const outFd = openSync(outFile, 'a'), errFd = openSync(errFile, 'a');
  let child: ReturnType<typeof spawn>;
  try {
    child = spawn(ctx.exe, [ctx.cliPath, ...args], { env: { ...ctx.env, UAH_STATE: state }, windowsHide: true, detached: true, stdio: ['ignore', outFd, errFd] });
  } finally { closeSync(outFd); closeSync(errFd); }
  const job: Job = { id, project, pid: child.pid ?? null, child, startedAt: new Date().toISOString(), endedAt: null, code: null, outFile, errFile, cleanup, engineTaskId: links.engineTaskId, managerTaskId: links.managerTaskId, lastSync: 0 };
  child.unref();
  child.once('exit', (code) => finish(job, code));
  child.once('error', () => finish(job, -1));
  jobs.set(id, job);
  persist(job);
  return { ok: true, jobId: id };
}
export function orchestrationJobs(project: string): JobView[] {
  const list = loadJobs(project);
  for (const job of list) syncLiveOwnership(job);
  return list.map(view);
}
export function orchestrationJob(jobId: string): JobView | null {
  const j = jobs.get(jobId);
  if (!j) return null;
  if (!j.endedAt && j.child === null && !alive(j.pid)) finish(j, null);
  if (!j.endedAt) syncLiveOwnership(j);
  return view(j);
}

// ---- availability ----
export interface OrchestrationStatus { available: boolean; error?: string; cliPath: string | null; source: CliSource; stateRoot: string; provider: 'system-node' | 'electron-node' | 'none'; posix: boolean }
let cachedAvailability: { at: number; value: OrchestrationStatus } | null = null;
export function orchestrationStatus(force = false): OrchestrationStatus {
  if (!force && cachedAvailability && Date.now() - cachedAvailability.at < 10_000) return cachedAvailability.value;
  const { cliPath, source } = resolveCli();
  const stateRoot = resolveStateRoot();
  const systemNode = resolveExecutable('node');
  const provider: OrchestrationStatus['provider'] = systemNode ? 'system-node' : existsSync(process.execPath) ? 'electron-node' : 'none';
  let value: OrchestrationStatus;
  if (!cliPath || !existsSync(cliPath)) value = { available: false, error: 'cli-not-found', cliPath, source, stateRoot, provider, posix: process.platform !== 'win32' };
  else {
    const r = runCli(['help'], undefined, 20_000);
    value = r.ok ? { available: true, cliPath, source, stateRoot, provider, posix: process.platform !== 'win32' } : { available: false, error: r.error ?? 'cli-failed', cliPath, source, stateRoot, provider, posix: process.platform !== 'win32' };
  }
  cachedAvailability = { at: Date.now(), value };
  return value;
}

// ---- queries ----
export function orchestrationOverview(project?: string): { ok: boolean; error?: string; data?: unknown } {
  const r = runCli(['status', ...(project ? [project] : [])], project);
  return r.ok ? { ok: true, data: r.json } : { ok: false, error: r.error ?? `cli-exit-${r.code ?? '?'}` };
}
export function orchestrationWorkers(project?: string): { ok: boolean; error?: string; data?: unknown } {
  const r = runCli(['workers', ...(project ? [project] : [])], project);
  return r.ok ? { ok: true, data: r.json } : { ok: false, error: r.error ?? `cli-exit-${r.code ?? '?'}` };
}
export function orchestrationTree(project: string): { ok: boolean; error?: string; data?: unknown } {
  const r = runCli(['tree', project], project);
  return r.ok ? { ok: true, data: r.json } : { ok: false, error: r.error ?? `cli-exit-${r.code ?? '?'}` };
}
export function orchestrationDecisions(project?: string): { ok: boolean; error?: string; data?: unknown } {
  const r = runCli(['decisions'], project);
  return r.ok ? { ok: true, data: r.json } : { ok: false, error: r.error ?? `cli-exit-${r.code ?? '?'}` };
}
export function orchestrationDelivery(project?: string, task?: string): { ok: boolean; error?: string; data?: unknown } {
  const r = runCli(['delivery', ...(task ? [task] : [])], project);
  return r.ok ? { ok: true, data: r.json } : { ok: false, error: r.error ?? `cli-exit-${r.code ?? '?'}` };
}
export function orchestrationLinkProject(projectId: string, root: string, slots = 1, priority = 0): { ok: boolean; error?: string; data?: unknown } {
  if (!projectId.trim() || !root.trim()) return { ok: false, error: 'project-id-and-root-required' };
  const r = runCli(['project-add', projectId.trim(), root.trim(), String(Math.max(1, Math.min(8, slots))), String(Math.max(0, Math.min(9, priority)))], projectId);
  return r.ok ? { ok: true, data: r.json } : { ok: false, error: r.error ?? `cli-exit-${r.code ?? '?'}` };
}
export function orchestrationControl(project: string, action: 'pause' | 'resume' | 'cancel', taskId: string): { ok: boolean; error?: string; data?: unknown } {
  if (!['pause', 'resume', 'cancel'].includes(action)) return { ok: false, error: 'action-invalid' };
  const r = runCli([action, taskId], project);
  return r.ok ? { ok: true, data: r.json } : { ok: false, error: r.error ?? `cli-exit-${r.code ?? '?'}` };
}
export function orchestrationDecide(project: string, id: string, choice: string, actor: string): { ok: boolean; error?: string; data?: unknown } {
  if (!id.trim() || !choice.trim()) return { ok: false, error: 'id-and-choice-required' };
  const r = runCli(['decide', id, choice.slice(0, 200), (actor || 'manager-gui').slice(0, 80)], project);
  return r.ok ? { ok: true, data: r.json } : { ok: false, error: r.error ?? `cli-exit-${r.code ?? '?'}` };
}

/** Enqueue a task in the selected project's isolated state, then run that queue
 * asynchronously (does NOT drain other projects). Explicit user action only. */
export function orchestrationStart(input: { project: string; provider: string; goal: string }): { ok: boolean; error?: string; taskId?: string; jobId?: string } {
  const project = input.project.trim();
  const goal = input.goal.trim();
  if (!project || !goal) return { ok: false, error: 'project-and-goal-required' };
  if (!PROVIDERS.has(input.provider)) return { ok: false, error: 'provider-invalid' };
  if (goal.length > 2000) return { ok: false, error: 'goal-too-long' };
  const created = runCli(['task', project, input.provider, goal], project);
  if (!created.ok) return { ok: false, error: created.error ?? `cli-exit-${created.code ?? '?'}` };
  const taskId = created.json && typeof created.json === 'object' ? (created.json as Record<string, unknown>).id as string | undefined : undefined;
  const job = spawnJob(['run'], project, [], { engineTaskId: taskId ?? '', managerTaskId: null });
  if (!job.ok) return { ok: false, error: job.error, taskId };
  return { ok: true, taskId, jobId: job.jobId };
}

// ---- live provider execution (engine isolated `start <config>` contract) ----
export interface LiveCheck { supported: boolean; posix: boolean; wsl: boolean; reasons: string[] }
export function orchestrationLiveCheck(): LiveCheck {
  const posix = process.platform !== 'win32';
  const wsl = process.platform === 'win32' && resolveExecutable('wsl') !== null;
  const reasons: string[] = [];
  if (!posix) reasons.push(wsl ? 'live-requires-posix-or-wsl-native-manager' : 'live-requires-posix-manager');
  reasons.push('live-requires-synthetic-workspace-and-pinned-verifier-config');
  reasons.push('per-role-provider-override-unsupported-by-engine');
  return { supported: posix, posix, wsl, reasons };
}

/** Launch the engine's own isolated `start <config>` for real providers.
 * POSIX-only by engine invariant. The config must be the existing
 * ProfileRunConfig (workspaces/verifiers/accounts). No fabricated workspace. */
export function orchestrationStartLive(project: string, configPath: string): { ok: boolean; error?: string; jobId?: string } {
  if (process.platform === 'win32') {
    return { ok: false, error: 'live-requires-posix-manager' };
  }
  const path = configPath.trim();
  if (!path || !existsSync(path)) return { ok: false, error: 'config-not-found' };
  let config: Record<string, unknown>;
  try { config = JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>; } catch { return { ok: false, error: 'config-parse-error' }; }
  if (config.mode !== 'new-cli-test') return { ok: false, error: 'config-mode-must-be-new-cli-test' };
  if (!config.workspaces || typeof config.workspaces !== 'object') return { ok: false, error: 'config-workspaces-required' };
  if (!config.controlRoot || typeof config.controlRoot !== 'string') return { ok: false, error: 'config-controlRoot-required' };
  const job = spawnJob(['start', path], project, [], { engineTaskId: '', managerTaskId: null });
  return job.ok ? { ok: true, jobId: job.jobId } : { ok: false, error: job.error };
}

/** Generate a ProfileRunConfig skeleton for the selected project from the
 * user's choice of providers/accounts. Workspace marker and verifier are NOT
 * fabricated: the user must point to the existing synthetic workspace/verifier. */
export function orchestrationLiveConfigTemplate(project: string, root: string): { ok: true; config: unknown } | { ok: false; error: string } {
  if (!project.trim() || !root.trim()) return { ok: false, error: 'project-and-root-required' };
  return {
    ok: true,
    config: {
      mode: 'new-cli-test',
      workspaces: { [project]: root },
      accounts: {},
      verifiers: { [project]: { path: '', sha256: '' } },
      controlRoot: join(stateRootFor(project), 'control'),
      slots: 2,
      waitForDecisionsMs: 0,
      note: '기존 isolated 실행 계약: synthetic workspace marker(.uah-test-workspace.json)와 고정 verifier가 필요합니다. 이 파일을 채운 뒤 live 실행을 누르세요.',
    },
  };
}

// ---- native user-project execution (engine `run-native` contract) ----
export interface NativeRoleInput { provider: string; account?: string | null; model?: string | null }
export interface NativeRolePlan { provider: string; account: string | null; model: string | null }
export type NativeRoles = Record<string, NativeRolePlan>;
const NATIVE_ROLES = ['planner', 'builder', 'evaluator', 'finish'] as const;
const REAL_PROVIDERS = new Set(['claude', 'codex', 'opencode']);

function providerExecutable(provider: string): string | null {
  const line = resolveExecutable(provider);
  if (!line) return null;
  if (process.platform === 'win32' && !line.toLowerCase().endsWith('.exe')) {
    if (provider === 'opencode') {
      const native = join(line, '..', 'node_modules', 'opencode-ai', 'bin', 'opencode.exe');
      if (existsSync(native)) return native;
    }
    return null;
  }
  return line;
}

export interface NativeCheck {
  supported: boolean;
  platform: string;
  providers: Array<{ provider: string; executable: string | null; available: boolean }>;
  accounts: Array<{ id: string; provider: string; model: string | null }>;
  reasons: string[];
}
export function orchestrationNativeCheck(): NativeCheck {
  const providers = [...REAL_PROVIDERS].map((provider) => {
    const executable = providerExecutable(provider);
    return { provider, executable, available: executable !== null };
  });
  const reasons: string[] = [];
  for (const p of providers) if (!p.available) reasons.push(`${p.provider}-executable-not-found`);
  const accounts = readAccountProfiles();
  if (!accounts.length) reasons.push('no-registered-account-profiles; inherited local CLI auth will be used');
  return { supported: providers.some((p) => p.available), platform: process.platform, providers, accounts, reasons };
}
function readAccountProfiles(): Array<{ id: string; provider: string; model: string | null }> {
  const root = process.env.UAH_HOME?.trim() || join(process.env.USERPROFILE || process.env.HOME || '', '.local', 'share', 'uah');
  try {
    const raw = JSON.parse(readFileSync(join(root, 'accounts', 'registry.json'), 'utf8')) as { profiles?: unknown };
    if (!Array.isArray(raw.profiles)) return [];
    return raw.profiles.flatMap((p) => {
      if (!p || typeof p !== 'object') return [];
      const o = p as Record<string, unknown>;
      if (typeof o.id !== 'string' || typeof o.provider !== 'string') return [];
      if (!REAL_PROVIDERS.has(o.provider)) return [];
      return [{ id: o.id.slice(0, 64), provider: o.provider, model: typeof o.model === 'string' ? o.model.slice(0, 200) : null }];
    });
  } catch { return []; }
}

function normalizeRoles(input: unknown): { roles: NativeRoles } | { error: string } {
  const source = input && typeof input === 'object' ? input as Record<string, unknown> : {};
  const roles: NativeRoles = {};
  for (const role of NATIVE_ROLES) {
    const raw = source[role];
    if (raw === undefined) continue;
    if (!raw || typeof raw !== 'object') return { error: `role-${role}-invalid` };
    const o = raw as Record<string, unknown>;
    const provider = typeof o.provider === 'string' ? o.provider.trim() : '';
    if (!REAL_PROVIDERS.has(provider)) return { error: `role-${role}-provider-invalid` };
    const account = typeof o.account === 'string' && o.account.trim() ? o.account.trim() : null;
    if (account && !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(account)) return { error: `role-${role}-account-invalid` };
    const model = typeof o.model === 'string' && o.model.trim() ? o.model.trim() : null;
    if (model && (model.length > 200 || /[\0\r\n]/.test(model))) return { error: `role-${role}-model-invalid` };
    roles[role] = { provider, account, model };
  }
  if (!Object.keys(roles).length) return { error: 'at-least-one-role-required' };
  return { roles };
}

export interface NativeStartInput {
  project: string;
  workspace: string;
  goal: string;
  roles?: Record<string, NativeRoleInput>;
  allowUnattended?: boolean;
  timeoutMs?: number;
  verifier?: { command: string; args?: string[] };
}
function normalizeVerifier(input: unknown): { verifier?: { command: string; args: string[] } } | { error: string } {
  if (input === undefined || input === null) return {};
  if (typeof input !== 'object' || Array.isArray(input)) return { error: 'verifier-invalid' };
  const o = input as Record<string, unknown>;
  const command = typeof o.command === 'string' ? o.command.trim() : '';
  if (!command || command.length > 1024 || /[\0\r\n]/.test(command)) return { error: 'verifier-command-invalid' };
  const args = Array.isArray(o.args) ? o.args : [];
  if (!args.every((a) => typeof a === 'string' && a.length <= 1024 && !/[\0\r\n]/.test(a))) return { error: 'verifier-args-invalid' };
  return { verifier: { command, args: args as string[] } };
}
export function orchestrationStartNative(input: NativeStartInput): { ok: boolean; error?: string; taskId?: string; jobId?: string; configPath?: string; managerTaskId?: string | null } {
  const project = input.project.trim(), workspace = input.workspace.trim(), goal = input.goal.trim();
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(project)) return { ok: false, error: 'project-invalid' };
  if (!workspace || !existsSync(workspace)) return { ok: false, error: 'workspace-not-found' };
  if (!goal) return { ok: false, error: 'goal-required' };
  if (goal.length > 2000) return { ok: false, error: 'goal-too-long' };
  const normalized = normalizeRoles(input.roles);
  if ('error' in normalized) return { ok: false, error: normalized.error };
  const verifier = normalizeVerifier(input.verifier);
  if ('error' in verifier) return { ok: false, error: verifier.error };
  const roles = normalized.roles;
  const timeoutMs = input.timeoutMs === undefined ? 300_000 : Math.max(30_000, Math.min(1_800_000, Math.round(input.timeoutMs)));
  const state = stateRootFor(project);
  pruneNativeFiles(state);
  if (loadJobs(project).some((j) => !j.endedAt)) return { ok: false, error: 'job-already-running' };

  const linked = runCli(['project-add', project, workspace, '1', '0'], project);
  if (!linked.ok) {
    const status = orchestrationOverview(project);
    const projects = status.ok && status.data && typeof status.data === 'object' ? (status.data as { projects?: Array<{ id?: string; root?: string }> }).projects : undefined;
    const existing = projects?.find((p) => p.id === project);
    if (!existing) return { ok: false, error: linked.error ? `project-link-failed:${linked.error}` : 'project-link-failed' };
  }
  const first = roles.planner?.provider ?? roles.builder?.provider ?? Object.values(roles)[0].provider;
  const taskId = 'task-' + randomUUID();
  const taskPath = join(state, `native-task-${randomUUID()}.json`);
  writeFileSync(taskPath, JSON.stringify({
    id: taskId,
    project,
    issue: `mock:native/${taskId}`,
    prompt: goal,
    provider: first,
    budget: 1,
    maxAttempts: 12,
    plan: { roles, allowUnattended: input.allowUnattended === true, timeoutMs },
  }, null, 2), 'utf8');
  const added = runCli(['task-add', taskPath], project);
  if (!added.ok) return { ok: false, error: added.error ?? `task-add-failed-${added.code ?? '?'}` };
  let managerTaskId: string | null = null;
  try {
    const created = createTaskRecord({
      id: `orch-${randomUUID().slice(0, 12)}`,
      title: `Orchestration · ${goal.slice(0, 90)}`,
      role: 'orchestration',
      projectId: project,
      workspacePath: workspace,
      host: currentHostLabel(),
      provider: first,
      status: 'started',
      orchestrationTaskId: taskId,
    });
    managerTaskId = created.ok ? created.task?.id ?? null : null;
  } catch { /* Manager Registry may not be configured; engine still runs */ }
  const configPath = join(state, `native-run-${randomUUID()}.json`);
  writeFileSync(configPath, JSON.stringify({
    mode: 'native',
    workspaces: { [project]: workspace },
    controlRoot: join(state, 'control'),
    slots: 1,
    waitForDecisionsMs: 0,
    roles,
    tasks: [taskId],
    allowUnattended: input.allowUnattended === true,
    timeoutMs,
    ...(verifier.verifier ? { verifiers: { [project]: verifier.verifier } } : {}),
  }, null, 2), 'utf8');
  const job = spawnJob(['run-native', configPath], project, [taskPath, configPath], { engineTaskId: taskId, managerTaskId });
  if (!job.ok) {
    if (managerTaskId) { try { updateTaskRecord(managerTaskId, { status: 'failed' as never, endedAt: new Date().toISOString() } as never); } catch { /* ignore */ } }
    return { ok: false, error: job.error, taskId, configPath, managerTaskId };
  }
  return { ok: true, taskId, jobId: job.jobId, configPath, managerTaskId };
}
/** Write the exact engine config without starting anything (dry run). */
export function orchestrationNativePlan(project: string, workspace: string, rolesInput: unknown, allowUnattended = false, timeoutMs = 300_000, verifierInput?: unknown): { ok: boolean; error?: string; configPath?: string; config?: unknown } {
  if (!project.trim() || !workspace.trim()) return { ok: false, error: 'project-and-workspace-required' };
  if (!existsSync(workspace)) return { ok: false, error: 'workspace-not-found' };
  const normalized = normalizeRoles(rolesInput);
  if ('error' in normalized) return { ok: false, error: normalized.error };
  const verifier = normalizeVerifier(verifierInput);
  if ('error' in verifier) return { ok: false, error: verifier.error };
  const config = {
    mode: 'native',
    workspaces: { [project]: workspace },
    controlRoot: join(stateRootFor(project), 'control'),
    slots: 1,
    waitForDecisionsMs: 0,
    roles: normalized.roles,
    allowUnattended: allowUnattended === true,
    timeoutMs: Math.max(30_000, Math.min(1_800_000, Math.round(timeoutMs))),
    ...(verifier.verifier ? { verifiers: { [project]: verifier.verifier } } : {}),
  };
  const configPath = join(stateRootFor(project), `native-run-${randomUUID()}.json`);
  writeFileSync(configPath, JSON.stringify(config, null, 2), 'utf8');
  return { ok: true, configPath, config };
}
