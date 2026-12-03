// Real-time Git inspection for a Workspace project path. Pure parsers/classifiers
// are separated from the runner so they are unit-testable. Never modifies a repo.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { isPosixInternalPath, toNativePath } from './workspace-registry.js';

const IS_WIN = process.platform === 'win32';
const TIMEOUT_MS = 15_000;

export type GitStatusClass = 'clean' | 'dirty' | 'ahead' | 'behind' | 'no-upstream' | 'detached'
  | 'not-a-repo' | 'path-missing' | 'git-failed' | 'wsl-unavailable';

export interface PorcelainState {
  head: string | null;
  branch: string | null;
  upstream: string | null;
  ahead: number;
  behind: number;
  dirty: number;
  untracked: number;
  ignored: number;
  stash: number;
  detached: boolean;
}

/** Parse `git status --porcelain=v2 --branch --show-stash --untracked-files=normal`. */
export function parsePorcelainV2(stdout: string): PorcelainState {
  const st: PorcelainState = { head: null, branch: null, upstream: null, ahead: 0, behind: 0, dirty: 0, untracked: 0, ignored: 0, stash: 0, detached: false };
  for (const line of stdout.split('\n')) {
    if (!line) continue;
    if (line.startsWith('# branch.oid ')) st.head = line.slice('# branch.oid '.length).trim();
    else if (line.startsWith('# branch.head ')) {
      const v = line.slice('# branch.head '.length).trim();
      st.detached = v === '(detached)';
      st.branch = st.detached ? null : v;
    } else if (line.startsWith('# branch.upstream ')) st.upstream = line.slice('# branch.upstream '.length).trim();
    else if (line.startsWith('# branch.ab ')) {
      const m = /\+(\d+)\s+-(\d+)/.exec(line);
      if (m) { st.ahead = Number(m[1]); st.behind = Number(m[2]); }
    } else if (line.startsWith('# stash ')) st.stash = Number(line.slice('# stash '.length).trim()) || 0;
    else if (line.startsWith('? ')) st.untracked++;
    else if (line.startsWith('! ')) st.ignored++;
    else if (line.startsWith('1 ') || line.startsWith('2 ') || line.startsWith('u ')) st.dirty++;
  }
  return st;
}

export function classifyGitStatus(p: PorcelainState): Exclude<GitStatusClass, 'not-a-repo' | 'path-missing' | 'git-failed' | 'wsl-unavailable'> {
  if (p.detached) return 'detached';
  if (p.dirty > 0 || p.untracked > 0) return 'dirty';
  if (!p.upstream) return 'no-upstream';
  if (p.ahead > 0) return 'ahead';
  if (p.behind > 0) return 'behind';
  return 'clean';
}

/** A linked worktree has gitDir under <common>/.git/worktrees/*; a base clone has gitDir === commonDir. */
export function isLinkedWorktree(gitDir: string | null, commonDir: string | null): boolean {
  if (!gitDir || !commonDir) return false;
  const norm = (s: string) => s.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  const g = norm(gitDir), c = norm(commonDir);
  return g !== c && g.includes('/.git/worktrees/');
}

export interface GitInfo {
  path: string;
  engine: 'git' | 'wsl-git';
  checkedAt: string;
  isRepo: boolean;
  error?: 'path-missing' | 'git-failed' | 'wsl-unavailable';
  toplevel: string | null;
  gitDir: string | null;
  commonDir: string | null;
  isLinkedWorktree: boolean;
  head: string | null;
  branch: string | null;
  upstream: string | null;
  ahead: number;
  behind: number;
  dirty: number;
  untracked: number;
  ignored: number;
  stash: number;
  statusClass: GitStatusClass;
}

interface RunResult { ok: boolean; stdout: string; stderr: string }

function makeRunner(engine: 'git' | 'wsl-git') {
  return (cwd: string, args: string[]): RunResult => {
    const cmd = engine === 'wsl-git' ? 'wsl.exe' : 'git';
    const full = engine === 'wsl-git' ? ['-e', 'git', '-C', cwd, ...args] : ['-C', cwd, ...args];
    try {
      const r = spawnSync(cmd, full, { encoding: 'utf8', timeout: TIMEOUT_MS, windowsHide: true });
      if (r.error) return { ok: false, stdout: '', stderr: String(r.error) };
      return { ok: r.status === 0, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
    } catch (e) { return { ok: false, stdout: '', stderr: String(e) }; }
  };
}

/** Inspect one path. Returns a classified result; never throws. Modifies nothing. */
export function inspectGitPath(path: string): GitInfo {
  const checkedAt = new Date().toISOString();
  const base: GitInfo = {
    path, engine: 'git', checkedAt, isRepo: false, toplevel: null, gitDir: null, commonDir: null,
    isLinkedWorktree: false, head: null, branch: null, upstream: null, ahead: 0, behind: 0,
    dirty: 0, untracked: 0, ignored: 0, stash: 0, statusClass: 'not-a-repo',
  };
  const posixInternal = IS_WIN && isPosixInternalPath(path);
  if (!path || (!posixInternal && !existsSync(IS_WIN ? toNativePath(path, true) : path))) return { ...base, error: 'path-missing', statusClass: 'path-missing' };

  // Windows GUI cannot run native git against WSL-internal POSIX paths; use `wsl git`.
  // `/mnt/<letter>/...` is converted to a native Windows path and uses git.exe.
  const engine: 'git' | 'wsl-git' = posixInternal ? 'wsl-git' : 'git';
  const gitCwd = posixInternal ? path : IS_WIN ? toNativePath(path, true) : path;
  const run = makeRunner(engine);
  const inside = run(gitCwd, ['rev-parse', '--is-inside-work-tree']);
  if (!inside.ok) {
    if (engine === 'wsl-git' && /not found|no such|wsl/i.test(inside.stderr) && !/not a git repository/i.test(inside.stderr)) {
      return { ...base, engine, error: 'wsl-unavailable', statusClass: 'wsl-unavailable' };
    }
    return { ...base, engine, error: 'git-failed', statusClass: 'not-a-repo' };
  }
  const toplevel = run(gitCwd, ['rev-parse', '--show-toplevel']).stdout.trim() || null;
  const gitDir = run(gitCwd, ['rev-parse', '--absolute-git-dir']).stdout.trim() || null;
  const commonRaw = run(gitCwd, ['rev-parse', '--git-common-dir']).stdout.trim() || null;
  const commonDir = commonRaw ? (commonRaw.replace(/\\/g, '/').startsWith('/') || /^[A-Za-z]:/.test(commonRaw) ? commonRaw : `${toplevel ?? path}/${commonRaw}`) : null;

  const statusRun = run(gitCwd, ['status', '--porcelain=v2', '--branch', '--show-stash', '--untracked-files=normal', '--ignored=matching']);
  if (!statusRun.ok) return { ...base, engine, isRepo: true, toplevel, gitDir, commonDir, isLinkedWorktree: isLinkedWorktree(gitDir, commonDir), error: 'git-failed', statusClass: 'not-a-repo' };
  const p = parsePorcelainV2(statusRun.stdout);
  return {
    ...base, engine, isRepo: true, toplevel, gitDir, commonDir, isLinkedWorktree: isLinkedWorktree(gitDir, commonDir),
    head: p.head, branch: p.branch, upstream: p.upstream, ahead: p.ahead, behind: p.behind,
    dirty: p.dirty, untracked: p.untracked, ignored: p.ignored, stash: p.stash, statusClass: classifyGitStatus(p),
  };
}
