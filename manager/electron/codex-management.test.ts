import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  listCodexMcp, updateCodexMcp, listCodexHooks, updateCodexHook,
  listCodexPlugins, updateCodexPluginEnabled, readCodexSetting, setCodexSetting,
} from './codex-management.js';

describe('Codex MCP config.toml management', () => {
  it('creates, edits and removes one selected server while preserving opaque values and nested tables', () => {
    const fixture = [
      'model = "gpt-5-codex"',
      '[mcp_servers."docs@local"]',
      'command = "node"',
      'args = ["server.js"]',
      'enabled = true',
      '[mcp_servers."docs@local".env]',
      'TOKEN = "must-remain-opaque"',
      '[mcp_servers.other]',
      'url = "https://example.test/mcp"',
      '',
    ].join('\n');
    assert.deepEqual(listCodexMcp(fixture), [
      { name: 'docs@local', transport: 'stdio', endpoint: 'node', disabled: false },
      { name: 'other', transport: 'http', endpoint: 'https://example.test/mcp' },
    ]);
    const edited = updateCodexMcp(fixture, { name: 'docs@local', transport: 'stdio', command: 'bun', args: ['run', 'server.ts'] }, 'docs@local');
    assert.match(edited, /model = "gpt-5-codex"/);
    assert.match(edited, /command = "bun"/);
    assert.match(edited, /TOKEN = "must-remain-opaque"/);
    const commandOnlyEdit = updateCodexMcp(edited, { name: 'docs@local', transport: 'stdio', command: 'node-new' }, 'docs@local');
    assert.match(commandOnlyEdit, /args = \["run", "server.ts"\]/, 'omitted optional args remain unchanged');
    assert.match(edited, /\[mcp_servers\.other\]/);
    assert.deepEqual(listCodexMcp(edited)[0], { name: 'docs@local', transport: 'stdio', endpoint: 'bun', disabled: false });
    const removed = updateCodexMcp(edited, null, 'docs@local');
    assert.doesNotMatch(removed, /docs@local|must-remain-opaque/);
    assert.deepEqual(listCodexMcp(removed), [{ name: 'other', transport: 'http', endpoint: 'https://example.test/mcp' }]);
  });

  it('keeps profile texts isolated and rejects malformed edits without rewriting input', () => {
    const one = '[mcp_servers.alpha]\ncommand = "one"\n';
    const two = '[mcp_servers.beta]\ncommand = "two"\n';
    assert.deepEqual(listCodexMcp(one).map((server) => server.name), ['alpha']);
    assert.deepEqual(listCodexMcp(two).map((server) => server.name), ['beta']);
    assert.throws(() => updateCodexMcp(one, { name: 'alpha', transport: 'stdio' }), /codex-mcp-command-required/);
    assert.throws(() => updateCodexMcp(`${one}[mcp_servers.beta]\ncommand = "other"\n`, { name: 'beta', transport: 'stdio', command: 'x' }, 'alpha'), /codex-mcp-name-exists/);
    assert.throws(() => updateCodexMcp(one, null, 'missing'), /codex-mcp-source-missing/);
  });
});

describe('Codex hooks.json command Hook management', () => {
  it('lists only command handlers and preserves other handlers when editing/removing one', () => {
    const fixture = JSON.stringify({ description: 'keep metadata', hooks: {
      SessionStart: [{ hooks: [{ type: 'command', command: 'echo start', timeout: 4 }, { type: 'mcp_tool', server: 'local', tool: 'noop' }] }],
      PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'echo old', statusMessage: 'checking' }, { type: 'command', command: 'echo neighbor' }] }],
    } });
    const rows = listCodexHooks(fixture);
    assert.equal(rows.length, 3);
    assert.equal(rows[1].event, 'PreToolUse');
    const changed = updateCodexHook(fixture, { event: 'PostToolUse', matcher: 'Write', command: 'echo new', timeout: 20, async: true }, rows[1].source);
    const parsed = JSON.parse(changed);
    assert.equal(parsed.description, 'keep metadata');
    assert.equal(parsed.hooks.SessionStart[0].hooks[1].type, 'mcp_tool');
    assert.equal(parsed.hooks.PreToolUse[0].hooks[0].command, 'echo neighbor');
    assert.deepEqual(parsed.hooks.PostToolUse[0], { matcher: 'Write', hooks: [{ type: 'command', command: 'echo new', timeout: 20, async: true }] });
    const removed = JSON.parse(updateCodexHook(changed, null, rows[0].source));
    assert.equal(removed.hooks.SessionStart[0].hooks.length, 1);
    assert.equal(removed.hooks.SessionStart[0].hooks[0].type, 'mcp_tool');
  });

  it('rejects malformed JSON and unsupported hook form rather than inventing behavior', () => {
    assert.throws(() => listCodexHooks('{oops'), SyntaxError);
    assert.throws(() => updateCodexHook('{}', { event: 'UnknownEvent', command: 'echo x' }), /codex-hook-event-invalid/);
    assert.throws(() => updateCodexHook('{}', { event: 'Stop', command: '  ' }), /codex-hook-command-required/);
    assert.throws(() => updateCodexHook('{}', { event: 'Stop', command: 'echo x', timeout: 0 }), /codex-hook-timeout-invalid/);
  });
});

describe('Codex plugin and scalar setting helpers', () => {
  it('updates only the documented repo plugin enable state', () => {
    const config = 'model = "gpt-5-codex"\n[plugins."checker@local"]\nenabled = false\n[mcp_servers.docs]\nurl = "https://example.test"\n';
    const enabled = updateCodexPluginEnabled(config, { pluginId: 'checker@local', enabled: true });
    assert.match(enabled, /\[plugins\."checker@local"\]\nenabled = true/);
    assert.match(enabled, /\[mcp_servers\.docs\]\nurl = "https:\/\/example.test"/);
    assert.match(updateCodexPluginEnabled('', { pluginId: 'new-plugin@market', enabled: false }), /enabled = false/);
    assert.deepEqual(listCodexPlugins(config), [{ pluginId: 'checker@local', enabled: false }]);
    assert.throws(() => updateCodexPluginEnabled('', { pluginId: 'bad id', enabled: true }), /codex-name-invalid/);
  });

  it('sets a root scalar without touching nested settings, while rejecting duplicate root keys', () => {
    const config = 'model = "gpt-5-codex"\n[features]\nweb_search = true\n';
    const changed = setCodexSetting(config, 'model', 'gpt-6-codex');
    assert.match(changed, /^model = "gpt-6-codex"/);
    assert.match(changed, /\[features\]\nweb_search = true/);
    assert.match(setCodexSetting(config, 'approval_policy', 'on-request'), /approval_policy = "on-request"/);
    assert.equal(readCodexSetting(config, 'model'), 'gpt-5-codex');
    assert.equal(readCodexSetting(config, 'web_search'), null);
    assert.deepEqual(readCodexSetting('notice = ["first", "second"]', 'notice'), ['first', 'second']);
    assert.equal(readCodexSetting('mcp_oauth_token = "do-not-display"', 'mcp_oauth_token'), null);
    assert.throws(() => setCodexSetting('model = "a"\nmodel = "b"', 'model', 'c'), /codex-setting-duplicate-key/);
    assert.throws(() => setCodexSetting('', 'section.bad', 'x'), /codex-setting-key-invalid/);
  });
});
