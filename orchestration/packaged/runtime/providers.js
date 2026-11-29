import { invariant } from './types.js';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
export function resolveExecutable(name) {
    if (process.platform !== 'win32' || name !== 'opencode')
        return name;
    const paths = spawnSync('where.exe', ['opencode'], { encoding: 'utf8', windowsHide: true, timeout: 5000 }).stdout ?? '';
    for (const shim of paths.trim().split(/\r?\n/)) {
        if (shim.toLowerCase().endsWith('.exe') && existsSync(shim))
            return shim;
        const native = join(dirname(shim), 'node_modules', 'opencode-ai', 'bin', 'opencode.exe');
        if (existsSync(native))
            return native;
    }
    return name;
}
export function invocation(provider, root, isolatedHome, prompt, session) {
    invariant(isolatedHome && root && isolatedHome !== root, 'separate config home required');
    if (provider === 'codex')
        return {
            command: 'codex', args: ['exec', ...(session ? ['resume', session] : []), '--json', '--ignore-user-config', '--sandbox', 'read-only', '--skip-git-repo-check', '-'],
            env: { CODEX_HOME: isolatedHome }, stdin: prompt, supported: !session && process.platform !== 'win32', reason: session ? 'resume isolation flags require version-specific validation' : process.platform === 'win32' ? 'Windows probe observed inherited pipes/plugin clone surviving direct child; process-tree containment required' : undefined
        };
    if (provider === 'claude')
        return {
            command: 'claude', args: ['--bare', '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}', '--settings', '{"disableAllHooks":true}', '--setting-sources', '', '--tools', '', '--permission-mode', 'dontAsk', '--permission-prompts', 'none', '-p', '--output-format', 'stream-json', '--verbose', '--max-budget-usd', '0.05', ...(session ? ['--resume', session] : [])],
            env: { CLAUDE_CONFIG_DIR: isolatedHome }, stdin: prompt, supported: true
        };
    return {
        command: 'opencode', args: ['run', '--pure', '--format', 'json', '--dir', root, ...(session ? ['--session', session] : []), prompt],
        env: { XDG_CONFIG_HOME: isolatedHome, XDG_DATA_HOME: isolatedHome, XDG_CACHE_HOME: isolatedHome, OPENCODE_DISABLE_AUTOUPDATE: '1', OPENCODE_DISABLE_PROJECT_CONFIG: '1', OPENCODE_PERMISSION: '{"*":"deny"}' }, stdin: '', supported: false,
        reason: 'OpenCode 1.19.6 global plugin/config isolation and hard cost cap not verified; execution blocked'
    };
}
export function parseEvents(provider, raw) {
    const usage = { session: null, inputTokens: null, outputTokens: null, cost: null, completed: false, failed: false };
    const unknown = new Set();
    for (const line of raw.split(/\r?\n/).filter(Boolean)) {
        let e;
        try {
            e = JSON.parse(line);
        }
        catch {
            throw new Error('invalid provider JSONL');
        }
        if (provider === 'codex') {
            if (e.type === 'thread.started')
                usage.session = e.thread_id;
            if (e.type === 'turn.completed') {
                usage.completed = true;
                usage.inputTokens = e.usage?.input_tokens ?? null;
                usage.outputTokens = e.usage?.output_tokens ?? null;
            }
            if (e.type === 'turn.failed' || e.type === 'error')
                usage.failed = true;
        }
        else if (provider === 'claude') {
            if (e.session_id)
                usage.session = e.session_id;
            if (e.type === 'result') {
                usage.completed = true;
                usage.failed = !!e.is_error;
                usage.cost = e.total_cost_usd ?? null;
                usage.inputTokens = e.usage?.input_tokens ?? null;
                usage.outputTokens = e.usage?.output_tokens ?? null;
            }
        }
        else {
            if (e.sessionID)
                usage.session = e.sessionID;
            if (e.type === 'step_start')
                usage.completed = false;
            if (e.type === 'step_finish') {
                usage.completed = e.part?.reason === 'stop';
                for (const [key, value] of [['cost', e.part?.cost], ['inputTokens', e.part?.tokens?.input], ['outputTokens', e.part?.tokens?.output]]) {
                    if (typeof value === 'number' && Number.isFinite(value) && value >= 0 && !unknown.has(key))
                        usage[key] = (usage[key] ?? 0) + value;
                    else {
                        unknown.add(key);
                        usage[key] = null;
                    }
                }
            }
            if (e.type === 'error')
                usage.failed = true;
        }
    }
    return usage;
}
