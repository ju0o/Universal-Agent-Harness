// Maintenance preview + selected execution. Only resources owned by completed
// Tasks and re-verified at execution time are eligible. Never deletes project
// dirs, never stops unrelated processes, never performs WSL-wide shutdown.
import { existsSync, readdirSync, statSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { getTasksState } from './tasks-store.js';
import { getState, resolveRoot } from './workspace-store.js';
import { inspectGitPath, type GitInfo } from './git-status.js';
import { verifyProcess, verifyCleanupOwnership, verifyTmuxPane, currentHostLabel } from './process-verify.js';
import { isWorktreeSafeForCleanup, classifyTempAsset, summarizePreview, taskTempRoot, type MaintenanceCandidate, type MaintenancePreview } from './maintenance.js';
import { acquireRegistryLock } from './registry-lock.js';
import type { Task } from './tasks.js';

const IS_WIN = process.platform === 'win32';
const MAX_SCAN_ENTRIES = 20_000;
const ACTIVE_STATUSES = new Set(['registered', 'started', 'running', 'unknown']);

function dirSize(path: string): number {
  let total = 0, seen = 0;
  const walk = (p: string, depth: number) => {
    if (seen > MAX_SCAN_ENTRIES || depth > 32) return;
    try {
      const st = statSync(p, { throwIfNoEntry: false });
      if (!st) return;
      if (st.isSymbolicLink()) return;
      if (st.isFile()) { total += st.size; seen++; return; }
      if (st.isDirectory()) { seen++; for (const name of readdirSync(p)) walk(join(p, name), depth + 1); }
    } catch { /* skip unreadable */ }
  };
  walk(path, 0);
  return total;
}

function gitInfoFor(path: string): GitInfo { return inspectGitPath(path); }

function projectRoots(): string[] {
  const st = getState();
  return st.projects.flatMap((p) => [p.primaryPath, p.plannedPath].filter((x): x is string => !!x));
}

/** Confirm the worktree branch is already merged into the base repo's HEAD. */
function isBranchMerged(baseCwd: string | undefined, branch: string | null): boolean | null {
  if (!baseCwd || !branch || (IS_WIN && /^\/(home|mnt\/wsl)\//i.test(baseCwd.replace(/\\/g, '/')))) return null;
  try {
    const r = spawnSync('git', ['-C', baseCwd, 'merge-base', '--is-ancestor', branch, 'HEAD'], { encoding: 'utf8', windowsHide: true, timeout: 20_000 });
    if (r.status === 0) return true;
    if (r.status === 1) return false;
    return null;
  } catch { return null; }
}

function norm(p: string): string { return p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase(); }

interface ActiveRefs { pids: Set<number>; paths: Set<string> }
function activeRefs(tasks: Task[], excludeTaskId: string): ActiveRefs {
  const pids = new Set<number>(); const paths = new Set<string>();
  for (const t of tasks) {
    if (t.id === excludeTaskId || !ACTIVE_STATUSES.has(t.status)) continue;
    for (const p of t.ownership.processes) pids.add(p.pid);
    if (t.ownership.worktreePath) paths.add(norm(t.ownership.worktreePath));
    if (t.worktreePath) paths.add(norm(t.worktreePath));
    for (const tmp of t.ownership.tempAssets) paths.add(norm(tmp));
  }
  return { pids, paths };
}

export interface MaintenancePreviewResult { ok: boolean; error?: string; preview?: MaintenancePreview; registeredTaskIds?: string[] }

export function previewMaintenance(taskId?: string): MaintenancePreviewResult {
  const root = resolveRoot().root;
  if (!root) return { ok: false, error: 'registry-not-configured' };
  const allTasks = getTasksState().tasks;
  const tasks = allTasks.filter((t) => t.status === 'completed' && (!taskId || t.id === taskId));
  const workspaceState = getState();
  const roots = workspaceState.projects.flatMap((p) => [p.primaryPath, p.plannedPath].filter((x): x is string => !!x));
  const projectById = new Map(workspaceState.projects.map((p) => [p.id, p]));
  const host = currentHostLabel();
  const out: MaintenanceCandidate[] = [];
  for (const task of tasks) {
    const project = projectById.get(task.projectId);
    const blocked = project?.protected === true || (project?.status ?? '').toUpperCase() === 'PROTECTED';
    const archived = project?.archived === true;
    const baseReason = blocked ? 'protected-project' : archived ? 'archived-project' : null;
    const refs = activeRefs(allTasks, task.id);

    // Worktree
    const wtPath = task.ownership.worktreePath ?? task.worktreePath;
    if (wtPath) {
      if (baseReason) out.push({ id: `wt:${task.id}:${wtPath}`, kind: 'worktree', taskId: task.id, projectId: task.projectId, label: wtPath, path: wtPath, estimatedBytes: 0, memoryBytes: 0, safety: 'preserve', reason: baseReason });
      else if (refs.paths.has(norm(wtPath))) out.push({ id: `wt:${task.id}:${wtPath}`, kind: 'worktree', taskId: task.id, projectId: task.projectId, label: wtPath, path: wtPath, estimatedBytes: 0, memoryBytes: 0, safety: 'preserve', reason: 'shared-with-active-task' });
      else if (IS_WIN && /^\/(home|mnt\/wsl)\//i.test(wtPath.replace(/\\/g, '/'))) out.push({ id: `wt:${task.id}:${wtPath}`, kind: 'worktree', taskId: task.id, projectId: task.projectId, label: wtPath, path: wtPath, estimatedBytes: 0, memoryBytes: 0, safety: 'preserve', reason: 'wsl-internal-path' });
      else {
        const g = gitInfoFor(wtPath);
        const merged = isBranchMerged(task.workspacePath, g.branch);
        const verdict = isWorktreeSafeForCleanup(g, { merged });
        out.push({ id: `wt:${task.id}:${wtPath}`, kind: 'worktree', taskId: task.id, projectId: task.projectId, label: wtPath, path: wtPath, estimatedBytes: verdict.safe ? dirSize(wtPath) : 0, memoryBytes: 0, safety: verdict.safe ? 'safe' : 'preserve', reason: verdict.reason });
      }
    }

    // Owned processes — strict host/start-time/executable match only.
    for (const proc of task.ownership.processes) {
      if (baseReason) { out.push({ id: `proc:${task.id}:${proc.pid}`, kind: 'process', taskId: task.id, projectId: task.projectId, label: `pid ${proc.pid}`, pid: proc.pid, estimatedBytes: 0, memoryBytes: 0, safety: 'preserve', reason: baseReason }); continue; }
      if (refs.pids.has(proc.pid)) { out.push({ id: `proc:${task.id}:${proc.pid}`, kind: 'process', taskId: task.id, projectId: task.projectId, label: `pid ${proc.pid}`, pid: proc.pid, estimatedBytes: 0, memoryBytes: 0, safety: 'preserve', reason: 'shared-with-active-task' }); continue; }
      const r = verifyCleanupOwnership({ pid: proc.pid, startedAt: proc.startedAt, executable: proc.executable, host: task.host }, { currentHost: host });
      const alive = r.owned && r.evidence.alive;
      out.push({ id: `proc:${task.id}:${proc.pid}`, kind: 'process', taskId: task.id, projectId: task.projectId, label: `pid ${proc.pid}${r.evidence.command ? ` · ${String(r.evidence.command).slice(0, 60)}` : ''}`, pid: proc.pid, estimatedBytes: 0, memoryBytes: alive ? (r.evidence.memoryBytes ?? 0) : 0, safety: alive ? 'safe' : 'preserve', reason: alive ? 'strict-ownership-alive' : r.reason });
    }

    // Temp assets — must be proven task-owned (task temp root), not just in scope.
    for (const temp of task.ownership.tempAssets) {
      if (!existsSync(temp)) continue;
      const cls = classifyTempAsset({ path: temp, taskId: task.id, workspace: task.workspacePath, projectRoots: roots, tmpRoot: tmpdir() });
      const preserveReason = baseReason ?? (refs.paths.has(norm(temp)) ? 'shared-with-active-task' : (!cls.eligible ? cls.reason : null));
      out.push({ id: `temp:${task.id}:${temp}`, kind: 'temp', taskId: task.id, projectId: task.projectId, label: temp, path: temp, estimatedBytes: preserveReason ? 0 : dirSize(temp), memoryBytes: 0, safety: preserveReason ? 'preserve' : 'safe', reason: preserveReason ?? cls.reason });
    }

    // tmux sessions are never auto-killed (other panes may share the session).
    if (task.tmuxSession) {
      const pane = verifyTmuxPane(task.tmuxSession, task.tmuxPane, task.workspacePath, IS_WIN);
      if (pane.state === 'verified') out.push({ id: `tmux:${task.id}:${task.tmuxSession}`, kind: 'process', taskId: task.id, projectId: task.projectId, label: `tmux ${task.tmuxSession}${pane.paneId ? `/${pane.paneId}` : ''}`, estimatedBytes: 0, memoryBytes: 0, safety: 'preserve', reason: 'tmux-managed-externally' });
    }
  }
  return { ok: true, preview: summarizePreview(out), registeredTaskIds: tasks.map((t) => t.id) };
}

export interface MaintenanceResult { id: string; kind: string; status: 'removed' | 'terminated' | 'preserved' | 'failed'; detail: string }
export interface MaintenanceExecuteResult { ok: boolean; error?: string; warning?: string; results?: MaintenanceResult[]; summary?: { removed: number; terminated: number; preserved: number; failed: number; partial: boolean } }

function killOwned(pid: number, record: { startedAt?: string; executable?: string; host?: string } | undefined, currentHost: string): boolean {
  if (!record) return false;
  const recheck = verifyCleanupOwnership({ pid, startedAt: record.startedAt, executable: record.executable, host: record.host }, { currentHost });
  if (!recheck.owned || !recheck.evidence.alive) return false;
  try { process.kill(pid); } catch { return false; }
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline) {
    if (!verifyProcess(pid).alive) return true;
    spawnSync(process.platform === 'win32' ? 'cmd.exe' : 'sh', process.platform === 'win32' ? ['/c', 'ping -n 1 127.0.0.1 >nul'] : ['-c', 'sleep 0.1'], { windowsHide: true });
  }
  return !verifyProcess(pid).alive;
}

export function executeMaintenance(ids: string[], taskId?: string): MaintenanceExecuteResult {
  const root = resolveRoot().root;
  if (!root) return { ok: false, error: 'registry-not-configured' };
  const fresh = previewMaintenance(taskId);
  if (!fresh.ok || !fresh.preview) return { ok: false, error: fresh.error ?? 'preview-failed' };
  const tasks = getTasksState().tasks;
  const byId = new Map(fresh.preview.candidates.map((c) => [c.id, c]));
  const preserveById = new Map(fresh.preview.preserved.map((c) => [c.id, c]));
  if (!ids.length) return { ok: true, results: [], summary: { removed: 0, terminated: 0, preserved: 0, failed: 0, partial: false } };
  const lock = acquireRegistryLock(root);
  if (!lock.ok) return { ok: false, error: lock.error };
  const results: MaintenanceResult[] = [];
  const host = currentHostLabel();
  try {
    for (const id of ids) {
      lock.touch();
      const safe = byId.get(id);
      if (!safe) {
        const pres = preserveById.get(id);
        results.push({ id, kind: pres?.kind ?? 'unknown', status: 'preserved', detail: pres?.reason ?? 'not-a-candidate-at-execution' });
        continue;
      }
      const c = safe;
      const task = tasks.find((t) => t.id === c.taskId);
      if (c.kind === 'worktree') {
        const g = gitInfoFor(c.path as string);
        const merged = isBranchMerged(task?.workspacePath, g.branch);
        const verdict = isWorktreeSafeForCleanup(g, { merged });
        if (!verdict.safe) { results.push({ id: c.id, kind: c.kind, status: 'preserved', detail: verdict.reason }); continue; }
        const cwd = task?.workspacePath;
        if (!cwd || (IS_WIN && /^\/(home|mnt\/wsl)\//i.test(cwd.replace(/\\/g, '/')))) { results.push({ id: c.id, kind: c.kind, status: 'preserved', detail: 'unsupported-git-engine' }); continue; }
        const r = spawnSync('git', ['-C', cwd, 'worktree', 'remove', c.path as string], { encoding: 'utf8', windowsHide: true, timeout: 60_000 });
        if (r.status === 0 && !existsSync(c.path as string)) results.push({ id: c.id, kind: c.kind, status: 'removed', detail: 'git worktree remove' });
        else results.push({ id: c.id, kind: c.kind, status: 'failed', detail: (r.stderr || 'remove-failed').slice(0, 160) });
      } else if (c.kind === 'process' && c.pid) {
        const record = task?.ownership.processes.find((p) => p.pid === c.pid);
        const r = verifyCleanupOwnership({ pid: c.pid, startedAt: record?.startedAt, executable: record?.executable, host: task?.host }, { currentHost: host });
        if (!r.owned || !r.evidence.alive) { results.push({ id: c.id, kind: c.kind, status: 'preserved', detail: r.reason }); continue; }
        if (killOwned(c.pid, { ...record, host: task?.host }, host)) results.push({ id: c.id, kind: c.kind, status: 'terminated', detail: 'verified owned process ended' });
        else results.push({ id: c.id, kind: c.kind, status: 'failed', detail: 'process still alive' });
      } else if (c.kind === 'temp' && c.path) {
        const cls = task ? classifyTempAsset({ path: c.path, taskId: task.id, workspace: task.workspacePath, projectRoots: projectRoots(), tmpRoot: tmpdir() }) : { eligible: false, reason: 'no-task' };
        if (!cls.eligible) { results.push({ id: c.id, kind: c.kind, status: 'preserved', detail: cls.reason }); continue; }
        try { rmSync(c.path, { recursive: true, force: false }); results.push({ id: c.id, kind: c.kind, status: 'removed', detail: 'task-owned temp removed' }); }
        catch (e) { results.push({ id: c.id, kind: c.kind, status: 'failed', detail: String(e).slice(0, 120) }); }
      }
    }
    const removed = results.filter((r) => r.status === 'removed').length;
    const terminated = results.filter((r) => r.status === 'terminated').length;
    const preserved = results.filter((r) => r.status === 'preserved').length;
    const failed = results.filter((r) => r.status === 'failed').length;
    const partial = (removed + terminated) > 0 && (failed + preserved) > 0;
    try {
      mkdirSync(join(root, 'Registry'), { recursive: true });
      writeFileSync(join(root, 'Registry', 'journal.jsonl'), `${JSON.stringify({ ts: new Date().toISOString(), action: 'maintenance', taskId: taskId ?? null, selected: ids, results, removed, terminated, preserved, failed, partial })}\n`, { encoding: 'utf8', flag: 'a' });
    } catch {
      // Destructive work already happened; report it with a warning instead of
      // pretending the whole run failed and hiding partial results.
      return { ok: true, warning: 'journal-failed', results, summary: { removed, terminated, preserved, failed, partial } };
    }
    return { ok: true, results, summary: { removed, terminated, preserved, failed, partial } };
  } finally { lock.release(); }
}
