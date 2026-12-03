// Workspace Registry store (Electron main). Reads/writes the EXISTING ws CLI
// registry `<root>/Registry/projects.json`; no separate GUI database. Writes are
// atomic (tmp + replace), keep a timestamped backup, and append journal.jsonl.
// Root resolution: userData setting > $WS_ROOT > none. Never hardcodes a
// personal absolute path as a product default.
import { app, shell } from 'electron';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync, copyFileSync, rmSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { join, dirname } from 'node:path';
import { homedir } from 'node:os';
import {
  parseRegistry, buildRegisterEntry, applyRegister, applyPlannedPath, filterProjects, toNativePath,
  isPosixInternalPath, computeSummary, type WorkspaceProject, type RegisterInput,
} from './workspace-registry.js';
import { inspectGitPath, type GitInfo } from './git-status.js';
import { buildLaunchPlan, runLaunchPlan, type LaunchRequest, type LaunchPlan, type LaunchResult } from './workspace-launch.js';
import { resolveExecutable, verifyWslAvailable } from './process-verify.js';
import { acquireRegistryLock } from './registry-lock.js';

const IS_WIN = process.platform === 'win32';

interface WorkspaceSettings { root: string | null }

function settingsPath(): string { return join(app.getPath('userData'), 'workspace-settings.json'); }

function readSettings(): WorkspaceSettings {
  try {
    const raw = JSON.parse(readFileSync(settingsPath(), 'utf8')) as unknown;
    if (raw && typeof raw === 'object' && typeof (raw as Record<string, unknown>).root === 'string') {
      return { root: (raw as Record<string, unknown>).root as string };
    }
  } catch { /* none */ }
  return { root: null };
}

function writeSettings(next: WorkspaceSettings): void {
  writeFileSync(settingsPath(), JSON.stringify(next, null, 2), 'utf8');
}

export type RootSource = 'setting' | 'env' | 'auto' | 'none';

let autoRootCache: { at: number; root: string | null } | null = null;
function validRegistryRoot(root: string): boolean { return existsSync(join(root, 'Registry', 'projects.json')); }
function walkForRegistry(start: string): string[] {
  const out: string[] = [];
  let dir = start;
  for (let i = 0; i < 8; i++) { out.push(dir); const parent = dirname(dir); if (parent === dir) break; dir = parent; }
  return out;
}
/** Detect the existing ws CLI root without asking. Prefers the installed ws
 * script location (Tools/ws/ws.py -> project root) and only returns a directory
 * that actually contains Registry/projects.json. */
export function detectRegistryRoot(): string | null {
  if (autoRootCache && Date.now() - autoRootCache.at < 30_000) return autoRootCache.root;
  const candidates: string[] = [];
  try {
    const tool = process.platform === 'win32' ? 'where.exe' : 'which';
    const found = spawnSync(tool, ['ws'], { encoding: 'utf8', windowsHide: true, timeout: 5000 });
    for (const line of (found.stdout ?? '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean)) {
      const dir = dirname(line);
      candidates.push(dirname(dirname(dir)));
      candidates.push(dirname(dirname(dirname(dir))));
    }
  } catch { /* ws not installed */ }
  const explicit = process.env.UAH_REGISTRY_ROOT;
  if (explicit?.trim()) candidates.push(explicit.trim());
  candidates.push(...walkForRegistry(process.cwd()));
  candidates.push(...walkForRegistry(app.getAppPath()));
  candidates.push(join(homedir(), 'Development'));
  const unique = [...new Set(candidates.map((x) => x.replace(/[\\/]+$/, '')))];
  const root = unique.find((x) => validRegistryRoot(x)) ?? null;
  autoRootCache = { at: Date.now(), root };
  return root;
}

export function resolveRoot(): { root: string | null; source: RootSource } {
  const setting = readSettings().root;
  if (setting) return { root: setting, source: 'setting' };
  const env = process.env.WS_ROOT;
  if (env && env.trim()) return { root: env.trim(), source: 'env' };
  const auto = detectRegistryRoot();
  if (auto) return { root: auto, source: 'auto' };
  return { root: null, source: 'none' };
}

function registryPath(root: string): string { return join(root, 'Registry', 'projects.json'); }
function journalPath(root: string): string { return join(root, 'Registry', 'journal.jsonl'); }
function backupDir(root: string): string { return join(root, 'Registry', 'backup'); }

export interface WorkspaceProjectDto extends Omit<WorkspaceProject, 'primary' | 'planned_path'> {
  primaryPath: string | null;
  plannedPath: string | null;
  exists: boolean;
}

export interface WorkspaceState {
  root: string | null;
  source: RootSource;
  exists: boolean;
  error?: string;
  registryHash?: string;
  generatedAt: string | null;
  host: string | null;
  summary: { projects: number; protected: number; byStatus: Record<string, number>; checkouts: number; worktrees: number } | null;
  projects: WorkspaceProjectDto[];
}

function toDto(p: WorkspaceProject): WorkspaceProjectDto {
  const { primary, planned_path, ...rest } = p;
  const primaryPath = primary ? toNativePath(primary.path, IS_WIN) : null;
  const checkouts = (rest.checkouts ?? []).map((c) => ({ ...c, path: toNativePath(c.path, IS_WIN) }));
  const worktrees = (rest.worktrees ?? []).map((w) => ({ ...w, path: toNativePath(w.path, IS_WIN) }));
  return {
    ...rest,
    checkouts,
    worktrees,
    primaryPath,
    plannedPath: planned_path ? toNativePath(planned_path, IS_WIN) : null,
    exists: primaryPath ? existsSync(primaryPath) : false,
  };
}

export function getState(): WorkspaceState {
  const { root, source } = resolveRoot();
  if (!root) return { root: null, source, exists: false, error: 'registry-not-configured', generatedAt: null, host: null, summary: null, projects: [] };
  const path = registryPath(root);
  if (!existsSync(path)) return { root, source, exists: false, error: 'registry-missing', generatedAt: null, host: null, summary: null, projects: [] };
  try {
    const parsed = parseRegistry(JSON.parse(readFileSync(path, 'utf8')) as unknown);
    if (!parsed.ok) return { root, source, exists: true, error: parsed.error, generatedAt: null, host: null, summary: null, projects: [] };
    const projects = parsed.data.projectList.map(toDto);
    let registryHash = '';
    try { registryHash = createHash('sha256').update(readFileSync(path, 'utf8')).digest('hex'); } catch { /* ignore */ }
    return {
      root, source, exists: true, registryHash,
      generatedAt: parsed.data.generatedAt, host: parsed.data.host, summary: parsed.data.summary,
      projects: projects.sort((a, b) => a.id.localeCompare(b.id)),
    };
  } catch {
    return { root, source, exists: true, error: 'registry-parse-error', generatedAt: null, host: null, summary: null, projects: [] };
  }
}

export function chooseRoot(folder: string | null): WorkspaceState {
  writeSettings({ root: folder && folder.trim() ? folder.trim() : null });
  return getState();
}

export function search(query: string, status?: string, protectedOnly?: boolean): WorkspaceProjectDto[] {
  const state = getState();
  if (!state.exists) return [];
  const parsed = parseRegistry(JSON.parse(readFileSync(registryPath(state.root as string), 'utf8')) as unknown);
  if (!parsed.ok) return [];
  return filterProjects(parsed.data.projectList, { query, status, protectedOnly }).map(toDto);
}

type RawRead = { ok: true; root: string; raw: Record<string, unknown>; hash: string } | { ok: false; error: string };
function fileHash(buf: string): string { return createHash('sha256').update(buf).digest('hex'); }
function readRaw(): RawRead {
  const { root } = resolveRoot();
  if (!root) return { ok: false, error: 'registry-not-configured' };
  const path = registryPath(root);
  if (!existsSync(path)) return { ok: false, error: 'registry-missing' };
  try {
    const text = readFileSync(path, 'utf8');
    const raw = JSON.parse(text) as unknown;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: 'registry-not-an-object' };
    return { ok: true, root, raw: raw as Record<string, unknown>, hash: fileHash(text) };
  } catch { return { ok: false, error: 'registry-parse-error' }; }
}

/**
 * Atomic, failure-aware write.
 *  1. Abort if the file changed since it was read (lost-update guard).
 *  2. Back up the current file (required; abort on failure, no write).
 *  3. Recompute summary so CLI `status` and GUI agree after the change.
 *  4. tmp + replace.
 *  5. Append journal (required). If the journal append fails, restore the
 *     backup and report failure so the caller never shows success.
 */
function commit(root: string, expectedHash: string, data: Record<string, unknown>, action: string, meta: Record<string, unknown>): { ok: true } | { ok: false; error: string } {
  const lock = acquireRegistryLock(root);
  if (!lock.ok) return { ok: false, error: lock.error };
  try { return commitLocked(root, expectedHash, data, action, meta); }
  finally { lock.release(); }
}

function commitLocked(root: string, expectedHash: string, data: Record<string, unknown>, action: string, meta: Record<string, unknown>): { ok: true } | { ok: false; error: string } {
  const path = registryPath(root);
  const originalText = readFileSync(path, 'utf8');
  const currentHash = fileHash(originalText);
  if (currentHash !== expectedHash) return { ok: false, error: 'registry-changed-externally' };

  const bdir = backupDir(root);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupFile = join(bdir, `projects.${stamp}.json`);
  try {
    mkdirSync(bdir, { recursive: true });
    copyFileSync(path, backupFile);
  } catch { return { ok: false, error: 'backup-failed' }; }

  const projects = Array.isArray(data.projects) ? data.projects as unknown[] : [];
  const next = { ...data, summary: computeSummary(projects, data.summary) };
  const tmp = `${path}.tmp`;
  try {
    // Preserve the existing writer's newline style/trailing newline so GUI and
    // ws.py do not produce spurious whole-file diffs on every write.
    const eol = originalText.includes('\r\n') ? '\r\n' : '\n';
    let text = JSON.stringify(next, null, 2);
    if (eol === '\r\n') text = text.replace(/\n/g, '\r\n');
    if (originalText.endsWith('\n')) text += eol;
    writeFileSync(tmp, text, 'utf8');
    renameSync(tmp, path);
  } catch {
    try { rmSync(tmp, { force: true }); } catch { /* ignore */ }
    return { ok: false, error: 'write-failed' };
  }

  try {
    mkdirSync(dirname(journalPath(root)), { recursive: true });
    const entry = { ts: new Date().toISOString(), action, ...meta };
    writeFileSync(journalPath(root), `${JSON.stringify(entry)}\n`, { encoding: 'utf8', flag: 'a' });
  } catch {
    // Restore the pre-write file; distinguish a failed restore.
    let restored = true;
    try { copyFileSync(backupFile, path); } catch { restored = false; }
    return { ok: false, error: restored ? 'journal-failed' : 'journal-restore-failed' };
  }
  return { ok: true };
}

export function registerProject(input: RegisterInput, expectedHash?: string): { ok: boolean; error?: string } {
  const { root } = resolveRoot();
  if (!root) return { ok: false, error: 'registry-not-configured' };
  const lock = acquireRegistryLock(root);
  if (!lock.ok) return { ok: false, error: lock.error };
  try {
    const read = readRaw();
    if (!read.ok) return { ok: false, error: read.error };
    if (expectedHash && expectedHash !== read.hash) return { ok: false, error: 'registry-changed-externally' };
    const built = buildRegisterEntry(input);
    if (!built.ok) return { ok: false, error: built.error };
    const applied = applyRegister(read.raw, built.entry);
    if (!applied.ok) return { ok: false, error: applied.error };
    const done = commitLocked(read.root, read.hash, applied.data, 'register', { project: built.entry.id, path: built.entry.primary?.path });
    return done.ok ? { ok: true } : { ok: false, error: done.error };
  } finally { lock.release(); }
}

export function updatePlannedPath(id: string, plannedPath: string, expectedHash?: string): { ok: boolean; error?: string } {
  const { root } = resolveRoot();
  if (!root) return { ok: false, error: 'registry-not-configured' };
  const lock = acquireRegistryLock(root);
  if (!lock.ok) return { ok: false, error: lock.error };
  try {
    const read = readRaw();
    if (!read.ok) return { ok: false, error: read.error };
    if (expectedHash && expectedHash !== read.hash) return { ok: false, error: 'registry-changed-externally' };
    const applied = applyPlannedPath(read.raw, id, plannedPath);
    if (!applied.ok) return { ok: false, error: applied.error };
    const done = commitLocked(read.root, read.hash, applied.data, 'planned-path', { project: id, planned_path: plannedPath });
    return done.ok ? { ok: true } : { ok: false, error: done.error };
  } finally { lock.release(); }
}

export interface OpenResult { ok: boolean; path?: string; error?: string }
export async function openProject(id: string): Promise<OpenResult> {
  const state = getState();
  if (!state.exists) return { ok: false, error: state.error ?? 'registry-missing' };
  const project = state.projects.find((p) => p.id.toLowerCase() === id.toLowerCase());
  if (!project) return { ok: false, error: 'not-found' };
  // Open the real baseline path only. planned_path is metadata for a separate
  // move and must never be opened as if the project already lived there.
  const raw = project.primaryPath;
  if (!raw) return { ok: false, error: 'no-primary-path' };
  if (IS_WIN && isPosixInternalPath(raw)) return { ok: false, error: 'posix-internal-path', path: raw };
  if (!existsSync(raw)) return { ok: false, error: 'path-missing', path: raw };
  try { if (!statSync(raw).isDirectory()) return { ok: false, error: 'path-not-directory', path: raw }; }
  catch { return { ok: false, error: 'path-missing', path: raw }; }
  const err = await shell.openPath(raw);
  // shell.openPath resolves to '' on success, a message on failure.
  if (err) return { ok: false, error: err, path: raw };
  return { ok: true, path: raw };
}

export interface GitStatusResult { ok: boolean; error?: string; checkedAt?: string; results?: GitInfo[]; truncated?: boolean; total?: number; hasMore?: boolean; offset?: number; limit?: number; registryStatus?: string; lastVerifiedAt?: string | null; liveSession?: string | null }
export function gitStatusForProject(id: string, opts: { offset?: number; limit?: number } = {}): GitStatusResult {
  const state = getState();
  if (!state.exists) return { ok: false, error: state.error ?? 'registry-missing' };
  const p = state.projects.find((x) => x.id.toLowerCase() === id.toLowerCase());
  if (!p) return { ok: false, error: 'not-found' };
  const paths: string[] = [];
  if (p.primaryPath) paths.push(p.primaryPath);
  for (const c of p.checkouts) if (c.path) paths.push(c.path);
  for (const w of p.worktrees) if (w.path) paths.push(w.path);
  const seen = new Set<string>();
  const uniq: string[] = [];
  for (const x of paths) { const k = x.toLowerCase(); if (!seen.has(k)) { seen.add(k); uniq.push(x); } }
  const offset = Math.max(0, Math.floor(opts.offset ?? 0));
  const limit = Math.max(1, Math.min(50, Math.floor(opts.limit ?? 20)));
  const page = uniq.slice(offset, offset + limit);
  return {
    ok: true, checkedAt: new Date().toISOString(), total: uniq.length, offset, limit,
    hasMore: offset + page.length < uniq.length, truncated: uniq.length > page.length + offset,
    registryStatus: p.status, lastVerifiedAt: p.last_verified_at, liveSession: p.live_session,
    results: page.map((x) => inspectGitPath(x)),
  };
}

export function planProjectLaunch(id: string, req: LaunchRequest): { ok: true; plan: LaunchPlan } | { ok: false; error: string } {
  const state = getState();
  if (!state.exists) return { ok: false, error: state.error ?? 'registry-missing' };
  const p = state.projects.find((x) => x.id.toLowerCase() === id.toLowerCase());
  if (!p) return { ok: false, error: 'not-found' };
  if (!p.primaryPath) return { ok: false, error: 'no-primary-path' };
  let cwd = p.primaryPath;
  if (req.mode === 'wsl-tmux') {
    if (IS_WIN) {
      // tmux runs inside WSL, so it needs the POSIX form (/home/... or /mnt/...).
      cwd = toNativePath(p.primaryPath, false);
      const escaped = cwd.replace(/'/g, "'\\''");
      const probe = spawnSync('wsl.exe', ['-e', 'bash', '-lc', `test -d '${escaped}'`], { encoding: 'utf8', timeout: 15_000, windowsHide: true });
      if (probe.error || probe.status !== 0) return { ok: false, error: 'path-missing' };
    } else {
      try { if (!statSync(cwd).isDirectory()) return { ok: false, error: 'path-not-directory' }; }
      catch { return { ok: false, error: 'path-missing' }; }
    }
  } else {
    if (IS_WIN && isPosixInternalPath(p.primaryPath)) return { ok: false, error: 'posix-internal-path' };
    if (!existsSync(p.primaryPath)) return { ok: false, error: 'path-missing' };
    try { if (!statSync(p.primaryPath).isDirectory()) return { ok: false, error: 'path-not-directory' }; }
    catch { return { ok: false, error: 'path-missing' }; }
  }
  if (req.codexHome && !existsSync(req.codexHome)) return { ok: false, error: 'codex-home-missing' };
  return buildLaunchPlan({
    mode: req.mode, provider: req.provider ?? null, codexHome: req.codexHome ?? null, cwd,
    session: req.session ?? null,
    platform: process.platform === 'win32' ? 'win32' : process.platform === 'darwin' ? 'darwin' : 'linux',
  });
}

/** Launch only when explicitly requested by the user. Preflights the required
 * executable so a missing CLI/terminal is reported as failure, not success. */
export async function launchProject(id: string, req: LaunchRequest): Promise<LaunchResult> {
  const planned = planProjectLaunch(id, req);
  if (!planned.ok) return { ok: false, error: planned.error };
  const need = planned.plan.requires;
  if (need === 'wsl') { if (!verifyWslAvailable()) return { ok: false, error: 'wsl-unavailable', plan: planned.plan }; }
  else if (need && need !== 'sh' && !resolveExecutable(need)) {
    return { ok: false, error: need === 'powershell' ? 'powershell-not-found' : `${need}-not-found`, plan: planned.plan };
  }
  return runLaunchPlan(planned.plan);
}

export function journalTail(tail = 30): string[] {
  const { root } = resolveRoot();
  if (!root) return [];
  const path = journalPath(root);
  if (!existsSync(path)) return [];
  try {
    const lines = readFileSync(path, 'utf8').split('\n').filter(Boolean);
    return lines.slice(-Math.max(1, Math.min(200, tail)));
  } catch { return []; }
}
