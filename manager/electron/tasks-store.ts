// Task store. Tasks live in the SAME Registry root as projects
// (`<root>/Registry/tasks.json`) and every change is journaled to the existing
// `journal.jsonl`. Not a duplicate project registry. Writes are locked, backed
// up, atomic, and failures are reported (never shown as success).
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync, copyFileSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import {
  parseTasks, createTask, applyCreate, applyUpdate, applyComplete, filterTasks, summarizeTasks, normalizeTask,
  ownedResources, type Task, type TaskStatus, type CreateTaskInput, type TasksData, type OwnedProcess,
} from './tasks.js';
import { resolveRoot, getState } from './workspace-store.js';
import { acquireRegistryLock } from './registry-lock.js';
import { verifyProcess, verifyOwnedRecord, verifyTmuxPane, verifyTmuxSession } from './process-verify.js';

function tasksPath(root: string): string { return join(root, 'Registry', 'tasks.json'); }
function journalPath(root: string): string { return join(root, 'Registry', 'journal.jsonl'); }
function backupDir(root: string): string { return join(root, 'Registry', 'backup'); }
function hashText(t: string): string { return createHash('sha256').update(t).digest('hex'); }

export interface TasksState {
  root: string | null;
  exists: boolean;
  error?: string;
  registryHash?: string;
  summary: Record<string, number> | null;
  tasks: Task[];
}

export function getTasksState(): TasksState {
  const { root } = resolveRoot();
  if (!root) return { root: null, exists: false, error: 'registry-not-configured', summary: null, tasks: [] };
  const path = tasksPath(root);
  if (!existsSync(path)) return { root, exists: false, summary: summarizeTasks([]), tasks: [] };
  try {
    const text = readFileSync(path, 'utf8');
    const parsed = parseTasks(JSON.parse(text) as unknown);
    if (!parsed.ok) return { root, exists: true, error: parsed.error, summary: null, tasks: [] };
    return { root, exists: true, registryHash: hashText(text), summary: summarizeTasks(parsed.data.tasks), tasks: parsed.data.tasks };
  } catch { return { root, exists: true, error: 'tasks-parse-error', summary: null, tasks: [] }; }
}

function readRaw(root: string): { raw: Record<string, unknown>; hash: string } {
  const path = tasksPath(root);
  if (!existsSync(path)) return { raw: { schema_version: 1, tasks: [] }, hash: '' };
  const text = readFileSync(path, 'utf8');
  const raw = JSON.parse(text) as unknown;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('tasks-not-an-object');
  return { raw: raw as Record<string, unknown>, hash: hashText(text) };
}

function commitTasksLocked(root: string, expectedHash: string, data: Record<string, unknown>, action: string, meta: Record<string, unknown>): { ok: true } | { ok: false; error: string } {
  const path = tasksPath(root);
  const currentHash = existsSync(path) ? hashText(readFileSync(path, 'utf8')) : '';
  if (expectedHash !== currentHash) return { ok: false, error: 'tasks-changed-externally' };
  const bdir = backupDir(root);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupFile = join(bdir, `tasks.${stamp}.json`);
  try { mkdirSync(bdir, { recursive: true }); if (existsSync(path)) copyFileSync(path, backupFile); }
  catch { return { ok: false, error: 'backup-failed' }; }
  const tmp = `${path}.tmp`;
  try { writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8'); renameSync(tmp, path); }
  catch { try { rmSync(tmp, { force: true }); } catch { /* ignore */ } return { ok: false, error: 'write-failed' }; }
  try {
    mkdirSync(join(root, 'Registry'), { recursive: true });
    writeFileSync(journalPath(root), `${JSON.stringify({ ts: new Date().toISOString(), action, ...meta })}\n`, { encoding: 'utf8', flag: 'a' });
  } catch {
    let restored = true;
    try { if (existsSync(backupFile)) copyFileSync(backupFile, path); else rmSync(path, { force: true }); } catch { restored = false; }
    return { ok: false, error: restored ? 'journal-failed' : 'journal-restore-failed' };
  }
  return { ok: true };
}

/** Acquire the shared Registry lock for the WHOLE read-modify-write. */
function withTasksLock<T>(root: string, fn: () => T): { ok: true; value: T } | { ok: false; error: string } {
  const lock = acquireRegistryLock(root);
  if (!lock.ok) return { ok: false, error: lock.error };
  try { return { ok: true, value: fn() }; } finally { lock.release(); }
}

export function createTaskRecord(input: CreateTaskInput & { expectedHash?: string }): { ok: boolean; error?: string; task?: Task; state?: TasksState } {
  const { root } = resolveRoot();
  if (!root) return { ok: false, error: 'registry-not-configured' };
  const reg = getState();
  const project = reg.projects.find((p) => p.id.toLowerCase() === input.projectId.toLowerCase());
  if (!project) return { ok: false, error: 'project-not-found' };
  if (!project.primaryPath) return { ok: false, error: 'project-no-primary-path' };
  const wsPath = (input.workspacePath || project.primaryPath).trim();
  if (wsPath.toLowerCase() !== project.primaryPath.toLowerCase()) return { ok: false, error: 'workspace-path-mismatch' };
  const built = createTask({ ...input, workspacePath: project.primaryPath });
  if (!built.ok) return { ok: false, error: built.error };
  const locked = withTasksLock(root, () => {
    let read: { raw: Record<string, unknown>; hash: string };
    try { read = readRaw(root); } catch (e) { return { ok: false, error: String(e).slice(0, 80) } as const; }
    if (input.expectedHash !== undefined && input.expectedHash !== read.hash) return { ok: false, error: 'tasks-changed-externally' } as const;
    const applied = applyCreate(read.raw, built.task);
    if (!applied.ok) return { ok: false, error: applied.error } as const;
    const done = commitTasksLocked(root, read.hash, applied.data, 'task-create', { task: built.task.id, project: built.task.projectId });
    if (!done.ok) return { ok: false, error: done.error } as const;
    return { ok: true, task: built.task, state: getTasksState() } as const;
  });
  return locked.ok ? locked.value : { ok: false, error: locked.error };
}

const PATCH_FIELDS = ['title', 'role', 'status', 'provider', 'accountId', 'nativeSession', 'tmuxSession', 'tmuxPane', 'startedAt', 'endedAt', 'lastCheckedAt', 'liveState', 'orchestrationTaskId', 'ownership', 'result', 'handoff'] as const;

export function updateTaskRecord(id: string, patch: Partial<Task> & { expectedHash?: string }): { ok: boolean; error?: string; task?: Task; state?: TasksState } {
  const { root } = resolveRoot();
  if (!root) return { ok: false, error: 'registry-not-configured' };
  const clean: Partial<Task> = {};
  for (const k of PATCH_FIELDS) if ((patch as Record<string, unknown>)[k] !== undefined) (clean as Record<string, unknown>)[k] = (patch as Record<string, unknown>)[k];
  const locked = withTasksLock(root, () => {
    let read: { raw: Record<string, unknown>; hash: string };
    try { read = readRaw(root); } catch (e) { return { ok: false, error: String(e).slice(0, 80) } as const; }
    if (patch.expectedHash !== undefined && patch.expectedHash !== read.hash) return { ok: false, error: 'tasks-changed-externally' } as const;
    const applied = applyUpdate(read.raw, id, clean);
    if (!applied.ok) return { ok: false, error: applied.error } as const;
    const done = commitTasksLocked(root, read.hash, applied.data, 'task-update', { task: id, status: applied.task.status });
    if (!done.ok) return { ok: false, error: done.error } as const;
    return { ok: true, task: applied.task, state: getTasksState() } as const;
  });
  return locked.ok ? locked.value : { ok: false, error: locked.error };
}

export function completeTaskRecord(id: string, input: { result?: string | null; handoff?: string | null; expectedHash?: string }): { ok: boolean; error?: string; task?: Task; state?: TasksState } {
  const { root } = resolveRoot();
  if (!root) return { ok: false, error: 'registry-not-configured' };
  const locked = withTasksLock(root, () => {
    let read: { raw: Record<string, unknown>; hash: string };
    try { read = readRaw(root); } catch (e) { return { ok: false, error: String(e).slice(0, 80) } as const; }
    if (input.expectedHash !== undefined && input.expectedHash !== read.hash) return { ok: false, error: 'tasks-changed-externally' } as const;
    const applied = applyComplete(read.raw, id, { result: input.result ?? null, handoff: input.handoff ?? null });
    if (!applied.ok) return { ok: false, error: applied.error } as const;
    const done = commitTasksLocked(root, read.hash, applied.data, 'task-complete', { task: id });
    if (!done.ok) return { ok: false, error: done.error } as const;
    return { ok: true, task: applied.task, state: getTasksState() } as const;
  });
  return locked.ok ? locked.value : { ok: false, error: locked.error };
}

/** Capture live OS evidence (start time + executable + command) for a launched
 * process so later cleanup can require an exact match. */
export function linkProcessToTask(id: string, pid: number): { ok: boolean; error?: string; task?: Task; state?: TasksState } {
  const { root } = resolveRoot();
  if (!root) return { ok: false, error: 'registry-not-configured' };
  const ev = verifyProcess(pid);
  if (!ev.alive || ev.verify !== 'verified') return { ok: false, error: 'process-not-verified' };
  const locked = withTasksLock(root, () => {
    let read: { raw: Record<string, unknown>; hash: string };
    try { read = readRaw(root); } catch (e) { return { ok: false, error: String(e).slice(0, 80) } as const; }
    const rawTask = (Array.isArray(read.raw.tasks) ? read.raw.tasks as unknown[] : []).find((t) => t && typeof t === 'object' && (t as Record<string, unknown>).id === id);
    const task = normalizeTask(rawTask);
    if (!task) return { ok: false, error: 'not-found' } as const;
    const ownership = { ...task.ownership, processes: [...task.ownership.processes.filter((p) => p.pid !== pid), { pid, startedAt: ev.startTime, command: ev.command, executable: ev.executable, verified: true }] };
    const applied = applyUpdate(read.raw, id, { ownership } as Partial<Task>);
    if (!applied.ok) return { ok: false, error: applied.error } as const;
    const done = commitTasksLocked(root, read.hash, applied.data, 'task-link-process', { task: id, pid });
    if (!done.ok) return { ok: false, error: done.error } as const;
    return { ok: true, task: applied.task, state: getTasksState() } as const;
  });
  return locked.ok ? locked.value : { ok: false, error: locked.error };
}

export interface VerifyResult {
  ok: boolean;
  error?: string;
  task?: Task;
  state?: TasksState;
  evidence?: { processes: (OwnedProcess & { alive: boolean; verify: string; reason: string })[]; tmux: string; tmuxVerified: boolean };
}

/** Verify ownership evidence and update status honestly. Never auto-completes.
 * The write uses the initial read hash so a concurrent external edit is refused. */
export function verifyTaskOwnership(id: string): VerifyResult {
  const { root } = resolveRoot();
  if (!root) return { ok: false, error: 'registry-not-configured' };
  let read: { raw: Record<string, unknown>; hash: string };
  try { read = readRaw(root); } catch (e) { return { ok: false, error: String(e).slice(0, 80) }; }
  const rawTask = (Array.isArray(read.raw.tasks) ? read.raw.tasks as unknown[] : []).find((t) => t && typeof t === 'object' && (t as Record<string, unknown>).id === id);
  const task = normalizeTask(rawTask);
  if (!task) return { ok: false, error: 'not-found' };

  const commandHint = task.provider !== 'manual' ? task.provider : undefined;
  const procEvidence = task.ownership.processes.map((p) => {
    const r = verifyOwnedRecord({ pid: p.pid, startedAt: p.startedAt, command: p.command }, { commandHint });
    return { ...p, alive: r.evidence.alive, verify: r.owned ? 'verified' : r.evidence.alive ? 'alive-unmatched' : r.reason, reason: r.reason, command: r.evidence.command ?? p.command, startedAt: p.startedAt ?? r.evidence.startTime };
  });
  const anyVerifiedProcess = procEvidence.some((p) => p.verify === 'verified' && p.alive);
  // tmux: session existence alone is NOT ownership; require a pane linked to the workspace path.
  let tmux: string = 'unavailable';
  let tmuxVerified = false;
  if (task.tmuxSession) {
    const pane = verifyTmuxPane(task.tmuxSession, task.tmuxPane, task.workspacePath, process.platform === 'win32');
    tmux = pane.state;
    tmuxVerified = pane.state === 'verified';
  }
  const alive = anyVerifiedProcess || tmuxVerified;
  const now = new Date().toISOString();
  // Completion and process liveness are separate: never downgrade a terminal status.
  const terminal = task.status === 'completed' || task.status === 'failed';
  const nextStatus: TaskStatus = terminal ? task.status : (alive ? 'running' : 'unknown');
  const ownership = { ...task.ownership, processes: procEvidence.map(({ alive: a, verify, reason, ...rest }) => ({ ...rest, verified: verify === 'verified' && a })) };
  const unknownEvidence = procEvidence.length === 0 || procEvidence.some((p) => p.verify === 'unavailable');
  const patch: Partial<Task> = { status: nextStatus, lastCheckedAt: now, liveState: alive ? 'alive' : unknownEvidence ? 'unknown' : 'not-found', ownership };
  const appliedOut = withTasksLock(root, () => {
    let readNow: { raw: Record<string, unknown>; hash: string };
    try { readNow = readRaw(root); } catch (e) { return { ok: false, error: String(e).slice(0, 80) } as const; }
    if (readNow.hash !== read.hash) return { ok: false, error: 'tasks-changed-externally' } as const;
    const applied = applyUpdate(readNow.raw, id, patch, now);
    if (!applied.ok) return { ok: false, error: applied.error } as const;
    const done = commitTasksLocked(root, readNow.hash, applied.data, 'task-verify', { task: id, status: nextStatus, live: alive });
    if (!done.ok) return { ok: false, error: done.error } as const;
    return { ok: true, task: applied.task, state: getTasksState(), evidence: { processes: procEvidence, tmux, tmuxVerified } } as const;
  });
  return appliedOut.ok ? appliedOut.value : { ok: false, error: appliedOut.error };
}

export { filterTasks, ownedResources };
