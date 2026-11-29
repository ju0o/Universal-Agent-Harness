import { mkdirSync, readFileSync, writeFileSync, unlinkSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { invariant } from './types.js';
// Explicit, short-lived test authentication. Never copy the refresh token.
export function codexTestAuth(source, home) {
    const original = readFileSync(source), auth = JSON.parse(original.toString()), tokens = auth.tokens;
    let expires = 0;
    try {
        expires = JSON.parse(Buffer.from(tokens.access_token.split('.')[1], 'base64url').toString()).exp * 1000;
    }
    catch { }
    invariant(expires > Date.now() + 120000, 'existing Codex subscription token missing/expiring; no automatic refresh');
    mkdirSync(home, { recursive: true });
    const target = join(home, 'auth.json');
    writeFileSync(target, JSON.stringify({ auth_mode: 'chatgpt', tokens: { ...tokens, refresh_token: '' }, last_refresh: new Date().toISOString() }), { flag: 'wx', mode: 0o600 });
    const hash = (data) => createHash('sha256').update(data).digest('hex');
    return { dispose() { if (existsSync(target))
            unlinkSync(target); return { ownedAuthRemoved: !existsSync(target), originalUnchanged: hash(original) === hash(readFileSync(source)) }; } };
}
export function isolatedCodex(home, prompt, role, options = {}) {
    if (options.session)
        invariant(options.persist === true && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(options.session), 'explicit persistent session UUID required');
    const mode = role === 'builder' ? 'workspace-write' : 'read-only';
    // Exec-only sandbox flags must precede the resume subcommand in this CLI version.
    const args = ['exec', '--sandbox', mode, '-c', 'approval_policy="never"', '-c', 'windows.sandbox="unelevated"', ...(options.session ? ['resume', options.session] : []),
        '--ignore-user-config', '--ignore-rules', '--json', '--skip-git-repo-check', ...(options.persist ? [] : ['--ephemeral']), ...(options.schemaPath ? ['--output-schema', options.schemaPath] : []), '-'];
    return { command: 'codex', args, stdin: prompt, supported: true, env: { CODEX_HOME: home, TEMP: home, TMP: home, APPDATA: home, LOCALAPPDATA: home } };
}
