import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { invariant } from './types.js';
import { resolveExecutable } from './providers.js';
// Opt-in synthetic-workspace adapter. No credentials, shell, plugins or paid models.
// Job containment controls process lifetime, not arbitrary filesystem/network access.
export function isolatedOpenCode(root, home, prompt, writable = false) {
    invariant(process.platform === 'win32', 'this isolation profile has only been verified on Windows');
    for (const dir of ['tmp', 'config', 'data', 'cache', 'state'])
        mkdirSync(join(home, dir), { recursive: true });
    const permission = { '*': 'deny', read: 'allow', edit: writable ? 'allow' : 'deny', external_directory: 'deny' };
    const config = { plugin: [], mcp: {}, instructions: [], permission };
    return { command: resolveExecutable('opencode'), args: ['run', '--pure', '--format', 'json', '--dir', root, '--model', 'opencode/big-pickle', prompt], stdin: '', supported: true,
        env: { XDG_CONFIG_HOME: join(home, 'config'), XDG_DATA_HOME: join(home, 'data'), XDG_CACHE_HOME: join(home, 'cache'), XDG_STATE_HOME: join(home, 'state'),
            TEMP: join(home, 'tmp'), TMP: join(home, 'tmp'), APPDATA: home, LOCALAPPDATA: home, OPENCODE_CONFIG_DIR: join(home, 'config'),
            OPENCODE_DISABLE_PROJECT_CONFIG: '1', OPENCODE_DISABLE_AUTOUPDATE: '1', OPENCODE_PURE: '1', OPENCODE_PERMISSION: JSON.stringify(permission), OPENCODE_CONFIG_CONTENT: JSON.stringify(config) } };
}
