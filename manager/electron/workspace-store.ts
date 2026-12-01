// Workspace Registry store (Electron main). Reads/writes the EXISTING ws CLI
// registry `<root>/Registry/projects.json`; no separate GUI database. Writes are
// atomic (tmp + replace), keep a timestamped backup, and append journal.jsonl.
// Root resolution: userData setting > $WS_ROOT > none. Never hardcodes a
// personal absolute path as a product default.
import { app, shell } from 'electron';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync, copyFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import {
  parseRegistry, buildRegisterEntry, applyRegister, applyPlannedPath, filterProjects, toNativePath,
  isPosixInternalPath, type WorkspaceProject, type RegisterInput,
} from './workspace-registry.js';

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

export type RootSource = 'setting' | 'env' | 'none';

export function resolveRoot(): { root: string | null; source: RootSource } {
  const setting = readSettings().root;
  if (setting) return { root: setting, source: 'setting' };
  const env = process.env.WS_ROOT;
  if (env && env.trim()) return { root: env.trim(), source: 'env' };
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
  generatedAt: string | null;
  host: string | null;
  summary: { projects: number; protected: number; byStatus: Record<string, number>; checkouts: number; worktrees: number } | null;
  projects: WorkspaceProjectDto[];
}

function toDto(p: WorkspaceProject): WorkspaceProjectDto {
  const { primary, planned_path, ...rest } = p;
  const primaryPath = primary ? toNativePath(primary.path, IS_WIN) : null;
  return {
    ...rest,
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
    return {
      root, source, exists: true,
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

type RawRead = { ok: true; root: string; raw: Record<string, unknown> } | { ok: false; error: string };
function readRaw(): RawRead {
  const { root } = resolveRoot();
  if (!root) return { ok: false, error: 'registry-not-configured' };
  const path = registryPath(root);
  if (!existsSync(path)) return { ok: false, error: 'registry-missing' };
  try {
    const raw = JSON.parse(readFileSync(path, 'utf8')) as unknown;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: 'registry-not-an-object' };
    return { ok: true, root, raw: raw as Record<string, unknown> };
  } catch { return { ok: false, error: 'registry-parse-error' }; }
}

/** Atomic write: backup existing file, tmp+replace, append journal. */
function commit(root: string, data: Record<string, unknown>, action: string, meta: Record<string, unknown>): void {
  const path = registryPath(root);
  const bdir = backupDir(root);
  mkdirSync(bdir, { recursive: true });
  if (existsSync(path)) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    try { copyFileSync(path, join(bdir, `projects.${stamp}.json`)); } catch { /* best effort */ }
  }
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  renameSync(tmp, path);
  mkdirSync(dirname(journalPath(root)), { recursive: true });
  const entry = { ts: new Date().toISOString(), action, ...meta };
  try { writeFileSync(journalPath(root), `${JSON.stringify(entry)}\n`, { encoding: 'utf8', flag: 'a' }); } catch { /* best effort */ }
}

export function registerProject(input: RegisterInput): { ok: boolean; error?: string } {
  const read = readRaw();
  if (!read.ok) return { ok: false, error: read.error };
  const built = buildRegisterEntry(input);
  if (!built.ok) return { ok: false, error: built.error };
  const applied = applyRegister(read.raw, built.entry);
  if (!applied.ok) return { ok: false, error: applied.error };
  commit(read.root, applied.data, 'register', { project: built.entry.id, path: built.entry.primary?.path });
  return { ok: true };
}

export function updatePlannedPath(id: string, plannedPath: string): { ok: boolean; error?: string } {
  const read = readRaw();
  if (!read.ok) return { ok: false, error: read.error };
  const applied = applyPlannedPath(read.raw, id, plannedPath);
  if (!applied.ok) return { ok: false, error: applied.error };
  commit(read.root, applied.data, 'planned-path', { project: id, planned_path: plannedPath });
  return { ok: true };
}

export interface OpenResult { ok: boolean; path?: string; error?: string }
export async function openProject(id: string): Promise<OpenResult> {
  const state = getState();
  if (!state.exists) return { ok: false, error: state.error ?? 'registry-missing' };
  const project = state.projects.find((p) => p.id.toLowerCase() === id.toLowerCase());
  if (!project) return { ok: false, error: 'not-found' };
  const raw = project.primaryPath ?? project.plannedPath;
  if (!raw) return { ok: false, error: 'no-path' };
  if (IS_WIN && isPosixInternalPath(raw)) return { ok: false, error: 'posix-internal-path', path: raw };
  if (!existsSync(raw)) return { ok: false, error: 'path-missing', path: raw };
  const err = await shell.openPath(raw);
  // shell.openPath resolves to '' on success, a message on failure.
  if (err) return { ok: false, error: err, path: raw };
  return { ok: true, path: raw };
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
