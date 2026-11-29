import { existsSync, lstatSync, realpathSync, rmSync, readFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { within } from './context.js';
import { invariant } from './types.js';
export function ownedTemp(store, task, root) {
    const t = store.task(task);
    invariant(t.lease && t.state === 'running', 'task is not running');
    const path = mkdtempSync(join(realpathSync(root), 'uah-')), identity = randomUUID();
    writeFileSync(join(path, '.uah-owner'), identity, { flag: 'wx' });
    const resource = { id: randomUUID(), task, lease: t.lease, kind: 'temp', path, identity, status: 'owned' };
    store.own(resource);
    return resource;
}
function requireOwnership(store, r) {
    const recorded = store.resources(r.task).find(x => x.id === r.id);
    invariant(recorded && recorded.status === 'owned' && ['task', 'lease', 'kind', 'path', 'identity'].every(key => recorded[key] === r[key]), 'resource ownership mismatch');
    invariant(store.task(r.task).lease === r.lease, 'resource lease no longer current');
}
function requireInactiveWorktree(store, r) {
    const task = store.task(r.task);
    invariant(task.lease === r.lease && ['cleanup', 'recovering'].includes(task.state), 'worktree task is not inactive for this lease');
    invariant(!store.resources(r.task).some(x => x.kind === 'process' && x.status === 'owned'), 'owned task processes remain');
}
export function cleanupFile(store, r, ownedRoot) {
    requireOwnership(store, r);
    invariant(r.kind === 'temp' && r.status === 'owned', 'not an owned temporary resource');
    if (!existsSync(r.path)) {
        store.releaseResource(r.id, r.identity, 'released');
        return;
    }
    const path = within(ownedRoot, r.path);
    invariant(!lstatSync(r.path).isSymbolicLink() && realpathSync(r.path) === path, 'symlink cleanup refused');
    invariant(readFileSync(join(path, '.uah-owner'), 'utf8') === r.identity, 'identity mismatch');
    rmSync(path, { recursive: true });
    store.releaseResource(r.id, r.identity, 'released');
}
/** An explicit origin default branch and a locally observed ancestry are required; unknown is not integrated. */
export function worktreeIntegration(repository, worktree, head, integrationRef) {
    const unknown = { state: 'unknown', reason: 'Explicit origin default branch and verifiable ancestry required' };
    if (integrationRef !== 'refs/remotes/origin/main' && integrationRef !== 'refs/remotes/origin/master')
        return unknown;
    const git = (cwd, args) => spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8', windowsHide: true, timeout: 5000, maxBuffer: 1048576 });
    try {
        const common = (cwd) => { const r = git(cwd, ['rev-parse', '--path-format=absolute', '--git-common-dir']); if (r.status !== 0)
            throw Error('git common directory unavailable'); return realpathSync(r.stdout.trim()); };
        if (common(repository) !== common(worktree))
            return unknown;
        const defaultRef = git(repository, ['symbolic-ref', '--quiet', 'refs/remotes/origin/HEAD']);
        if (defaultRef.status !== 0 || defaultRef.stdout.trim() !== integrationRef)
            return unknown;
        const branch = git(worktree, ['symbolic-ref', '--quiet', '--short', 'HEAD']);
        if (branch.status !== 0 && branch.status !== 1)
            return unknown;
        if (branch.status === 0 && branch.stdout.trim() === integrationRef.slice('refs/remotes/origin/'.length))
            return unknown;
        const target = git(repository, ['rev-parse', '--verify', integrationRef + '^{commit}']);
        if (target.status !== 0 || !/^[0-9a-f]{40,64}$/.test(target.stdout.trim()))
            return unknown;
        const commit = target.stdout.trim(), ancestor = git(repository, ['merge-base', '--is-ancestor', head, commit]);
        if (ancestor.status === 0)
            return { state: 'integrated', reason: 'Owned commit is an ancestor of the explicit origin default branch', commit };
        if (ancestor.status === 1)
            return { state: 'unmerged', reason: 'Owned commit is not an ancestor of the explicit origin default branch', commit };
        return unknown;
    }
    catch {
        return unknown;
    }
}
export function cleanupWorktree(store, r, repository, reviewed, integrationRef) {
    requireOwnership(store, r);
    invariant(r.kind === 'worktree' && r.status === 'owned', 'not an owned worktree');
    invariant(reviewed, 'review evidence required');
    requireInactiveWorktree(store, r);
    const run = (args) => execFileSync('git', args, { cwd: repository, encoding: 'utf8', windowsHide: true }).trim();
    invariant(realpathSync(r.path) === resolve(r.path), 'canonical worktree path required');
    const head = execFileSync('git', ['-C', r.path, 'rev-parse', 'HEAD'], { encoding: 'utf8', windowsHide: true }).trim();
    invariant(head === r.identity, 'worktree commit changed');
    const status = execFileSync('git', ['-C', r.path, 'status', '--porcelain=v1', '--untracked-files=all', '--ignored'], { encoding: 'utf8', windowsHide: true }).trim();
    const unpublished = execFileSync('git', ['-C', r.path, 'rev-list', 'HEAD', '--not', '--remotes'], { encoding: 'utf8', windowsHide: true }).trim();
    const integration = worktreeIntegration(repository, r.path, head, integrationRef);
    if (status || unpublished || integration.state !== 'integrated') {
        store.releaseResource(r.id, r.identity, 'preserved');
        store.event(r.task, 'worktree_preserved', { path: r.path, reason: status ? 'dirty/ignored files' : unpublished ? 'unpublished commits' : integration.reason });
        return 'preserved';
    }
    const inventory = run(['worktree', 'list', '--porcelain']);
    invariant(inventory.split('\n').some(x => x === `worktree ${r.path.replaceAll('\\', '/')}`), 'worktree not registered');
    const confirmed = worktreeIntegration(repository, r.path, head, integrationRef);
    invariant(confirmed.state === 'integrated' && confirmed.commit === integration.commit, 'integration evidence changed; worktree preserved');
    requireOwnership(store, r);
    requireInactiveWorktree(store, r);
    invariant(execFileSync('git', ['-C', r.path, 'rev-parse', 'HEAD'], { encoding: 'utf8', windowsHide: true }).trim() === head, 'worktree commit changed; worktree preserved');
    invariant(!execFileSync('git', ['-C', r.path, 'status', '--porcelain=v1', '--untracked-files=all', '--ignored'], { encoding: 'utf8', windowsHide: true }).trim(), 'worktree changed; worktree preserved');
    run(['worktree', 'remove', r.path]);
    invariant(!existsSync(r.path), 'worktree still exists');
    store.releaseResource(r.id, r.identity, 'released');
    return 'released';
}
