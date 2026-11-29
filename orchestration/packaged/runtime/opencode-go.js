import { constants, lstatSync, openSync, readFileSync, closeSync } from 'node:fs';
import { join, resolve, parse, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { invariant } from './types.js';
/** The native host-local file is the only credential source. Nothing is copied or persisted. */
export function goCredential(home) {
    const root = resolve(home), file = join(root, 'data/opencode/auth.json');
    for (let path = file; path !== parse(root).root; path = dirname(path)) {
        const info = lstatSync(path);
        invariant(!info.isSymbolicLink(), 'OpenCode auth symlink rejected');
        if (path === file) {
            invariant(info.isFile() && info.size <= 65536, 'invalid OpenCode auth file');
        }
        if (path === file || path === root)
            invariant(process.platform === 'win32' || (info.mode & 0o077) === 0, 'OpenCode auth is not private');
        if (path === root)
            break;
    }
    const fd = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    try {
        const data = JSON.parse(readFileSync(fd, 'utf8'));
        const auth = data['opencode-go'] ?? data.opencode;
        invariant(auth?.type === 'api' && typeof auth.key === 'string' && auth.key.length > 0 && auth.key.length < 8192, 'OpenCode Go API credential unavailable');
        return auth.key;
    }
    finally {
        closeSync(fd);
    }
}
export function parseGoStatus(status, value) {
    const result = { provider: 'opencode-go', authentication: status === 401 ? 'unauthenticated' : 'unknown', quota: 'unknown', httpStatus: status };
    if (status !== 200 || !value || typeof value !== 'object')
        return result;
    const usage = value.usage;
    if (!usage)
        return result;
    const rows = ['rolling', 'weekly', 'monthly'].map(k => usage[k]);
    if (!rows.every(r => r && ['ok', 'rate-limited'].includes(r.status ?? '') && typeof r.percent === 'number' && Number.isFinite(r.percent) && r.percent >= 0 && r.percent <= 100))
        return result;
    result.authentication = 'authenticated';
    result.quota = rows.some(r => r.status === 'rate-limited' || r.percent >= 100) ? 'exhausted' : 'available';
    return result;
}
/** Fixed official read-only endpoint, no redirects, bounded body, no model call or billing mutation. */
export async function checkGo(home) {
    const unknown = { provider: 'opencode-go', authentication: 'unknown', quota: 'unknown', httpStatus: null };
    try {
        const key = goCredential(home), r = await fetch('https://opencode.ai/inference/go/v1/usage', { headers: { Authorization: 'Bearer ' + key, 'User-Agent': 'Universal-Agent-Harness/0.1 auth-check' }, redirect: 'error', signal: AbortSignal.timeout(10000) });
        if (!r.body)
            return { ...unknown, httpStatus: r.status };
        const reader = r.body.getReader(), chunks = [];
        let size = 0;
        try {
            while (true) {
                const part = await reader.read();
                if (part.done)
                    break;
                size += part.value.byteLength;
                if (size > 65536) {
                    await reader.cancel();
                    return unknown;
                }
                chunks.push(part.value);
            }
        }
        finally {
            reader.releaseLock();
        }
        return parseGoStatus(r.status, JSON.parse(Buffer.concat(chunks).toString('utf8')));
    }
    catch {
        return unknown;
    }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const result = await checkGo(process.env.HOME ?? '');
    process.stdout.write(JSON.stringify(result) + '\n');
    process.exitCode = result.authentication === 'authenticated' ? 0 : 1;
}
