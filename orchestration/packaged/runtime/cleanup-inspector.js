import { existsSync, lstatSync, readFileSync, realpathSync } from 'node:fs';
import { join, dirname, resolve, relative } from 'node:path';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import { inspectDatabase } from './inspector.js';
import { Store } from './store.js';
import { cleanupFile, cleanupWorktree, worktreeIntegration } from './cleanup.js';
import { invariant } from './types.js';
export function privateJson(file) { const stat = lstatSync(file); invariant(stat.isFile() && !stat.isSymbolicLink() && stat.size <= 1048576, 'bounded regular proof required'); return JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); }
function marker(r) { invariant(!lstatSync(r.path).isSymbolicLink() && realpathSync(r.path) === resolve(r.path), 'resource path changed'); invariant(readFileSync(join(r.path, '.uah-owner'), 'utf8') === r.identity, 'ownership marker mismatch'); }
export function inspectResource(s, r, options = {}) {
    const t = s.tasks.find(t => t.id === r.task), item = { id: r.id, task: r.task, lease: r.lease, kind: r.kind, path: r.path, status: r.status, observed: 'unknown', reason: 'Ownership and exit evidence required', eligible: false, action: 'preserve' };
    if (r.id.startsWith('remote-'))
        return { ...item, observed: r.status === 'released' ? 'remote-receipt-released' : 'connection-not-probed', reason: 'Remote receipts belong to that host; use remote-reconcile with the original config' };
    if (r.status !== 'owned')
        return { ...item, observed: r.status, reason: 'Already released or deliberately preserved' };
    try {
        if (r.kind === 'worktree') {
            invariant(existsSync(r.path) && realpathSync(r.path) === resolve(r.path), 'worktree path changed');
            const git = (args) => { const x = spawnSync('git', ['-C', r.path, ...args], { encoding: 'utf8', timeout: 5000, windowsHide: true, maxBuffer: 1048576 }); invariant(x.status === 0, 'git inspection failed'); return x.stdout.trim(); };
            invariant(git(['rev-parse', 'HEAD']) === r.identity, 'worktree commit changed');
            const dirty = !!git(['status', '--porcelain=v1', '--untracked-files=all', '--ignored']), unpublished = !!git(['rev-list', 'HEAD', '--not', '--remotes']);
            const integration = worktreeIntegration(options.repository ?? r.path, r.path, r.identity, options.integrationRef);
            return { ...item, observed: dirty ? 'dirty-preserve' : unpublished ? 'unpublished-preserve' : integration.state === 'integrated' ? 'review-required' : integration.state === 'unmerged' ? 'unmerged-preserve' : 'integration-unknown-preserve', dirty, unpublished, integration: integration.state, reason: dirty || unpublished ? 'Keep worktree in place; original files/commits remain recoverable' : integration.state === 'integrated' ? 'Integration observed; removal still requires review and recheck' : integration.reason, action: 'review-worktree' };
        }
        marker(r);
        if (r.kind === 'temp')
            return { ...item, observed: 'owned-temp', eligible: !!t && t.lease === r.lease && ['cleanup', 'recovering'].includes(t.state) && !s.resources.some(x => x.task === r.task && x.kind === 'process' && x.status === 'owned'), action: 'remove-owned-temp', reason: 'Only current-lease temp after all owned processes are released; marker rechecked on apply' };
        const proof = join(r.path, 'result.json');
        if (existsSync(proof)) {
            const p = privateJson(proof), verified = p.token === r.identity && p.allExited === true && p.remaining === 0;
            return { ...item, observed: verified ? 'verified-exited' : 'exit-unconfirmed', eligible: verified, action: verified ? 'reconcile-proof' : 'preserve', reason: verified ? 'Supervisor proved exit; return only the Controller resource record' : 'No complete process exit proof' };
        }
        const started = readFileSync(join(r.path, 'started.txt'), 'utf8').trim().split(/\r?\n/);
        invariant(started[0] === r.identity, 'start identity mismatch');
        const pid = Number(started[1]), startedAt = Number(started[2]);
        invariant(Number.isSafeInteger(pid) && pid > 0, 'invalid process id');
        if (process.platform === 'linux') {
            const stat = readFileSync('/proc/' + pid + '/stat', 'utf8'), fields = stat.slice(stat.lastIndexOf(')') + 2).split(' '), parentPid = Number(fields[1]), zombie = fields[0] === 'Z';
            // Runtime owns cancellation. A historical PID does not authorize kill, even if it exists now.
            return { ...item, pid, parentPid, startedAt: Number.isFinite(startedAt) ? startedAt : undefined, zombie, observed: zombie ? 'zombie-parent-reap-required' : parentPid === 1 ? 'orphan-suspected' : 'pid-present-identity-unconfirmed', reason: zombie ? 'Parent must reap this child; never SIGKILL a zombie' : 'PID/parent observations are diagnostic, not identity proof; cancel through Controller' };
        }
        return { ...item, pid, startedAt: Number.isFinite(startedAt) ? startedAt : undefined, observed: 'identity-unconfirmed', reason: 'Native process census not available here; use Controller cancellation and supervisor proof' };
    }
    catch {
        return { ...item, observed: 'unknown-preserved', reason: 'Missing/changed ownership or process information; no cleanup attempted' };
    }
}
export function cleanupSnapshot(s, project, options = {}) { const ids = new Set(s.tasks.filter(t => !project || t.project === project).map(t => t.id)); return { hostScope: process.platform === 'win32' ? 'MainPC Windows' : os.release().toLowerCase().includes('microsoft') ? 'MainPC WSL' : 'local ' + process.platform, items: s.resources.filter(r => ids.has(r.task)).map(r => inspectResource(s, r, options)), locks: s.tasks.filter(t => ids.has(t.id) && t.lease).map(t => ({ task: t.id, lease: t.lease, state: t.state, expired: t.expires !== null && t.expires <= s.at, action: 'Controller recovery only' })), protected: 'Previous three blocked files and Python cache are not registered cleanup candidates; no retries' }; }
export async function hostMetrics() { const before = os.cpus(); await delay(200); const after = os.cpus(); const sum = (cpus) => cpus.reduce((a, c) => ({ total: a.total + Object.values(c.times).reduce((x, y) => x + y, 0), idle: a.idle + c.times.idle }), { total: 0, idle: 0 }), a = sum(before), b = sum(after); return { platform: process.platform, scope: process.platform === 'linux' && os.release().toLowerCase().includes('microsoft') ? 'WSL, not Windows' : process.platform, cpuPercent: b.total > a.total ? 100 * (1 - (b.idle - a.idle) / (b.total - a.total)) : null, ramTotal: os.totalmem(), ramFree: os.freemem(), sampleMs: 200, at: Date.now() }; }
/** Deliberate CLI action; the panel never invokes it automatically. No PID killing. */
export function applyCleanup(file, ids, options = {}) {
    invariant(ids.length > 0 && ids.length <= 100, 'select 1..100 owned resource IDs');
    inspectDatabase(file);
    const store = new Store(file), out = [];
    try {
        for (const id of ids) {
            const s = inspectDatabase(file), r = s.resources.find(r => r.id === id);
            invariant(r, 'unknown resource');
            const item = inspectResource(s, r, options);
            const task = s.tasks.find(t => t.id === r.task), inactive = task?.lease === r.lease && ['cleanup', 'recovering'].includes(task.state);
            if (item.action === 'review-worktree' && options.reviewed && options.repository && inactive && !s.resources.some(x => x.task === r.task && x.kind === 'process' && x.status === 'owned')) {
                const result = cleanupWorktree(store, r, options.repository, true, options.integrationRef);
                out.push({ id, result });
                continue;
            }
            if (!item.eligible) {
                out.push({ id, result: 'preserved', reason: item.reason });
                continue;
            }
            if (item.action === 'reconcile-proof') {
                marker(r);
                const p = privateJson(join(r.path, 'result.json'));
                invariant(p.token === r.identity && p.allExited === true && p.remaining === 0, 'exit proof changed');
                store.releaseResource(r.id, r.identity, 'released');
                store.event(r.task, 'job_reconciled', { resource: r.id, actor: 'cleanup-inspector' });
            }
            else if (item.action === 'remove-owned-temp') {
                invariant(relative(dirname(r.path), r.path) && !['.git', '__pycache__'].includes(r.path.split(/[\\/]/).at(-1)), 'protected resource');
                cleanupFile(store, r, dirname(r.path));
            }
            out.push({ id, result: store.resources().find(x => x.id === id)?.status });
        }
    }
    finally {
        store.close();
    }
    return { actions: out, after: cleanupSnapshot(inspectDatabase(file), undefined, options), processesKilled: 0 };
}
