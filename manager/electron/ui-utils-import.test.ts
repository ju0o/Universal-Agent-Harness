// Tests for display helpers: redaction never leaks, diff stays ordered.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { redactSecrets, lineDiff, maskSecretsInText, settingHelp, parseSkillMd, parseAgentFrontmatter, slugifyProjectDir, matchMemoryStore, setJsonKey, addPermissionRule, removePermissionRule, analyzeSettings, setSkillInvocationDisabled, updateClaudeCommandHook, updateClaudeProjectMcp, updateOpenCodeMcp, codexAgentToml } from '../src/ui-utils.js';

describe('redactSecrets', () => {
  it('masks secret keys recursively, keeps the rest', () => {
    const out = redactSecrets({ model: 'x', apiKey: 'sk-1', nested: { authToken: 't', ok: 1 }, list: [{ password: 'p' }] }) as Record<string, unknown>;
    assert.equal(out.model, 'x');
    assert.equal(out.apiKey, '***');
    assert.deepEqual(out.nested, { authToken: '***', ok: 1 });
    assert.deepEqual(out.list, [{ password: '***' }]);
  });
  it('does not mask lookalikes', () => {
    const out = redactSecrets({ author: 'kim', authenticate: true }) as Record<string, unknown>;
    assert.equal(out.author, 'kim');
    assert.equal(out.authenticate, true);
  });
});

describe('lineDiff', () => {
  it('shows prefix, changes in order, suffix', () => {
    const d = lineDiff('a\nb\nc', 'a\nB\nc');
    assert.deepEqual(d.map((x) => x.type), ['same', 'del', 'add', 'same']);
    assert.equal(d[1].text, 'b');
    assert.equal(d[2].text, 'B');
  });
  it('reports no-change and caps huge files', () => {
    assert.deepEqual(lineDiff('x', 'x').map((x) => x.type), ['same']);
    const big = Array(3000).fill('l').join('\n');
    assert.ok(lineDiff(big, big + '\n').length === 1);
  });
});

describe('maskSecretsInText and settingHelp', () => {
  it('masks token-like fragments in free text', () => {
    assert.ok(maskSecretsInText('run with --token abc123XYZ').includes('***'));
    assert.ok(!maskSecretsInText('run with --token abc123XYZ').includes('abc123XYZ'));
    assert.equal(maskSecretsInText('plain command ls -la'), 'plain command ls -la');
  });
  it('explains known settings, defers unknown ones', () => {
    assert.ok(settingHelp('model').includes('AI 모델'));
    assert.ok(settingHelp('nope-xyz').includes('고급 설정'));
  });
  it('moved parser still works from shared module', () => {
    assert.equal(parseSkillMd('---\nname: n\ndescription: d\n---\nx').name, 'n');
  });
  it('parses agent frontmatter fields', () => {
    const fm = parseAgentFrontmatter('---\nname: w\ntools: Read, Bash\nmodel: opus\n---\nbody');
    assert.equal(fm.name, 'w');
    assert.equal(fm.tools, 'Read, Bash');
    assert.equal(fm.model, 'opus');
    assert.deepEqual(parseAgentFrontmatter('no frontmatter'), {});
  });
  it('toggles supported Skill auto-invocation without changing the body', () => {
    const source = '---\nname: deploy\ndescription: Deploy safely\n---\n\nBody stays.';
    const disabled = setSkillInvocationDisabled(source, true)!;
    assert.match(disabled, /disable-model-invocation: true/);
    assert.ok(disabled.endsWith('\n\nBody stays.'));
    const enabled = setSkillInvocationDisabled(disabled, false)!;
    assert.match(enabled, /disable-model-invocation: false/);
    assert.equal(setSkillInvocationDisabled('no frontmatter', true), null);
  });
  it('adds, edits, and removes one Claude command hook while preserving neighbors', () => {
    const base = JSON.stringify({ model: 'sonnet', hooks: { PostToolUse: [{ matcher: 'Write', hooks: [{ type: 'command', command: 'lint' }, { type: 'command', command: 'notify' }] }] } });
    const edited = JSON.parse(updateClaudeCommandHook(base, { event: 'PreToolUse', matcher: 'Bash', command: 'guard', timeout: 30, source: { event: 'PostToolUse', ruleIndex: 0, hookIndex: 0 } }));
    assert.equal(edited.model, 'sonnet');
    assert.equal(edited.hooks.PostToolUse[0].hooks[0].command, 'notify');
    assert.equal(edited.hooks.PreToolUse[0].matcher, 'Bash');
    assert.equal(edited.hooks.PreToolUse[0].hooks[0].timeout, 30);
    const removed = JSON.parse(updateClaudeCommandHook(JSON.stringify(edited), null, { event: 'PreToolUse', ruleIndex: 0, hookIndex: 0 }));
    assert.equal(removed.hooks.PreToolUse, undefined);
    assert.equal(removed.hooks.PostToolUse[0].hooks[0].command, 'notify');
  });
  it('updates only one Claude project MCP server and preserves opaque fields', () => {
    const base = JSON.stringify({ custom: true, mcpServers: { docs: { command: 'npx', args: ['old'], env: { TOKEN: 'keep-private' } }, other: { type: 'http', url: 'https://example.test/mcp' } } });
    const changed = JSON.parse(updateClaudeProjectMcp(base, { name: 'docs', transport: 'stdio', command: 'node' }, 'docs'));
    assert.equal(changed.custom, true);
    assert.equal(changed.mcpServers.docs.command, 'node');
    assert.deepEqual(changed.mcpServers.docs.args, ['old']);
    assert.deepEqual(changed.mcpServers.docs.env, { TOKEN: 'keep-private' });
    assert.equal(changed.mcpServers.other.url, 'https://example.test/mcp');
    const removed = JSON.parse(updateClaudeProjectMcp(JSON.stringify(changed), null, 'docs'));
    assert.equal(removed.mcpServers.docs, undefined);
    assert.equal(removed.mcpServers.other.url, 'https://example.test/mcp');
    assert.throws(() => updateClaudeProjectMcp('{}', { name: 'bad name', transport: 'stdio', command: 'npx' }), /mcp-name-invalid/);
    assert.throws(() => updateClaudeProjectMcp('{}', { name: 'docs', transport: 'http', url: 'not-a-url' }), /mcp-http-url-required/);
  });
});

describe('Codex custom agent creation', () => {
  it('writes required official TOML fields with escaped strings', () => {
    const toml = codexAgentToml('code_reviewer', 'Review "carefully"', 'Line one\nLine two');
    assert.match(toml, /^name = "code_reviewer"/);
    assert.match(toml, /description = "Review \\"carefully\\""/);
    assert.match(toml, /developer_instructions = "Line one\\nLine two"/);
    assert.throws(() => codexAgentToml('invalid name', 'desc', 'instructions'), /agent-name-invalid/);
    assert.throws(() => codexAgentToml('valid', '', 'instructions'), /agent-description-required/);
  });
});

describe('OpenCode MCP config helper', () => {
  it('updates one official server while preserving the rest of JSON configuration', () => {
    const input = JSON.stringify({ theme: 'dark', mcp: { other: true, servers: { local: { type: 'local', command: ['node', 'old'], environment: { TOKEN: 'secret' } }, remote: { type: 'remote', url: 'https://example.test/mcp' } } } });
    const changed = JSON.parse(updateOpenCodeMcp(input, { name: 'local', transport: 'local', command: ['node', 'new'], disabled: true }, 'local'));
    assert.equal(changed.theme, 'dark');
    assert.equal(changed.mcp.other, true);
    assert.deepEqual(changed.mcp.servers.local.command, ['node', 'new']);
    assert.deepEqual(changed.mcp.servers.local.environment, { TOKEN: 'secret' });
    assert.equal(changed.mcp.servers.local.disabled, true);
    assert.equal(changed.mcp.servers.remote.url, 'https://example.test/mcp');
    const removed = JSON.parse(updateOpenCodeMcp(JSON.stringify(changed), null, 'local'));
    assert.equal(removed.mcp.servers.local, undefined);
    assert.throws(() => updateOpenCodeMcp('{}', { name: 'invalid name', transport: 'local', command: ['node'] }), /mcp-name-invalid/);
    assert.throws(() => updateOpenCodeMcp('{}', { name: 'bad', transport: 'remote', url: 'bad-url' }), /mcp-http-url-required/);
  });
});

describe('settings merge helpers preserve unknown fields', () => {
  const base = JSON.stringify({ model: 'sonnet', custom: { keep: 1 }, permissions: { allow: ['a'], deny: [] } });
  it('setJsonKey replaces one key only', () => {
    const out = JSON.parse(setJsonKey(base, 'model', 'opus'));
    assert.equal(out.model, 'opus');
    assert.deepEqual(out.custom, { keep: 1 });
    assert.deepEqual(out.permissions.allow, ['a']);
  });
  it('add/remove permission rules round-trip', () => {
    const added = JSON.parse(addPermissionRule(base, 'allow', 'Bash(npm test)'));
    assert.ok((added.permissions.allow as string[]).includes('Bash(npm test)'));
    assert.ok((added.permissions.allow as string[]).includes('a'));
    const added2 = JSON.parse(addPermissionRule(base, 'allow', 'a'));
    assert.equal((added2.permissions.allow as string[]).length, 1);
    const removed = JSON.parse(removePermissionRule(JSON.stringify(added), 'allow', 'a'));
    assert.deepEqual(removed.permissions.allow, ['Bash(npm test)']);
    assert.equal(removed.model, 'sonnet');
  });
});

describe('memory slug mapping (shared helper)', () => {
  it('does not collapse separators and matches real slugs', () => {
    assert.equal(slugifyProjectDir('C:\\Users\\user'), 'C--Users-user');
    const stores = [{ project: 'C--Users-user', dir: 'd', index: [], topics: [] }, { project: 'X', dir: 'e', index: [], topics: [] }];
    assert.equal(matchMemoryStore(stores, 'C:\\Users\\user')?.project, 'C--Users-user');
    assert.equal(matchMemoryStore(stores, 'C:\\Other'), null);
  });
});

describe('settings precedence analysis', () => {
  it('applies managed > local > project > user, merges permission lists', () => {
    const rows = analyzeSettings([
      { scope: 'user', exists: true, jsonOk: true, values: { model: 'sonnet', theme: 'dark', permissions: { allow: ['A'], deny: [] } } },
      { scope: 'project', exists: true, jsonOk: true, values: { model: 'opus', permissions: { allow: ['B'] } } },
      { scope: 'local', exists: false, jsonOk: false, values: null },
      { scope: 'managed', exists: false, jsonOk: false, values: null },
    ]);
    const byKey = Object.fromEntries(rows.map((r) => [r.key, r]));
    assert.equal(byKey.model.effective, 'opus');
    assert.equal(byKey.model.effectiveFrom, 'project');
    assert.equal(byKey.model.conflict, true);
    assert.equal(byKey.theme.effective, 'dark');
    assert.deepEqual(byKey['permissions.allow'].effective, ['A', 'B']);
    assert.ok(byKey['permissions.allow'].effectiveFrom.includes('병합'));
  });
  it('whole-value keys take highest without merge', () => {
    const rows = analyzeSettings([
      { scope: 'user', exists: true, jsonOk: true, values: { fallbackModel: 'm1' } },
      { scope: 'project', exists: true, jsonOk: true, values: { fallbackModel: 'm2' } },
    ]);
    const row = rows.find((r) => r.key === 'fallbackModel')!;
    assert.equal(row.effective, 'm2');
    assert.equal(row.conflict, false);
  });
});
