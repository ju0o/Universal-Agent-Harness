import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { isWorktreeSafeForCleanup, classifyTempAsset, taskTempRoot, summarizePreview, type MaintenanceCandidate } from './maintenance.js';
import type { GitInfo } from './git-status.js';

function git(overrides: Partial<GitInfo>): GitInfo {
  return {
    path: 'F:/x', engine: 'git', checkedAt: '', isRepo: true, toplevel: 'F:/x', gitDir: 'F:/common/.git/worktrees/wt',
    commonDir: 'F:/common/.git', isLinkedWorktree: true, head: 'h', branch: 'b', upstream: 'origin/b', ahead: 0, behind: 0,
    dirty: 0, untracked: 0, ignored: 0, stash: 0, statusClass: 'clean', ...overrides,
  };
}

describe('worktree cleanup safety (merged required)', () => {
  it('only cleans when merged AND clean AND pushed', () => {
    assert.equal(isWorktreeSafeForCleanup(git({}), { merged: true }).safe, true);
    assert.equal(isWorktreeSafeForCleanup(git({})).reason, 'merge-status-unknown');
    assert.equal(isWorktreeSafeForCleanup(git({}), { merged: false }).reason, 'unmerged-branch');
    assert.equal(isWorktreeSafeForCleanup(git({ dirty: 1 }), { merged: true }).reason, 'uncommitted-changes');
    assert.equal(isWorktreeSafeForCleanup(git({ untracked: 1 }), { merged: true }).reason, 'untracked-files');
    assert.equal(isWorktreeSafeForCleanup(git({ ignored: 1 }), { merged: true }).reason, 'ignored-files');
    assert.equal(isWorktreeSafeForCleanup(git({ upstream: null }), { merged: true }).reason, 'no-upstream');
    assert.equal(isWorktreeSafeForCleanup(git({ ahead: 2 }), { merged: true }).reason, 'unpushed-commits');
    assert.equal(isWorktreeSafeForCleanup(git({ isLinkedWorktree: false }), { merged: true }).reason, 'not-linked-worktree');
  });
});

describe('temp ownership requires task temp root (not just scope)', () => {
  it('rejects project roots, OS temp root, git metadata, other projects, and non-task paths', () => {
    const base = mkdtempSync(join(tmpdir(), 'uah-temp-'));
    const taskRoot = taskTempRoot('taskA');
    mkdirSync(taskRoot, { recursive: true });
    const owned = join(taskRoot, 'build.txt');
    writeFileSync(owned, 'x');
    try {
      assert.equal(classifyTempAsset({ path: owned, taskId: 'taskA', workspace: base, projectRoots: [base] }).eligible, true);
      assert.equal(classifyTempAsset({ path: taskRoot, taskId: 'taskA', workspace: base, projectRoots: [base] }).reason, 'task-temp-root');
      assert.equal(classifyTempAsset({ path: tmpdir(), taskId: 'taskA', workspace: base, projectRoots: [base] }).reason, 'os-temp-root');
      assert.equal(classifyTempAsset({ path: join(base, 'x'), taskId: 'taskA', workspace: base, projectRoots: [base] }).reason, 'not-task-temp');
      assert.equal(classifyTempAsset({ path: join(taskRoot, '.git', 'config'), taskId: 'taskA', workspace: base, projectRoots: [base] }).reason, 'git-metadata');
      const other = mkdtempSync(join(tmpdir(), 'uah-other-'));
      try {
        // A path under another project root is rejected as other-project.
        const cross = join(other, 'f');
        mkdirSync(other, { recursive: true }); writeFileSync(cross, 'x');
        assert.equal(classifyTempAsset({ path: cross, taskId: 'taskA', workspace: base, projectRoots: [base, other] }).reason, 'other-project');
      } finally { rmSync(other, { recursive: true, force: true }); }
    } finally {
      rmSync(base, { recursive: true, force: true });
      rmSync(join(taskRoot, '..'), { recursive: true, force: true });
    }
  });
});

describe('preview summary', () => {
  it('sums safe bytes/memory and separates preserved', () => {
    const c = (over: Partial<MaintenanceCandidate>): MaintenanceCandidate => ({ id: 'i', kind: 'worktree', taskId: 't', projectId: 'p', label: 'l', estimatedBytes: 0, memoryBytes: 0, safety: 'safe', reason: 'r', ...over });
    const p = summarizePreview([
      c({ id: 'a', estimatedBytes: 100 }),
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
