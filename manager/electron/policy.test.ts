// Policy tests: path-based allowlist from a real scan shape.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildPolicy, checkEdit, checkCreate, checkDelete } from './policy.js';

const fakeScan = {
  files: [
    { kind: 'settings', path: 'C:\\U\\.claude\\settings.json', scope: 'user', status: { exists: true } },
    { kind: 'context', path: 'C:\\U\\.claude\\CLAUDE.md', scope: 'user', status: { exists: true } },
    { kind: 'context', path: 'C:\\U\\.claude\\AGENTS.md', scope: 'user', status: { exists: false } },
    { kind: 'auth', path: 'C:\\U\\.claude\\.credentials.json', scope: 'user', status: { exists: true } },
    { kind: 'dir', path: 'C:\\U\\.claude\\projects', scope: 'user', status: { exists: true } },
  ],
  projects: [
    { files: [{ kind: 'settings', path: 'C:\\P\\.claude\\settings.json', scope: 'project', status: { exists: true } }] },
  ],
};

describe('buildPolicy', () => {
  it('includes only editable kinds with exact paths', () => {
    const p = buildPolicy(fakeScan);
    assert.ok(p.files.has('C:\\U\\.claude\\settings.json'));
    assert.ok(p.files.has('C:\\U\\.claude\\CLAUDE.md'));
    assert.ok(!p.files.has('C:\\U\\.claude\\.credentials.json'));
    assert.ok(!p.files.has('C:\\U\\.claude\\projects'));
    assert.ok(p.files.has('C:\\P\\.claude\\settings.json'));
  });
  it('checkEdit allows exact discovered paths only', () => {
    const p = buildPolicy(fakeScan);
    assert.equal(checkEdit('C:\\U\\.claude\\settings.json', p).ok, true);
    assert.equal(checkEdit('C:\\U\\.claude\\other.json', p).ok, false);
    assert.equal(checkEdit('C:\\U\\.claude\\settings.json ', p).ok, false);
  });
  it('checkCreate allows exact missing official files only', () => {
    const p = buildPolicy(fakeScan);
    assert.equal(checkCreate('C:\\U\\.claude\\AGENTS.md', p).ok, true);
    assert.equal(checkCreate('C:\\U\\.claude\\NEW.md', p).ok, false);
    assert.equal(checkCreate('C:\\U\\evil.md', p).ok, false);
  });
  it('allows backup-first deletion only for discovered Markdown/TOML harness items', () => {
    const p = buildPolicy(fakeScan);
    assert.equal(checkDelete('C:\\U\\.claude\\CLAUDE.md', p).ok, true);
    assert.equal(checkDelete('C:\\U\\.claude\\settings.json', p).ok, false);
    assert.equal(checkDelete('C:\\U\\.claude\\missing.md', p).ok, false);
  });
  it('allows restoring individual memory topics but protects the provider index from deletion', () => {
    const p = buildPolicy({
      files: [
        { kind: 'memory', path: 'C:\\U\\.claude\\projects\\project\\memory\\MEMORY.md', scope: 'user', status: { exists: true } },
        { kind: 'memory', path: 'C:\\U\\.claude\\projects\\project\\memory\\topic.md', scope: 'user', status: { exists: true } },
      ],
      projects: [],
    });
    assert.equal(checkDelete('C:\\U\\.claude\\projects\\project\\memory\\topic.md', p).ok, true);
    assert.equal(checkDelete('C:\\U\\.claude\\projects\\project\\memory\\MEMORY.md', p).ok, false);
    assert.equal(checkCreate('C:\\U\\.claude\\projects\\project\\memory\\topic.md', p).ok, true);
    assert.equal(checkCreate('C:\\U\\.claude\\projects\\project\\memory\\MEMORY.md', p).ok, false);
    assert.equal(checkCreate('C:\\U\\.claude\\projects\\other\\memory\\topic.md', p).ok, false);
  });
  it('includes discovered children paths', () => {
    const withKids = {
      files: [{ kind: 'skills', path: 'C:\\U\\.claude\\skills', scope: 'user', status: { exists: false }, children: [{ kind: 'skills', path: 'C:\\U\\.claude\\skills\\a\\SKILL.md', scope: 'user', status: { exists: true } }] }],
      projects: [],
    };
    const p = buildPolicy(withKids);
    assert.equal(checkEdit('C:\\U\\.claude\\skills\\a\\SKILL.md', p).ok, true);
    assert.equal(checkEdit('C:\\U\\.claude\\skills\\b\\SKILL.md', p).ok, false);
    assert.equal(checkCreate('C:\\U\\.claude\\skills\\b\\SKILL.md', p).ok, true);
    assert.equal(checkCreate('C:\\U\\.claude\\skills\\nested\\b\\SKILL.md', p).ok, false);
  });
  it('allows restoring a deleted Codex agent TOML only under a discovered agent root', () => {
    const p = buildPolicy({
      files: [{ kind: 'agents', path: 'C:\\U\\.codex\\agents', scope: 'user', status: { exists: true } }],
      projects: [],
    });
    assert.equal(checkCreate('C:\\U\\.codex\\agents\\reviewer.toml', p).ok, true);
    assert.equal(checkCreate('C:\\U\\.codex\\other\\reviewer.toml', p).ok, false);
  });
  it('allows editing and creating only discovered project MCP config files', () => {
    const p = buildPolicy({
      files: [],
      projects: [{ files: [
        { kind: 'tools', path: 'C:\\P\\.mcp.json', scope: 'project', status: { exists: false } },
        { kind: 'tools', path: 'C:\\Q\\.mcp.json', scope: 'project', status: { exists: true } },
      ] }],
    });
    assert.equal(checkCreate('C:\\P\\.mcp.json', p).ok, true);
    assert.equal(checkEdit('C:\\Q\\.mcp.json', p).ok, true);
    assert.equal(checkCreate('C:\\P\\other.json', p).ok, false);
    assert.equal(checkEdit('C:\\Q\\not-discovered.json', p).ok, false);
  });
});
