// Maintenance preview + selected execution. Only resources owned by completed
// Tasks and re-verified at execution time are eligible. Never deletes project
// dirs, never stops unrelated processes, never performs WSL-wide shutdown.
import { existsSync, readdirSync, statSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { getTasksState } from './tasks-store.js';
import { getState } from './workspace-store.js';
import { inspectGitPath, type GitInfo } from './git-status.js';
import { verifyOwnedRecord, verifyProcess, verifyTmuxPane } from './process-verify.js';
import { isWorktreeSafeForCleanup, isTempInScope, summarizePreview, type MaintenanceCandidate, type MaintenancePreview } from './maintenance.js';
import { acquireRegistryLock } from './registry-lock.js';
import { resolveRoot } from './workspace-store.js';
import { writeFileSync, mkdirSync } from 'node:fs';

const IS_WIN = process.platform === 'win32';
const MAX_SCAN_ENTRIES = 20_000;

function dirSize(path: string): number {
  let total = 0, seen = 0;
  const walk = (p: string) => {
    if (seen > MAX_SCAN_ENTRIES) return;
    try {
      const st = statSync(p);
      if (st.isFile()) { total += st.size; seen++; return; }
      if (st.isDirectory()) {
        seen++;
        for (const name of readdirSync(p)) walk(join(p, name));
      }
    } catch { /* skip unreadable */ }
  };
  walk(path);
  return total;
}

function gitInfoFor(path: string): GitInfo { return inspectGitPath(path); }

function projectOf(projectId: string) {
  const st = getState();
  return st.projects.find((p) => p.id === projectId) ?? null;
}

export interface MaintenancePreviewResult { ok: boolean; error?: string; preview?: MaintenancePreview; registeredTaskIds?: string[] }

export function previewMaintenance(taskId?: string): MaintenancePreviewResult {
  const root = resolveRoot().root;
  if (!root) return { ok: false, error: 'registry-not-configured' };
  const tasks = getTasksState().tasks.filter((t) => t.status === 'completed' && (!taskId || t.id === taskId));
  const out: MaintenanceCandidate[] = [];
  for (const task of tasks) {
    const project = projectOf(task.projectId);
    const projectProtected = project?.protected === true || (project?.status ?? '').toUpperCase() === 'PROTECTED';
    const projectArchived = project?.archived === true;
    const workspace = task.workspacePath;

    // Worktree
    const wtPath = task.ownership.worktreePath ?? task.worktreePath;
    if (wtPath) {
      if (projectProtected || projectArchived) {
        out.push({ id: `wt:${task.id}:${wtPath}`, kind: 'worktree', taskId: task.id, projectId: task.projectId, label: wtPath, path: wtPath, estimatedBytes: dirSize(wtPath), memoryBytes: 0, safety: 'preserve', reason: projectProtected ? 'protected-project' : 'archived-project' });
      } else if (IS_WIN && /^\/(home|mnt\/wsl)\//i.test(wtPath.replace(/\\/g, '/'))) {
        out.push({ id: `wt:${task.id}:${wtPath}`, kind: 'worktree', taskId: task.id, projectId: task.projectId, label: wtPath, path: wtPath, estimatedBytes: 0, memoryBytes: 0, safety: 'preserve', reason: 'wsl-internal-path' });
      } else {
        const g = gitInfoFor(wtPath);
        const verdict = isWorktreeSafeForCleanup(g);
        out.push({ id: `wt:${task.id}:${wtPath}`, kind: 'worktree', taskId: task.id, projectId: task.projectId, label: wtPath, path: wtPath, estimatedBytes: verdict.safe ? dirSize(wtPath) : 0, memoryBytes: 0, safety: verdict.safe ? 'safe' : 'preserve', reason: verdict.reason });
      }
    }

    // Owned processes (only recorded ones)
    for (const proc of task.ownership.processes) {
      const r = verifyOwnedRecord({ pid: proc.pid, startedAt: proc.startedAt, command: proc.command }, { commandHint: task.provider !== 'manual' ? task.provider : undefined });
      const alive = r.owned && r.evidence.alive;
      out.push({
        id: `proc:${task.id}:${proc.pid}`, kind: 'process', taskId: task.id, projectId: task.projectId,
        label: `pid ${proc.pid}${r.evidence.command ? ` · ${String(r.evidence.command).slice(0, 80)}` : ''}`, pid: proc.pid,
        estimatedBytes: 0, memoryBytes: alive ? (r.evidence.memoryBytes ?? 0) : 0,
        safety: alive ? 'safe' : 'preserve', reason: alive ? 'verified-owner-alive' : r.reason,
      });
    }

    // Temp assets (scoped)
    for (const temp of task.ownership.tempAssets) {
      if (!existsSync(temp)) continue;
      const inScope = isTempInScope(temp, workspace, tmpdir());
      out.push({ id: `temp:${task.id}:${temp}`, kind: 'temp', taskId: task.id, projectId: task.projectId, label: temp, path: temp, estimatedBytes: inScope ? dirSize(temp) : 0, memoryBytes: 0, safety: inScope ? 'safe' : 'preserve', reason: inScope ? 'owned-temp' : 'outside-scope' });
    }

    // tmux sessions are never auto-killed (other panes may share the session).
    if (task.tmuxSession) {
      const pane = verifyTmuxPane(task.tmuxSession, task.tmuxPane, task.workspacePath, IS_WIN);
      if (pane.state === 'verified') {
        out.push({ id: `tmux:${task.id}:${task.tmuxSession}`, kind: 'process', taskId: task.id, projectId: task.projectId, label: `tmux ${task.tmuxSession}${pane.paneId ? `/${pane.paneId}` : ''}`, estimatedBytes: 0, memoryBytes: 0, safety: 'preserve', reason: 'tmux-managed-externally' });
      }
    }
  }
  return { ok: true, preview: summarizePreview(out), registeredTaskIds: tasks.map((t) => t.id) };
}

export interface MaintenanceResult { id: string; kind: string; status: 'removed' | 'terminated' | 'preserved' | 'failed'; detail: string }

export interface MaintenanceExecuteResult {
  ok: boolean;
  error?: string;
  results?: MaintenanceResult[];
  summary?: { removed: number; terminated: number; preserved: number; failed: number; partial: boolean };
}

function killOwned(pid: number): boolean {
  try { process.kill(pid); } catch { return false; }
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline) {
    if (!verifyProcess(pid).alive) return true;
    // busy wait in small slices
    spawnSync(process.platform === 'win32' ? 'cmd.exe' : 'sh', process.platform === 'win32' ? ['/c', 'ping -n 1 127.0.0.1 >nul'] : ['-c', 'sleep 0.1'], { windowsHide: true });
  }
  return !verifyProcess(pid).alive;
}

export function executeMaintenance(ids: string[], taskId?: string): MaintenanceExecuteResult {
  const root = resolveRoot().root;
  if (!root) return { ok: false, error: 'registry-not-configured' };
  const fresh = previewMaintenance(taskId);
  if (!fresh.ok || !fresh.preview) return { ok: false, error: fresh.error ?? 'preview-failed' };
  const byId = new Map(fresh.preview.candidates.map((c) => [c.id, c]));
  const preserveById = new Map(fresh.preview.preserved.map((c) => [c.id, c]));
  const selected: { cand: MaintenanceCandidate; preserve?: MaintenanceCandidate }[] = [];
  for (const id of ids) {
    const safe = byId.get(id);
    if (safe) { selected.push({ cand: safe }); continue; }
    const pres = preserveById.get(id);
    if (pres) selected.push({ cand: pres, preserve: pres });
  }
  if (!selected.length) return { ok: true, results: [], summary: { removed: 0, terminated: 0, preserved: 0, failed: 0, partial: false } };
  const lock = acquireRegistryLock(root);
  if (!lock.ok) return { ok: false, error: lock.error };
  const results: MaintenanceResult[] = [];
  try {
    for (const { cand: c, preserve } of selected) {
      if (preserve) { results.push({ id: c.id, kind: c.kind, status: 'preserved', detail: c.reason }); continue; }
      if (c.kind === 'worktree') {
        const g = gitInfoFor(c.path as string);
        const verdict = isWorktreeSafeForCleanup(g);
        if (!verdict.safe) { results.push({ id: c.id, kind: c.kind, status: 'preserved', detail: verdict.reason }); continue; }
        const task = getTasksState().tasks.find((t) => t.id === c.taskId);
        const cwd = task?.workspacePath;
        if (!cwd || (IS_WIN && /^\/(home|mnt\/wsl)\//i.test(cwd.replace(/\\/g, '/')))) { results.push({ id: c.id, kind: c.kind, status: 'preserved', detail: 'unsupported-git-engine' }); continue; }
        const r = spawnSync('git', ['-C', cwd, 'worktree', 'remove', c.path as string], { encoding: 'utf8', windowsHide: true, timeout: 60_000 });
        if (r.status === 0 && !existsSync(c.path as string)) results.push({ id: c.id, kind: c.kind, status: 'removed', detail: 'git worktree remove' });
        else results.push({ id: c.id, kind: c.kind, status: 'failed', detail: (r.stderr || 'remove-failed').slice(0, 160) });
      } else if (c.kind === 'process' && c.pid) {
        const task = getTasksState().tasks.find((t) => t.id === c.taskId);
        const record = task?.ownership.processes.find((p) => p.pid === c.pid);
        const r = verifyOwnedRecord({ pid: c.pid, startedAt: record?.startedAt, command: record?.command }, { commandHint: task && task.provider !== 'manual' ? task.provider : undefined });
        if (!r.owned || !r.evidence.alive) { results.push({ id: c.id, kind: c.kind, status: 'preserved', detail: r.reason }); continue; }
        if (killOwned(c.pid)) results.push({ id: c.id, kind: c.kind, status: 'terminated', detail: 'verified owned process ended' });
        else results.push({ id: c.id, kind: c.kind, status: 'failed', detail: 'process still alive' });
      } else if (c.kind === 'temp' && c.path) {
        const task = getTasksState().tasks.find((t) => t.id === c.taskId);
        if (!task || !isTempInScope(c.path, task.workspacePath, tmpdir())) { results.push({ id: c.id, kind: c.kind, status: 'preserved', detail: 'outside-scope' }); continue; }
        try { rmSync(c.path, { recursive: true, force: false }); results.push({ id: c.id, kind: c.kind, status: 'removed', detail: 'owned temp removed' }); }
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
      return { ok: false, error: 'journal-failed', results, summary: { removed, terminated, preserved, failed, partial } };
    }
    return { ok: true, results, summary: { removed, terminated, preserved, failed, partial } };
  } finally { lock.release(); }
}
