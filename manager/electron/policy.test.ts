// Policy tests: path-based allowlist from a real scan shape.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildPolicy, checkEdit, checkCreate } from './policy.js';

const fakeScan = {
  files: [
    { kind: 'settings', path: 'C:\\U\\.claude\\settings.json' },
    { kind: 'memory', path: 'C:\\U\\.claude\\CLAUDE.md' },
    { kind: 'auth', path: 'C:\\U\\.claude\\.credentials.json' },
    { kind: 'dir', path: 'C:\\U\\.claude\\projects' },
  ],
  projects: [
    { files: [{ kind: 'settings', path: 'C:\\P\\.claude\\settings.json' }] },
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
  it('checkCreate allows discovered config dirs only', () => {
    const p = buildPolicy(fakeScan);
    assert.equal(checkCreate('C:\\U\\.claude\\NEW.md', p).ok, true);
    assert.equal(checkCreate('C:\\U\\evil.md', p).ok, false);
  });
  it('includes discovered children paths', () => {
    const withKids = {
      files: [{ kind: 'skills', path: 'C:\\U\\.claude\\skills', children: [{ kind: 'skills', path: 'C:\\U\\.claude\\skills\\a\\SKILL.md' }] }],
      projects: [],
    };
    const p = buildPolicy(withKids);
    assert.equal(checkEdit('C:\\U\\.claude\\skills\\a\\SKILL.md', p).ok, true);
    assert.equal(checkEdit('C:\\U\\.claude\\skills\\b\\SKILL.md', p).ok, false);
  });
});
