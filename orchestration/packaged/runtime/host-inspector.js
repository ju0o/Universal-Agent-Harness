import { existsSync, readFileSync, readdirSync, lstatSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { hostMetrics, privateJson } from './cleanup-inspector.js';
import { safeText } from './inspector.js';
import { hostCommand } from './hosts.js';
import { ProcessRunner } from './process.js';
import { invariant } from './types.js';
/** Host-local read-only scan of the authorized synthetic tests, never auth homes or all repositories. */
export async function localHostInspection() {
    const base = resolve(process.env.UAH_HOME ?? join(homedir(), '.local/share/uah')), root = join(base, 'tests');
    invariant(readFileSync(join(base, '.uah-environment-owner'), 'utf8').trim() === 'UAH-CLI-ENV-20261127', 'owned new environment required');
    const jobs = [], worktrees = [], locks = [], temp = [];
    let visited = 0, truncated = false;
    const walk = (dir, depth) => {
        if (depth > 7 || visited >= 2500) {
            truncated = true;
            return;
        }
        const stat = lstatSync(dir);
        if (!stat.isDirectory() || stat.isSymbolicLink())
            return;
        if (existsSync(join(dir, '.uah-owner')) && existsSync(join(dir, 'config.json'))) {
            try {
                const token = readFileSync(join(dir, '.uah-owner'), 'utf8'), cfg = privateJson(join(dir, 'config.json'));
                if (cfg.token !== token)
                    return;
                const started = existsSync(join(dir, 'started.txt')) ? readFileSync(join(dir, 'started.txt'), 'utf8').split(/\r?\n/) : [], proof = existsSync(join(dir, 'result.json')) ? privateJson(join(dir, 'result.json')) : null;
                let observation = { state: 'not-observed' };
                const pid = Number(started[1]), recordedStart = Number(started[2]);
                if (proof?.token === token && proof.allExited === true && proof.remaining === 0)
                    observation = { state: 'verified-exited', exitCode: proof.exitCode };
                else if (started[0] === token && Number.isSafeInteger(pid) && pid > 0 && process.platform !== 'win32') {
                    const ps = spawnSync('/bin/ps', ['-p', String(pid), '-o', 'pid=,ppid=,pgid=,stat=,lstart='], { encoding: 'utf8', timeout: 2000, env: { PATH: process.env.PATH, LC_ALL: 'C', TZ: 'UTC' } });
                    const m = ps.stdout?.trim().match(/^(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(.+)$/), start = m ? Date.parse(m[5] + ' UTC') : NaN, matched = Number.isFinite(recordedStart) && Number.isFinite(start) && Math.abs(start - recordedStart) < 5000;
                    observation = { state: !m ? 'not-found-no-exit-proof' : !matched ? 'identity-unconfirmed' : m[4].startsWith('Z') ? 'zombie-parent-reap-required' : m[2] === '1' ? 'orphan-suspected' : 'owned-process-observed', pid, parentPid: m ? Number(m[2]) : null, processGroup: m ? Number(m[3]) : null, recordedStart: recordedStart || null, actualStart: Number.isFinite(start) ? start : null, identityMatched: matched, zombie: m?.[4].startsWith('Z') ?? null };
                }
                jobs.push({ path: dir, run: dir.includes('/run-') ? dir.split('/').find(p => p.startsWith('run-')) : null, ...observation, action: 'Inspect/cancel through original Controller; never kill by PID' });
            }
            catch {
                jobs.push({ path: dir, state: 'proof-unreadable-preserved' });
            }
            return;
        }
        if (existsSync(join(dir, '.uah-test-workspace.json'))) {
            try {
                const marker = privateJson(join(dir, '.uah-test-workspace.json'));
                if (marker.owner !== 'UAH-CLI-ENV-20261127')
                    return;
                const run = (args) => spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8', timeout: 3000, maxBuffer: 262144, windowsHide: true });
                const status = run(['status', '--porcelain=v1', '--untracked-files=all']), branches = run(['rev-list', 'HEAD', '--not', '--remotes']), inventory = run(['worktree', 'list', '--porcelain']);
                worktrees.push({ path: dir, dirty: status.status === 0 ? !!status.stdout.trim() : null, unpublished: branches.status === 0 ? !!branches.stdout.trim() : null, worktrees: inventory.status === 0 ? (inventory.stdout.match(/^worktree /gm) || []).length : null, action: 'preserve until reviewed and ownership/merge proof established' });
                if (existsSync(join(dir, '.uah-remote-workspace.lock')))
                    locks.push({ path: dir, kind: 'remote-workspace', state: 'present-no-automatic-takeover' });
            }
            catch {
                worktrees.push({ path: dir, state: 'inspection-failed-preserved' });
            }
            return;
        }
        for (const item of readdirSync(dir, { withFileTypes: true })) {
            visited++;
            if (item.isSymbolicLink() || item.name === '.git')
                continue;
            if (item.isDirectory())
                walk(join(dir, item.name), depth + 1);
            else if (item.name === '.uah-owner')
                temp.push({ path: dir, state: 'owner-marker-present; not an automatic deletion candidate' });
            if (visited >= 2500) {
                truncated = true;
                break;
            }
        }
    };
    if (existsSync(root))
        walk(root, 0);
    const accountLocks = join(base, 'account-locks');
    if (existsSync(accountLocks))
        for (const name of readdirSync(accountLocks).filter(n => n.endsWith('.lock')))
            locks.push({ name, kind: 'account', state: 'present; age/PID alone cannot authorize removal' });
    const sessions = [];
    for (const registry of [join(process.env.UAH_PANEL_STATE ?? process.env.UAH_STATE ?? join(base, 'state'), 'tmux/registry.json'), join(base, 'ui/tmux/registry.json')])
        if (existsSync(registry))
            try {
                sessions.push(...(privateJson(registry).sessions ?? []).map((s) => ({ id: s.id, lifecycle: s.lifecycle, liveness: 'registry-only; use harness tmux to confirm' })));
            }
            catch {
                sessions.push({ state: 'unreadable-preserved' });
            }
    return { at: Date.now(), scope: base, metrics: await hostMetrics(), jobs, worktrees, locks, sessions, temp, visited, truncated, limitation: 'Only marked synthetic tests. Zombies require parent reaping; unknown is preserved. No deletion or signals issued.' };
}
export async function inspectHost(host, signal) {
    const call = hostCommand(host, [join(host.root, 'dist/runtime/host-inspector.js'), '--local']);
    try {
        const r = await new ProcessRunner().run(call.command, call.args, { cwd: resolve('.'), timeoutMs: 30000, maxBytes: 1048576, signal });
        invariant(r.code === 0 && !r.timedOut && !r.descendantPipes, 'host unavailable');
        return { host: host.id, connection: 'observed', ...JSON.parse(r.stdout) };
    }
    catch {
        return { host: host.id, connection: 'unknown', at: Date.now(), reason: 'SSH/query failed; no process exit inferred' };
    }
}
export function registeredHosts(root) { const file = join(root, 'hosts/hosts.json'); if (!existsSync(file))
    return []; const data = privateJson(file); invariant(Array.isArray(data) && data.length <= 100, 'bounded host inventory required'); return data; }
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url) && process.argv[2] === '--local') {
    try {
        console.log(JSON.stringify(await localHostInspection()));
    }
    catch (e) {
        console.error(safeText(e));
        process.exitCode = 1;
    }
}
