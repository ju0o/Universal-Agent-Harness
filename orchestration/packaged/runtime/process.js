import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { invariant } from './types.js';
// Only retained child handles can be stopped. Never kill a restored numeric PID.
export class ProcessRunner {
    children = new Map();
    get active() { return this.children.size; }
    async run(command, args, options) {
        invariant(!/\.(cmd|bat|ps1)$/i.test(command), 'resolve executable; shell wrappers are not accepted');
        const identity = randomUUID();
        return new Promise((resolve, reject) => {
            const child = spawn(command, args, { cwd: options.cwd, env: options.env ?? process.env, shell: false, windowsHide: true, stdio: 'pipe' });
            this.children.set(identity, child);
            let stdout = '', stderr = '', timedOut = false, bytes = 0, overflow = false, descendantPipes = false;
            let pipeDrain;
            let escalation;
            const stop = () => { if (child.exitCode === null && !child.killed) {
                child.kill('SIGTERM');
                escalation = setTimeout(() => { if (child.exitCode === null)
                    child.kill('SIGKILL'); }, 1000);
            } };
            const timer = setTimeout(() => { timedOut = true; stop(); }, options.timeoutMs ?? 30_000);
            const abort = () => { timedOut = true; stop(); };
            options.signal?.addEventListener('abort', abort, { once: true });
            const tidy = () => { clearTimeout(timer); if (escalation)
                clearTimeout(escalation); if (pipeDrain)
                clearTimeout(pipeDrain); options.signal?.removeEventListener('abort', abort); this.children.delete(identity); };
            const collect = (dest, data) => { bytes += data.length; if (bytes > (options.maxBytes ?? 1_048_576)) {
                overflow = true;
                stop();
                return;
            } if (dest === 'stdout')
                stdout += data.toString();
            else
                stderr += data.toString(); };
            child.stdout.on('data', d => collect('stdout', d));
            child.stderr.on('data', d => collect('stderr', d));
            child.on('error', e => { tidy(); reject(e); });
            // Descendants can inherit pipes after the direct child exits. Do not hang or claim tree cleanup.
            child.on('exit', () => { pipeDrain = setTimeout(() => { descendantPipes = true; child.stdout.destroy(); child.stderr.destroy(); child.stdin.destroy(); }, 500); });
            child.on('close', code => { tidy(); resolve({ code, stdout, stderr: stderr + (overflow ? '\noutput limit exceeded' : ''), timedOut: timedOut || overflow, pid: child.pid, identity, descendantPipes }); });
            child.stdin.on('error', () => { });
            child.stdin.end(options.stdin ?? '');
            if (options.signal?.aborted)
                abort();
        });
    }
    stopAll() { for (const child of this.children.values())
        if (child.exitCode === null)
            child.kill('SIGTERM'); }
}
export function isolatedEnv(home) {
    const env = {};
    for (const key of ['PATH', 'Path', 'SystemRoot', 'WINDIR', 'COMSPEC', 'PATHEXT', 'TEMP', 'TMP', 'LANG'])
        if (process.env[key])
            env[key] = process.env[key];
    return { ...env, HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: home, XDG_DATA_HOME: home, XDG_CACHE_HOME: home, NO_COLOR: '1' };
}
