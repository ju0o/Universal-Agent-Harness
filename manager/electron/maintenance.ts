// Maintenance candidate classification (pure). Reuses the existing Registry
// journal and PROJECT-DELIVERY end rules; never deletes project-wide, WSL-wide,
// protected, active, or unverified resources.
import type { GitInfo } from './git-status.js';
import { lstatSync, realpathSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

export type CandidateKind = 'worktree' | 'process' | 'temp';
export type CandidateSafety = 'safe' | 'preserve';

export interface MaintenanceCandidate {
  id: string;
  kind: CandidateKind;
  taskId: string;
  projectId: string;
  label: string;
  path?: string;
  pid?: number;
  estimatedBytes: number;
  memoryBytes: number;
  safety: CandidateSafety;
  reason: string;
}

export interface MaintenancePreview {
  candidates: MaintenanceCandidate[];
  preserved: MaintenanceCandidate[];
  safeBytes: number;
  safeMemory: number;
  totalBytes: number;
  totalMemory: number;
}

/**
 * A linked worktree may be cleaned only when it is clean, pushed, has an
 * upstream, ahead=0, no ignored files, AND its branch is confirmed merged into
 * the base branch. clean+pushed is NOT treated as merged; unknown merge status
 * keeps the worktree view-only (preserve).
 */
export function isWorktreeSafeForCleanup(g: GitInfo, opts: { merged: boolean | null } = { merged: null }): { safe: boolean; reason: string } {
  if (!g.isRepo) return { safe: false, reason: g.error === 'path-missing' ? 'path-missing' : 'not-a-repo' };
  if (!g.isLinkedWorktree) return { safe: false, reason: 'not-linked-worktree' };
  if (g.dirty > 0) return { safe: false, reason: 'uncommitted-changes' };
  if (g.untracked > 0) return { safe: false, reason: 'untracked-files' };
  if ((g.ignored ?? 0) > 0) return { safe: false, reason: 'ignored-files' };
  if (!g.upstream) return { safe: false, reason: 'no-upstream' };
  if (g.ahead > 0) return { safe: false, reason: 'unpushed-commits' };
  if (g.behind > 0) return { safe: false, reason: 'behind-upstream' };
  if (opts.merged === null) return { safe: false, reason: 'merge-status-unknown' };
  if (opts.merged === false) return { safe: false, reason: 'unmerged-branch' };
  return { safe: true, reason: 'merged+clean+pushed' };
}

/** A task's own temp directory. Only assets under this root can be task-owned. */
export function taskTempRoot(taskId: string): string {
  const safe = taskId.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 60) || 'task';
  const digest = createHash('sha256').update(taskId).digest('hex').slice(0, 12);
  return join(tmpdir(), 'harness-manager-tasks', `${safe}-${digest}`);
}

/**
 * Path scope alone is NOT ownership. A temp asset is eligible only when it is
 * strictly inside the task's own temp root (after resolving symlinks/junctions)
 * and is not a project root, the OS temp root, or Git metadata. Everything else
 * is preserved with a reason.
 */
export function classifyTempAsset(input: { path: string; taskId: string; workspace: string; projectRoots: string[]; tmpRoot?: string }): { eligible: boolean; reason: string } {
  const norm = (s: string) => s.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  const tmpRoot = norm(input.tmpRoot ?? tmpdir());
  const root = norm(taskTempRoot(input.taskId));
  const p = norm(input.path);
  if (!p) return { eligible: false, reason: 'empty-path' };
  if (p === root) return { eligible: false, reason: 'task-temp-root' };
  if (p === tmpRoot) return { eligible: false, reason: 'os-temp-root' };
  if (/\/\.git(\/|$)/i.test(p)) return { eligible: false, reason: 'git-metadata' };
  const projectRoots = input.projectRoots.map(norm).filter(Boolean);
  if (projectRoots.some((r) => p === r)) return { eligible: false, reason: 'project-root' };
  for (const r of projectRoots) {
    if (r !== norm(input.workspace) && p.startsWith(r + '/')) return { eligible: false, reason: 'other-project' };
  }
  if (!p.startsWith(root + '/')) return { eligible: false, reason: 'not-task-temp' };
  let realRoot: string, realPath: string;
  try {
    realRoot = norm(realpathSync(taskTempRoot(input.taskId)));
    realPath = norm(realpathSync(input.path));
  } catch { return { eligible: false, reason: 'unresolvable' }; }
  if (realPath === realRoot) return { eligible: false, reason: 'task-temp-root' };
  if (!realPath.startsWith(realRoot + '/')) return { eligible: false, reason: 'symlink-escape' };
  try { if (lstatSync(input.path).isSymbolicLink()) return { eligible: false, reason: 'symlink' }; } catch { return { eligible: false, reason: 'unresolvable' }; }
  return { eligible: true, reason: 'task-owned-temp' };
}

export function summarizePreview(candidates: MaintenanceCandidate[]): MaintenancePreview {
  const safe = candidates.filter((c) => c.safety === 'safe');
  const preserved = candidates.filter((c) => c.safety === 'preserve');
  const sum = (arr: MaintenanceCandidate[], k: 'estimatedBytes' | 'memoryBytes') => arr.reduce((n, c) => n + (c[k] || 0), 0);
  return {
    candidates: safe, preserved,
    safeBytes: sum(safe, 'estimatedBytes'), safeMemory: sum(safe, 'memoryBytes'),
    totalBytes: sum(candidates, 'estimatedBytes'), totalMemory: sum(candidates, 'memoryBytes'),
  };
}

/** Temp assets are only deletable when inside the OS temp dir or the task workspace. */
export function isTempInScope(path: string, workspacePath: string, tmpDir: string): boolean {
  const norm = (s: string) => s.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  const p = norm(path);
  if (!p) return false;
  return p.startsWith(norm(tmpDir) + '/') || p === norm(tmpDir) || p.startsWith(norm(workspacePath) + '/');
}
