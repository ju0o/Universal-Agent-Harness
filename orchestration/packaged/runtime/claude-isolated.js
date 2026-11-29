import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { invariant } from './types.js';
// The caller supplies an already authorized, unexpired subscription access token.
// Never serialize Invocation.env or persist a refresh token. No login/refresh is performed here.
export function isolatedClaude(home, prompt, role, accessToken, options = {}) {
    invariant(accessToken.length > 0, 'explicit subscription authentication required');
    if (options.session)
        invariant(options.persist && /^[0-9a-f-]{36}$/i.test(options.session), 'resume requires an explicit persistent test session UUID');
    const temp = join(home, 'tmp');
    mkdirSync(temp, { recursive: true });
    const editable = role === 'builder';
    return { command: 'claude', supported: true, stdin: prompt,
        args: ['--safe-mode', '--restricted', '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}', '--settings', '{"disableAllHooks":true}',
            '--setting-sources', '', '--tools', editable ? 'Read,Edit,Write' : 'Read', '--allowedTools', editable ? 'Read,Edit,Write' : 'Read',
            '--permission-mode', 'dontAsk', '--permission-prompts', 'none', ...(options.persist ? [] : ['--no-session-persistence']), ...(options.session ? ['--resume', options.session] : []), '--model', 'haiku', '--max-budget-usd', '0.05', '-p', '--output-format', 'stream-json', '--verbose'],
        env: { CLAUDE_CONFIG_DIR: home, CLAUDE_CODE_OAUTH_TOKEN: accessToken, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', TEMP: temp, TMP: temp, APPDATA: home, LOCALAPPDATA: home } };
}
