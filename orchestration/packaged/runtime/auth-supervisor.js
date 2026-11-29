import { writeFileSync, readFileSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { ownedGroup } from './posix-group.js';
let cancelled = false, started = false;
process.on('disconnect', () => { cancelled = true; });
process.on('SIGTERM', () => { cancelled = true; });
process.on('SIGINT', () => { cancelled = true; });
const initial = setTimeout(() => { if (!started)
    process.exit(1); }, 5000);
process.on('message', (value) => {
    void (async () => {
        const c = value;
        if (c.type === 'cancel') {
            cancelled = true;
            return;
        }
        if (c.type !== 'start' || started)
            return;
        started = true;
        clearTimeout(initial);
        cancelled ||= c.cancelled;
        if (readFileSync(join(c.directory, '.uah-owner'), 'utf8') !== c.token)
            throw Error('auth owner mismatch');
        const result = await ownedGroup(c.command, c.args, { cwd: process.cwd(), env: process.env, stdio: 'inherit', timeoutMs: c.timeoutMs, cancel: () => cancelled ? 'cancelled' : null });
        const temp = join(c.directory, 'result.tmp');
        writeFileSync(temp, JSON.stringify({ ...result, token: c.token }), { mode: 0o600 });
        renameSync(temp, join(c.directory, 'result.json'));
        if (process.connected)
            process.disconnect();
    })().catch(() => { process.exitCode = 1; if (process.connected)
        process.disconnect(); });
});
