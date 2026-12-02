import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { parsePorcelainV2, classifyGitStatus, isLinkedWorktree, inspectGitPath } from './git-status.js';

const sample = [
  '# branch.oid 1234567890abcdef1234567890abcdef12345678',
  '# branch.head main',
  '# branch.upstream origin/main',
  '# branch.ab +2 -1',
  '# stash 3',
  '1 .M N... 100644 100644 100644 abcdef abcdef src/a.ts',
  '? newfile.txt',
].join('\n');

describe('porcelain v2 parsing and classification', () => {
  it('parses branch, upstream, ahead/behind, stash, dirty, untracked', () => {
    const p = parsePorcelainV2(sample);
    assert.equal(p.branch, 'main');
    assert.equal(p.upstream, 'origin/main');
    assert.equal(p.ahead, 2);
    assert.equal(p.behind, 1);
    assert.equal(p.stash, 3);
    assert.equal(p.dirty, 1);
    assert.equal(p.untracked, 1);
    assert.equal(p.detached, false);
    assert.equal(p.head?.startsWith('1234'), true);
  });

  it('detects detached HEAD', () => {
    const p = parsePorcelainV2('# branch.head (detached)\n# branch.oid abc');
    assert.equal(p.detached, true);
    assert.equal(p.branch, null);
    assert.equal(classifyGitStatus(p), 'detached');
  });

  it('classifies clean/dirty/ahead/behind/no-upstream', () => {
    assert.equal(classifyGitStatus({ head: 'h', branch: 'main', upstream: 'origin/main', ahead: 0, behind: 0, dirty: 0, untracked: 0, ignored: 0, stash: 0, detached: false }), 'clean');
    assert.equal(classifyGitStatus({ head: 'h', branch: 'main', upstream: 'origin/main', ahead: 0, behind: 0, dirty: 1, untracked: 0, ignored: 0, stash: 0, detached: false }), 'dirty');
    assert.equal(classifyGitStatus({ head: 'h', branch: 'main', upstream: 'origin/main', ahead: 2, behind: 0, dirty: 0, untracked: 0, ignored: 0, stash: 0, detached: false }), 'ahead');
    assert.equal(classifyGitStatus({ head: 'h', branch: 'main', upstream: 'origin/main', ahead: 0, behind: 2, dirty: 0, untracked: 0, ignored: 0, stash: 0, detached: false }), 'behind');
    assert.equal(classifyGitStatus({ head: 'h', branch: 'main', upstream: null, ahead: 0, behind: 0, dirty: 0, untracked: 0, ignored: 0, stash: 0, detached: false }), 'no-upstream');
  });

  it('distinguishes base clone from linked worktree', () => {
    assert.equal(isLinkedWorktree('F:/repo/.git', 'F:/repo/.git'), false);
    assert.equal(isLinkedWorktree('F:/repo/.git/worktrees/t1', 'F:/repo/.git'), true);
    assert.equal(isLinkedWorktree(null, 'F:/repo/.git'), false);
  });
});

function git(cwd: string, args: string[]): string {
  return execFileSync('git', ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.test', ...args], { cwd, encoding: 'utf8' });
}

describe('real git inspection (isolated temp repos)', () => {
  it('reads base clone, linked worktree, dirty state, non-repo, and missing path', () => {
    const base = mkdtempSync(join(tmpdir(), 'uah-git-'));
    const repo = join(base, 'repo');
    const wt = join(base, 'wt');
    const plain = join(base, 'plain');
    mkdirSync(repo); mkdirSync(plain);
    try {
      git(repo, ['init', '-q']);
      writeFileSync(join(repo, 'a.txt'), 'one\n');
      git(repo, ['add', '.']);
      git(repo, ['commit', '-q', '-m', 'init']);
      git(repo, ['worktree', 'add', '-q', '-b', 'wtbranch', wt]);

      const baseInfo = inspectGitPath(repo);
      assert.equal(baseInfo.isRepo, true, baseInfo.error);
      assert.equal(baseInfo.isLinkedWorktree, false);
      assert.equal(baseInfo.statusClass, 'no-upstream'); // local temp repo has no remote
      assert.ok(baseInfo.commonDir && baseInfo.gitDir);
      assert.equal(baseInfo.gitDir!.replace(/\\/g, '/').toLowerCase(), baseInfo.commonDir!.replace(/\\/g, '/').toLowerCase());

      const wtInfo = inspectGitPath(wt);
      assert.equal(wtInfo.isRepo, true, wtInfo.error);
      assert.equal(wtInfo.isLinkedWorktree, true);
      assert.equal(wtInfo.branch, 'wtbranch');
      assert.equal(wtInfo.commonDir!.replace(/\\/g, '/').toLowerCase(), baseInfo.commonDir!.replace(/\\/g, '/').toLowerCase());

      writeFileSync(join(repo, 'a.txt'), 'one\ntwo\n');
      assert.equal(inspectGitPath(repo).statusClass, 'dirty');

      assert.equal(inspectGitPath(plain).statusClass, 'not-a-repo');
      assert.equal(inspectGitPath(join(base, 'missing')).statusClass, 'path-missing');
      assert.equal(existsSync(repo), true);
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });
});
