import { fork } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { invariant } from './types.js';
export class UnverifiedAccountCleanup extends Error {
    preserveAccountLock = true;
}
/** Native auth output goes only to the user's TTY or bounded memory, never an output file. */
export async function runAuthProcess(command, args, options) {
    invariant(process.platform !== 'win32', 'new native auth supervisor is POSIX-only');
    invariant(options.timeoutMs > 0 && options.timeoutMs <= 300000 && options.maxBytes > 0 && options.maxBytes <= 4194304, 'invalid auth process bounds');
    mkdirSync(options.proofRoot, { recursive: true, mode: 0o700 });
    const directory = mkdtempSync(join(options.proofRoot, 'auth-')), token = randomUUID();
    writeFileSync(join(directory, '.uah-owner'), token, { flag: 'wx', mode: 0o600 });
    return new Promise((done, reject) => {
        const child = fork(fileURLToPath(new URL('./auth-supervisor.js', import.meta.url)), [], { cwd: options.cwd, env: options.env, detached: true, stdio: options.interactive ? ['inherit', 'inherit', 'inherit', 'ipc'] : ['pipe', 'pipe', 'pipe', 'ipc'] });
        let stdout = '', stderr = '', bytes = 0, settled = false;
        const cancel = () => { if (child.connected)
            child.send({ type: 'cancel' }); };
        const cleanup = () => { clearTimeout(timer); options.signal?.removeEventListener('abort', cancel); process.removeListener('SIGINT', cancel); process.removeListener('SIGTERM', cancel); };
        const fail = () => { if (settled)
            return; settled = true; cleanup(); if (child.connected)
            child.disconnect(); child.stdout?.destroy(); child.stderr?.destroy(); child.unref(); reject(new UnverifiedAccountCleanup('auth cleanup not proven; account lock retained')); };
        const timer = setTimeout(() => { cancel(); fail(); }, options.timeoutMs + 10000);
        const collect = (kind, data) => { const take = Math.max(0, options.maxBytes - bytes); bytes += data.length; if (kind === 'stdout')
            stdout += data.subarray(0, take).toString();
        else
            stderr += data.subarray(0, take).toString(); if (bytes > options.maxBytes)
            cancel(); };
        child.stdout?.on('data', data => collect('stdout', data));
        child.stderr?.on('data', data => collect('stderr', data));
        child.stdin?.on('error', () => { });
        child.stdin?.end(options.stdin ?? '');
        options.signal?.addEventListener('abort', cancel, { once: true });
        process.once('SIGINT', cancel);
        process.once('SIGTERM', cancel);
        child.once('error', fail);
        child.once('close', () => {
            if (settled)
                return;
            const file = join(directory, 'result.json');
            if (!existsSync(file)) {
                fail();
                return;
            }
            let proof;
            try {
                proof = JSON.parse(readFileSync(file, 'utf8'));
            }
            catch {
                fail();
                return;
            }
            if (proof.token !== token || proof.allExited !== true || proof.remaining !== 0) {
                fail();
                return;
            }
            settled = true;
            cleanup();
            done({ exitCode: bytes > options.maxBytes ? 1 : proof.exitCode, stdout, stderr, allExited: true, reason: bytes > options.maxBytes ? 'output_limit' : proof.reason });
        });
        child.send({ type: 'start', command, args: [...args], directory, token, timeoutMs: options.timeoutMs, cancelled: options.signal?.aborted === true });
    });
}
