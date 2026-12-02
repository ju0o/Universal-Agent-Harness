// Bridge to the EXISTING orchestration engine (runtime/cli.ts). No new engine.
// - Per-project state dirs so `run` only drains the selected project's queue.
// - Async jobs so long runs do not block the GUI.
// - Live provider execution uses the engine's own isolated `start <config>`
//   contract (POSIX-only by engine invariant); on Windows it is reported as
//   unsupported, never faked as success.
import { app } from 'electron';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { resolveExecutable } from './process-verify.js';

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
export interface JobView { id: string; project: string; state: 'running' | 'exited'; code: number | null; startedAt: string; endedAt: string | null; stdoutTail: string; stderrTail: string }
interface Job { id: string; project: string; child: ReturnType<typeof spawn>; startedAt: string; endedAt: string | null; code: number | null; out: string; err: string }
const jobs = new Map<string, Job>();
const MAX_TAIL = 40_000;

function spawnJob(args: string[], project: string): { ok: true; jobId: string } | { ok: false; error: string } {
  const ctx = cliContext();
  if (!ctx) return { ok: false, error: 'cli-not-found' };
  const state = stateRootFor(project);
  try { mkdirSync(state, { recursive: true }); } catch { /* ignore */ }
  const id = randomUUID();
  const child = spawn(ctx.exe, [ctx.cliPath, ...args], { env: { ...ctx.env, UAH_STATE: state }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  const job: Job = { id, project, child, startedAt: new Date().toISOString(), endedAt: null, code: null, out: '', err: '' };
  child.stdout?.on('data', (d: Buffer) => { job.out = (job.out + d.toString('utf8')).slice(-MAX_TAIL); });
  child.stderr?.on('data', (d: Buffer) => { job.err = (job.err + d.toString('utf8')).slice(-MAX_TAIL); });
  child.on('exit', (code) => { job.code = code; job.endedAt = new Date().toISOString(); });
  child.on('error', (e) => { job.err = (job.err + String(e)).slice(-MAX_TAIL); job.endedAt = new Date().toISOString(); job.code = -1; });
  jobs.set(id, job);
  // keep the registry bounded
  if (jobs.size > 50) { const oldest = [...jobs.values()].sort((a, b) => a.startedAt.localeCompare(b.startedAt))[0]; jobs.delete(oldest.id); }
  return { ok: true, jobId: id };
}
export function orchestrationJob(jobId: string): JobView | null {
  const j = jobs.get(jobId);
  if (!j) return null;
  return { id: j.id, project: j.project, state: j.endedAt ? 'exited' : 'running', code: j.code, startedAt: j.startedAt, endedAt: j.endedAt, stdoutTail: j.out, stderrTail: j.err };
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
  const job = spawnJob(['run'], project);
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
  const job = spawnJob(['start', path], project);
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
