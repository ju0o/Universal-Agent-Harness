// Maintenance candidate classification (pure). Reuses the existing Registry
// journal and PROJECT-DELIVERY end rules; never deletes project-wide, WSL-wide,
// protected, active, or unverified resources.
import type { GitInfo } from './git-status.js';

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
 * upstream, and is ahead=0. Base clones are never candidates.
 */
export function isWorktreeSafeForCleanup(g: GitInfo): { safe: boolean; reason: string } {
  if (!g.isRepo) return { safe: false, reason: g.error === 'path-missing' ? 'path-missing' : 'not-a-repo' };
  if (!g.isLinkedWorktree) return { safe: false, reason: 'not-linked-worktree' };
  if (g.dirty > 0) return { safe: false, reason: 'uncommitted-changes' };
  if (g.untracked > 0) return { safe: false, reason: 'untracked-files' };
  if (!g.upstream) return { safe: false, reason: 'no-upstream' };
  if (g.ahead > 0) return { safe: false, reason: 'unpushed-commits' };
  if (g.behind > 0) return { safe: false, reason: 'behind-upstream' };
  return { safe: true, reason: 'clean+pushed' };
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
