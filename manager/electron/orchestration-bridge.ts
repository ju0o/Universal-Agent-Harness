// Bridge to the EXISTING orchestration engine (runtime/cli.ts). We do not build
// a new engine: we invoke the existing `harness` CLI against a local state dir
// and parse its JSON output. Only mock-provider runs are used for automated
// verification; live provider runs stop at the engine's human-decision gate and
// are never auto-approved here.
import { app } from 'electron';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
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
  const next: OrchestrationSettings = {
    cliPath: input.cliPath && input.cliPath.trim() ? input.cliPath.trim() : null,
    stateRoot: input.stateRoot && input.stateRoot.trim() ? input.stateRoot.trim() : null,
  };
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

export function resolveStateRoot(): string {
  const s = readSettings().stateRoot;
  if (s) return s;
  const env = process.env.UAH_ORCH_STATE;
  if (env && env.trim()) return env.trim();
  const root = join(app.getPath('userData'), 'orchestration-state');
  try { mkdirSync(root, { recursive: true }); } catch { /* ignore */ }
  return root;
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

function runCli(args: string[], timeoutMs = TIMEOUT_MS): CliResult {
  const { cliPath } = resolveCli();
  if (!cliPath || !existsSync(cliPath)) return { ok: false, code: null, json: null, stdout: '', stderr: '', error: 'cli-not-found' };
  const stateRoot = resolveStateRoot();
  try { mkdirSync(stateRoot, { recursive: true }); } catch { /* ignore */ }
  const systemNode = resolveExecutable('node');
  const exe = systemNode ?? process.execPath;
  const env: NodeJS.ProcessEnv = { ...process.env, UAH_STATE: stateRoot };
  if (!systemNode) env.ELECTRON_RUN_AS_NODE = '1';
  delete env.UAH_HOME;
  const r = spawnSync(exe, [cliPath, ...args], { encoding: 'utf8', timeout: timeoutMs, env, windowsHide: true });
  if (r.error) return { ok: false, code: null, json: null, stdout: r.stdout ?? '', stderr: r.stderr ?? '', error: String(r.error).slice(0, 200) };
  return { ok: r.status === 0, code: r.status, json: parseJson(r.stdout ?? ''), stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
}

export interface OrchestrationStatus {
  available: boolean;
  error?: string;
  cliPath: string | null;
  source: CliSource;
  stateRoot: string;
  provider: 'system-node' | 'electron-node' | 'none';
}

let cachedAvailability: { at: number; value: OrchestrationStatus } | null = null;
export function orchestrationStatus(force = false): OrchestrationStatus {
  if (!force && cachedAvailability && Date.now() - cachedAvailability.at < 10_000) return cachedAvailability.value;
  const { cliPath, source } = resolveCli();
  const stateRoot = resolveStateRoot();
  const systemNode = resolveExecutable('node');
  const provider: OrchestrationStatus['provider'] = systemNode ? 'system-node' : existsSync(process.execPath) ? 'electron-node' : 'none';
  let value: OrchestrationStatus;
  if (!cliPath || !existsSync(cliPath)) value = { available: false, error: 'cli-not-found', cliPath, source, stateRoot, provider };
  else {
    const r = runCli(['help'], 20_000);
    value = r.ok ? { available: true, cliPath, source, stateRoot, provider } : { available: false, error: r.error ?? 'cli-failed', cliPath, source, stateRoot, provider };
  }
  cachedAvailability = { at: Date.now(), value };
  return value;
}

export function orchestrationOverview(project?: string): { ok: boolean; error?: string; data?: unknown } {
  const r = runCli(['status', ...(project ? [project] : [])]);
  return r.ok ? { ok: true, data: r.json } : { ok: false, error: r.error ?? `cli-exit-${r.code ?? '?'}` };
}
export function orchestrationWorkers(project?: string): { ok: boolean; error?: string; data?: unknown } {
  const r = runCli(['workers', ...(project ? [project] : [])]);
  return r.ok ? { ok: true, data: r.json } : { ok: false, error: r.error ?? `cli-exit-${r.code ?? '?'}` };
}
export function orchestrationTree(project: string): { ok: boolean; error?: string; data?: unknown } {
  const r = runCli(['tree', project]);
  return r.ok ? { ok: true, data: r.json } : { ok: false, error: r.error ?? `cli-exit-${r.code ?? '?'}` };
}
export function orchestrationDecisions(): { ok: boolean; error?: string; data?: unknown } {
  const r = runCli(['decisions']);
  return r.ok ? { ok: true, data: r.json } : { ok: false, error: r.error ?? `cli-exit-${r.code ?? '?'}` };
}
export function orchestrationDelivery(task?: string): { ok: boolean; error?: string; data?: unknown } {
  const r = runCli(['delivery', ...(task ? [task] : [])]);
  return r.ok ? { ok: true, data: r.json } : { ok: false, error: r.error ?? `cli-exit-${r.code ?? '?'}` };
}
export function orchestrationLinkProject(projectId: string, root: string, slots = 1, priority = 0): { ok: boolean; error?: string; data?: unknown } {
  if (!projectId.trim() || !root.trim()) return { ok: false, error: 'project-id-and-root-required' };
  const r = runCli(['project-add', projectId.trim(), root.trim(), String(Math.max(1, Math.min(8, slots))), String(Math.max(0, Math.min(9, priority)))]);
  return r.ok ? { ok: true, data: r.json } : { ok: false, error: r.error ?? `cli-exit-${r.code ?? '?'}` };
}

export function orchestrationControl(action: 'pause' | 'resume' | 'cancel', taskId: string): { ok: boolean; error?: string; data?: unknown } {
  if (!['pause', 'resume', 'cancel'].includes(action)) return { ok: false, error: 'action-invalid' };
  const r = runCli([action, taskId]);
  return r.ok ? { ok: true, data: r.json } : { ok: false, error: r.error ?? `cli-exit-${r.code ?? '?'}` };
}
export function orchestrationDecide(id: string, choice: string, actor: string): { ok: boolean; error?: string; data?: unknown } {
  if (!id.trim() || !choice.trim()) return { ok: false, error: 'id-and-choice-required' };
  const r = runCli(['decide', id, choice.slice(0, 200), (actor || 'manager-gui').slice(0, 80)]);
  return r.ok ? { ok: true, data: r.json } : { ok: false, error: r.error ?? `cli-exit-${r.code ?? '?'}` };
}

/** Create a task in the existing engine and drain it with the mock executor.
 * Live providers stop at the engine's own human-decision gate (no paid call is
 * made by this bridge). Explicit user action only. */
export function orchestrationStart(input: { project: string; provider: string; goal: string }): { ok: boolean; error?: string; taskId?: string; task?: unknown; run?: unknown; overview?: unknown } {
  const project = input.project.trim();
  const goal = input.goal.trim();
  const provider = input.provider;
  if (!project || !goal) return { ok: false, error: 'project-and-goal-required' };
  if (!PROVIDERS.has(provider)) return { ok: false, error: 'provider-invalid' };
  if (goal.length > 2000) return { ok: false, error: 'goal-too-long' };
  const created = runCli(['task', project, provider, goal]);
  if (!created.ok) return { ok: false, error: created.error ?? `cli-exit-${created.code ?? '?'}` };
  const taskId = created.json && typeof created.json === 'object' ? (created.json as Record<string, unknown>).id as string | undefined : undefined;
  const run = runCli(['run']);
  const overview = orchestrationOverview(project);
  return { ok: true, taskId, task: created.json, run: run.json ?? { error: run.error, stderr: run.stderr.slice(0, 400) }, overview: overview.data };
}
