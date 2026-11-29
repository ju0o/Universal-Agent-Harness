import { spawn, spawnSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
/** Owns only the fresh process group it creates. Never restores a numeric PID. */
export async function ownedGroup(command, args, options) {
    const began = Date.now(), initial = options.cancel();
    if (initial)
        return { pid: 0, exitCode: 1, reason: initial, allExited: true, remaining: 0, wallMs: 0 };
    let ended = false, exitCode = 1, reason = 'exit', failure = false;
    const child = spawn(command, args, { cwd: options.cwd, env: options.env, stdio: options.stdio, detached: true });
    const exited = new Promise(done => { child.once('error', () => { ended = true; failure = true; reason = 'spawn_error'; done(); }); child.once('exit', code => { ended = true; exitCode = code ?? 1; done(); }); });
    child.once('spawn', () => { try {
        options.started?.(child.pid);
    }
    catch {
        failure = true;
        reason = 'supervision_error';
    } });
    try {
        while (!ended && !failure) {
            const stop = options.cancel() ?? (Date.now() - began >= options.timeoutMs ? 'timeout' : null) ?? options.monitor?.();
            if (stop) {
                reason = stop;
                break;
            }
            await delay(20);
        }
        const final = options.monitor?.();
        if (final)
            reason = final;
    }
    catch {
        reason = 'supervision_error';
    }
    finally {
        if (child.pid)
            try {
                process.kill(-child.pid, 'SIGKILL');
            }
            catch (e) {
                if (e.code !== 'ESRCH')
                    reason = 'cleanup_error';
            }
        await new Promise(done => { const timer = setTimeout(done, 3000); void exited.then(() => { clearTimeout(timer); done(); }); });
    }
    let remaining = ended ? 0 : -1;
    if (child.pid) {
        for (let n = 0; n < 30; n++) {
            const result = spawnSync('/bin/ps', ['-eo', 'pgid=,stat='], { encoding: 'utf8', timeout: 1500, maxBuffer: 1048576 });
            remaining = result.status === 0 ? result.stdout.split('\n').filter(line => { const [group, state] = line.trim().split(/\s+/); return Number(group) === child.pid && state && !state.startsWith('Z'); }).length : -1;
            if (remaining === 0)
                break;
            await delay(40);
        }
    }
    if (!ended)
        child.unref();
    return { pid: child.pid ?? 0, exitCode, reason, allExited: ended && remaining === 0, remaining, wallMs: Date.now() - began };
}
