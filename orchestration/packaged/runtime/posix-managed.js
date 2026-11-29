import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync, readFileSync, existsSync, openSync, closeSync, readSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { invariant } from './types.js';
// The supervisor owns a newly created process group. It never restores a PID to kill.
export async function runPosixManaged(command, args, options) {
    invariant(process.platform === 'linux' || process.platform === 'darwin', 'unsupported POSIX host');
    invariant((options.timeoutMs ?? 30_000) > 0 && (options.timeoutMs ?? 30_000) <= 300_000, 'invalid execution deadline');
    invariant(Number.isInteger(options.maxBytes ?? 1048576) && (options.maxBytes ?? 1048576) > 0 && (options.maxBytes ?? 1048576) <= 10485760, 'invalid output limit');
    mkdirSync(options.controlRoot, { recursive: true, mode: 0o700 });
    const directory = mkdtempSync(join(realpathSync(options.controlRoot), 'job-')), token = randomUUID();
    writeFileSync(join(directory, '.uah-owner'), token, { flag: 'wx', mode: 0o600 });
    writeFileSync(join(directory, 'stdin.txt'), options.stdin ?? '', { mode: 0o600 });
    const config = { command, args, cwd: realpathSync(options.cwd), directory, token, timeoutMs: options.timeoutMs ?? 30_000, maxBytes: options.maxBytes ?? 1_048_576 };
    const configPath = join(directory, 'config.json');
    writeFileSync(configPath, JSON.stringify(config), { mode: 0o600 });
    if (options.store) {
        invariant(options.taskId, 'taskId required');
        const task = options.store.task(options.taskId);
        options.store.own({ id: token, task: task.id, lease: task.lease, kind: 'process', path: directory, identity: token });
    }
    const cancel = () => writeFileSync(join(directory, 'cancel'), token, { mode: 0o600 });
    options.signal?.addEventListener('abort', cancel, { once: true });
    if (options.signal?.aborted)
        cancel();
    try {
        await new Promise((done, reject) => {
            const log = openSync(join(directory, 'host.log'), 'a', 0o600);
            const supervisor = spawn(process.execPath, [fileURLToPath(new URL('./posix-supervisor.js', import.meta.url)), configPath], { cwd: options.cwd, env: options.env ?? process.env, detached: true, stdio: ['pipe', log, log] });
            closeSync(log);
            // Keep this pipe open. Controller death closes it in the OS, even after SIGKILL.
            supervisor.stdin.on('error', () => { });
            supervisor.once('error', reject);
            supervisor.once('close', () => { supervisor.stdin.destroy(); existsSync(join(directory, 'result.json')) ? done() : reject(new Error('POSIX supervisor exit proof missing; reconcile before retry')); });
        });
        const result = JSON.parse(readFileSync(join(directory, 'result.json'), 'utf8'));
        invariant(result.token === token && typeof result.allExited === 'boolean' && Number.isInteger(result.remaining), 'invalid POSIX exit proof');
        if (options.store && result.allExited && result.remaining === 0)
            options.store.releaseResource(token, token, 'released');
        const read = (name) => { const fd = openSync(join(directory, name), 'r'); try {
            const buffer = Buffer.alloc(config.maxBytes);
            return buffer.subarray(0, readSync(fd, buffer, 0, buffer.length, 0)).toString('utf8');
        }
        finally {
            closeSync(fd);
        } };
        return { ...result, directory, stdout: read('stdout.txt'), stderr: read('stderr.txt') };
    }
    finally {
        options.signal?.removeEventListener('abort', cancel);
    }
}
