import { readFileSync, writeFileSync, openSync, closeSync, existsSync, statSync, renameSync, realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { invariant } from './types.js';
import { ownedGroup } from './posix-group.js';
async function main() {
    const file = realpathSync(process.argv[2]), c = JSON.parse(readFileSync(file, 'utf8'));
    invariant(realpathSync(c.directory) === dirname(file) && readFileSync(join(c.directory, '.uah-owner'), 'utf8') === c.token, 'supervisor ownership mismatch');
    invariant(process.platform !== 'win32', 'POSIX supervisor only');
    let ownerLost = false;
    process.stdin.resume();
    process.stdin.on('end', () => { ownerLost = true; });
    process.on('SIGTERM', () => { ownerLost = true; });
    process.on('SIGHUP', () => { ownerLost = true; });
    await new Promise(done => setImmediate(done));
    const input = openSync(join(c.directory, 'stdin.txt'), 'r'), out = openSync(join(c.directory, 'stdout.txt'), 'w', 0o600), err = openSync(join(c.directory, 'stderr.txt'), 'w', 0o600);
    let result;
    try {
        result = await ownedGroup(c.command, c.args, { cwd: c.cwd, env: process.env, stdio: [input, out, err], timeoutMs: c.timeoutMs,
            cancel: () => ownerLost ? 'owner_lost' : existsSync(join(c.directory, 'cancel')) ? 'cancelled' : null,
            monitor: () => statSync(join(c.directory, 'stdout.txt')).size + statSync(join(c.directory, 'stderr.txt')).size > c.maxBytes ? 'output_limit' : null,
            started: pid => writeFileSync(join(c.directory, 'started.txt'), `${c.token}\n${pid}\n${Date.now()}\n`, { mode: 0o600 }) });
    }
    finally {
        [input, out, err].forEach(closeSync);
    }
    const proof = { ...result, token: c.token, cpuMs: null, peakJobCommittedBytes: null, totalProcesses: null, containment: 'owned POSIX process group; no claim against setsid escape' };
    const temp = join(c.directory, 'result.tmp');
    writeFileSync(temp, JSON.stringify(proof), { mode: 0o600 });
    renameSync(temp, join(c.directory, 'result.json'));
    process.stdin.destroy();
}
main().catch(() => { process.stderr.write('POSIX supervisor proof unavailable; owned records preserved\n'); process.exitCode = 1; process.stdin.destroy(); });
