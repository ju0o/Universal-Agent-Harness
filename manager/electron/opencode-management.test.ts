import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  getOpenCodeSetting, listOpenCodeAgentFiles, listOpenCodeCommandFiles, listOpenCodePlugins,
  parseOpenCodeAgent, parseOpenCodeConfig, parseOpenCodeCommand, setOpenCodePluginEnabled,
  setOpenCodeSetting, serializeOpenCodeAgent, updateOpenCodeMcp, updateOpenCodePlugin,
  OPENCODE_HOOK_SUPPORT,
} from './opencode-management.js';

describe('OpenCode JSONC settings', () => {
  const source = `{
  // main theme comment
  "theme": "dark",
  "unknown": { "keep": true }, // user annotation
  "plugins": ["acme/plugin", "other"],
}`;

  it('reads JSONC values and edits a single setting without losing comments or unknown keys', () => {
    assert.deepEqual(parseOpenCodeConfig(source).unknown, { keep: true });
    assert.equal(getOpenCodeSetting(source, 'theme'), 'dark');
    const edited = setOpenCodeSetting(source, 'theme', 'light');
    assert.equal(getOpenCodeSetting(edited, 'theme'), 'light');
    assert.match(edited, /\/\/ main theme comment/);
    assert.match(edited, /\/\/ user annotation/);
    assert.deepEqual(parseOpenCodeConfig(edited).unknown, { keep: true });
  });

  it('adds and removes a nested value in JSONC while keeping adjacent comments', () => {
    const added = setOpenCodeSetting(source, ['permission', 'bash'], 'ask');
    assert.equal(getOpenCodeSetting(added, ['permission', 'bash']), 'ask');
    assert.match(added, /\/\/ main theme comment/);
    assert.match(added, /\/\/ user annotation/);
    const removed = setOpenCodeSetting(added, ['permission', 'bash'], undefined);
    assert.deepEqual(getOpenCodeSetting(removed, ['permission']), {});
    assert.equal(parseOpenCodeConfig(removed).theme, 'dark');
  });

  it('rejects invalid JSONC and prototype-polluting paths', () => {
    assert.throws(() => parseOpenCodeConfig('{ /* unfinished */'), /unclosed|invalid/);
    assert.throws(() => setOpenCodeSetting(source, ['__proto__', 'x'], true), /key-invalid/);
  });
});

describe('OpenCode MCP config', () => {
  it('adds, edits, and removes an MCP entry while preserving JSONC comments and opaque fields', () => {
    const source = `{
  // Keep this note
  "title": "demo",
  "mcp": { "servers": { "local": { "type": "local", "command": ["node", "old"], "environment": { "TOKEN": "opaque" } }, "remote": { "type": "remote", "url": "https://example.test/mcp" } } }
}`;
    const changed = updateOpenCodeMcp(source, { name: 'local', type: 'local', command: ['node', 'new'], disabled: true }, 'local');
    const server = (parseOpenCodeConfig(changed).mcp as Record<string, any>).servers.local;
    assert.deepEqual(server.command, ['node', 'new']);
    assert.deepEqual(server.environment, { TOKEN: 'opaque' });
    assert.equal(server.disabled, true);
    assert.match(changed, /\/\/ Keep this note/);
    const removed = updateOpenCodeMcp(changed, null, 'local');
    const servers = (parseOpenCodeConfig(removed).mcp as Record<string, any>).servers;
    assert.equal(servers.local, undefined);
    assert.equal(servers.remote.url, 'https://example.test/mcp');
    assert.throws(() => updateOpenCodeMcp('{}', { name: 'bad name', type: 'local', command: ['node'] }), /name-invalid/);
    assert.throws(() => updateOpenCodeMcp('{}', { name: 'bad', type: 'remote', url: 'invalid' }), /url-invalid/);
  });

  it('removes empty MCP containers after removing the final server', () => {
    const removed = updateOpenCodeMcp('{"mcp":{"servers":{"only":{"type":"local","command":["node"]}}}}', null, 'only');
    assert.equal(parseOpenCodeConfig(removed).mcp, undefined);
  });
});

describe('OpenCode plugin config entries', () => {
  it('lists, adds, updates, disables, and removes configured plugin references only', () => {
    const source = `{
  // Do not reformat this config
  "plugins": ["acme/one", { "package": "acme/two", "options": { "mode": "strict" } }],
  "theme": "dark"
}`;
    assert.deepEqual(listOpenCodePlugins(source).map((plugin) => [plugin.id, plugin.disabled]), [['acme/one', false], ['acme/two', false]]);
    const disabled = setOpenCodePluginEnabled(source, 'acme/one', false);
    assert.equal(listOpenCodePlugins(disabled)[0].disabled, true);
    assert.match(disabled, /\/\/ Do not reformat this config/);
    const added = updateOpenCodePlugin(disabled, 'acme/three');
    assert.ok(listOpenCodePlugins(added).some((plugin) => plugin.id === 'acme/three'));
    const changed = updateOpenCodePlugin(added, { package: 'acme/two', options: { mode: 'relaxed' } }, 'acme/two');
    assert.deepEqual((listOpenCodePlugins(changed)[1].configEntry as Record<string, unknown>).options, { mode: 'relaxed' });
    const removed = updateOpenCodePlugin(changed, null, 'acme/one');
    assert.equal(listOpenCodePlugins(removed).some((plugin) => plugin.id === 'acme/one'), false);
    assert.equal(parseOpenCodeConfig(removed).theme, 'dark');
    assert.throws(() => setOpenCodePluginEnabled(source, 'acme/two', false), /object-toggle-unsupported/);
  });
});

describe('OpenCode custom roles and commands', () => {
  it('serializes a safe official agent Markdown file and parses it back', () => {
    const content = serializeOpenCodeAgent({ name: 'reviewer', description: 'Checks "carefully"', mode: 'subagent', model: 'openai/gpt-5', instructions: 'Review the changed files.' });
    assert.match(content, /^---\ndescription: "Checks \\\"carefully\\\""\nmode: subagent/);
    assert.deepEqual(parseOpenCodeAgent(content), { name: '', description: 'Checks "carefully"', instructions: 'Review the changed files.', mode: 'subagent', model: 'openai/gpt-5' });
    assert.throws(() => serializeOpenCodeAgent({ name: '../escape', description: 'desc', instructions: 'body' }), /name-invalid/);
    assert.throws(() => serializeOpenCodeAgent({ name: 'x', description: '', instructions: 'body' }), /description-required/);
  });

  it('lists project/user agent and command markdown without conflating scope', () => {
    const agent = serializeOpenCodeAgent({ name: 'helper', description: 'A scoped role', instructions: 'Do one task.' });
    assert.equal(listOpenCodeAgentFiles([{ path: '/project/.opencode/agents/helper.md', text: agent }], 'project')[0].name, 'helper');
    assert.equal(listOpenCodeAgentFiles([{ path: '/project/.opencode/agents/helper.md', text: agent }], 'project')[0].scope, 'project');
    const command = parseOpenCodeCommand('---\ndescription: "Ship safely"\nagent: reviewer\n---\n\nRelease {{version}}');
    assert.deepEqual(command, { description: 'Ship safely', agent: 'reviewer', template: 'Release {{version}}' });
    assert.equal(listOpenCodeCommandFiles([{ path: '/home/.config/opencode/command/release.md', text: 'Say {{version}}' }], 'user')[0].scope, 'user');
  });

  it('does not claim a standalone OpenCode hooks file format', () => {
    assert.equal(OPENCODE_HOOK_SUPPORT, 'plugin-api-only');
  });
});
