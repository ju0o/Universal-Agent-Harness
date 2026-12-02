import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { isWorktreeSafeForCleanup, isTempInScope, summarizePreview, type MaintenanceCandidate } from './maintenance.js';
import type { GitInfo } from './git-status.js';

function git(overrides: Partial<GitInfo>): GitInfo {
  return {
    path: 'F:/x', engine: 'git', checkedAt: '', isRepo: true, toplevel: 'F:/x', gitDir: 'F:/common/.git/worktrees/wt',
    commonDir: 'F:/common/.git', isLinkedWorktree: true, head: 'h', branch: 'b', upstream: 'origin/b', ahead: 0, behind: 0,
    dirty: 0, untracked: 0, stash: 0, statusClass: 'clean', ...overrides,
  };
}

describe('maintenance worktree safety', () => {
  it('only cleans linked worktrees that are clean and fully pushed', () => {
    assert.equal(isWorktreeSafeForCleanup(git({})).safe, true);
    assert.equal(isWorktreeSafeForCleanup(git({ dirty: 1 })).safe, false);
    assert.equal(isWorktreeSafeForCleanup(git({ untracked: 1 })).safe, false);
    assert.equal(isWorktreeSafeForCleanup(git({ upstream: null })).reason, 'no-upstream');
    assert.equal(isWorktreeSafeForCleanup(git({ ahead: 2 })).reason, 'unpushed-commits');
    assert.equal(isWorktreeSafeForCleanup(git({ behind: 1 })).reason, 'behind-upstream');
    assert.equal(isWorktreeSafeForCleanup(git({ isLinkedWorktree: false })).reason, 'not-linked-worktree');
    assert.equal(isWorktreeSafeForCleanup(git({ isRepo: false, error: 'path-missing' })).reason, 'path-missing');
  });
});

describe('temp asset scope', () => {
  it('allows OS temp and workspace paths only', () => {
    assert.equal(isTempInScope('C:\\Users\\x\\AppData\\Local\\Temp\\a\\b', 'F:\\proj', 'C:\\Users\\x\\AppData\\Local\\Temp'), true);
    assert.equal(isTempInScope('F:\\proj\\tmp\\build', 'F:\\proj', 'C:\\Users\\x\\AppData\\Local\\Temp'), true);
    assert.equal(isTempInScope('F:\\other\\keep', 'F:\\proj', 'C:\\Users\\x\\AppData\\Local\\Temp'), false);
  });
});

describe('preview summary', () => {
  it('sums safe bytes/memory and separates preserved', () => {
    const c = (over: Partial<MaintenanceCandidate>): MaintenanceCandidate => ({ id: 'i', kind: 'worktree', taskId: 't', projectId: 'p', label: 'l', estimatedBytes: 0, memoryBytes: 0, safety: 'safe', reason: 'r', ...over });
    const p = summarizePreview([
      c({ id: 'a', estimatedBytes: 100, memoryBytes: 0 }),
      c({ id: 'b', kind: 'process', memoryBytes: 2048 }),
      c({ id: 'c', safety: 'preserve', estimatedBytes: 999 }),
    ]);
    assert.equal(p.candidates.length, 2);
    assert.equal(p.preserved.length, 1);
    assert.equal(p.safeBytes, 100);
    assert.equal(p.safeMemory, 2048);
    assert.equal(p.totalBytes, 1099);
  });
});
