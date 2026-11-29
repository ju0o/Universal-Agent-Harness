// Fixture + real-environment tests for the Claude scanner.
// Fixtures use temp HOME dirs. Real-env test only runs against the actual
// machine and performs zero writes and zero model calls.
import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir, homedir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { scanClaude } from './scan.js';

let emptyHome = '';
let fullHome = '';
let badHome = '';

before(() => {
  emptyHome = mkdtempSync(join(tmpdir(), 'hm-empty-'));
  fullHome = mkdtempSync(join(tmpdir(), 'hm-full-'));
  mkdirSync(join(fullHome, '.claude', 'agents'), { recursive: true });
  mkdirSync(join(fullHome, '.claude', 'skills'), { recursive: true });
  mkdirSync(join(fullHome, '.claude', 'projects'), { recursive: true });
  writeFileSync(join(fullHome, '.claude', 'settings.json'), JSON.stringify({ hooks: {} }));
  writeFileSync(join(fullHome, '.claude', 'CLAUDE.md'), '# memory\n');
  writeFileSync(join(fullHome, '.claude', 'agents', 'a.md'), 'x');
  writeFileSync(join(fullHome, '.claude', 'agents', 'b.md'), 'y');
  writeFileSync(join(fullHome, '.claude', '.credentials.json'), '{"fake":"secret"}');
  badHome = mkdtempSync(join(tmpdir(), 'hm-bad-'));
  mkdirSync(join(badHome, '.claude'), { recursive: true });
  writeFileSync(join(badHome, '.claude', 'settings.json'), '{not json');
  mkdirSync(join(badHome, '.claude', 'settings.local.json.d'), { recursive: true });
});

describe('fixture: empty home', () => {
  it('reports every known file missing, changes nothing', () => {
    const r = scanClaude(emptyHome);
    assert.equal(r.provider, 'claude');
    assert.equal(r.home, emptyHome);
    for (const f of r.files) assert.equal(f.status.exists, false, f.key);
    assert.equal(r.applied, 'unknown');
    assert.equal(typeof r.cli.found, 'boolean');
  });
});

describe('fixture: populated home', () => {
  it('detects settings json-ok, memory, agents count; never reads credentials', () => {
    const r = scanClaude(fullHome);
    const byKey = Object.fromEntries(r.files.map((f) => [f.key, f]));
    const settings = byKey['user-settings'].status;
    assert.equal(settings.exists, true);
    if (settings.exists) assert.equal(settings.parse, 'json-ok');
    assert.equal(byKey['user-claude-md'].status.exists, true);
    const agents = byKey['agents-dir'].status;
    assert.equal(agents.exists, true);
    if (agents.exists) assert.equal(agents.size, 2);
    assert.equal(byKey['skills-dir'].status.exists, true);
    const cred = byKey['credentials'].status;
    assert.equal(cred.exists, true);
    if (cred.exists) {
      assert.equal(cred.readable, false);
      assert.equal(cred.error, 'auth-not-read');
      assert.equal(cred.size, 0);
    }
    assert.ok(!JSON.stringify(r).includes('fake'), 'credential content must never appear');
  });
  it('enumerates children: agent files, skill files, settings sections', () => {
    writeFileSync(join(fullHome, '.claude', 'skills', 's1.md'), 's');
    const r = scanClaude(fullHome);
    const byKey = Object.fromEntries(r.files.map((f) => [f.key, f]));
    const agentKids = byKey['agents-dir'].children ?? [];
    assert.ok(agentKids.some((c) => c.key === 'a.md' && c.kind === 'agents' && c.status.exists));
    const skillKids = byKey['skills-dir'].children ?? [];
    assert.ok(skillKids.some((c) => c.key === 's1.md' && c.kind === 'skills'));
    const secs = (byKey['user-settings'].children ?? []).map((c) => c.section);
    assert.ok(secs.includes('hooks'), `settings sections: ${secs.join(',')}`);
  });
});

describe('fixture: malformed and odd paths', () => {
  it('marks json-error; directory where file expected is not-a-file', () => {
    mkdirSync(join(badHome, '.claude', 'CLAUDE.md'));
    const r = scanClaude(badHome);
    const byKey = Object.fromEntries(r.files.map((f) => [f.key, f]));
    const settings = byKey['user-settings'].status;
    assert.equal(settings.exists, true);
    if (settings.exists) assert.equal(settings.parse, 'json-error');
    const md = byKey['user-claude-md'].status;
    assert.equal(md.exists, true);
    if (md.exists) assert.equal(md.error, 'not-a-file');
  });
  it('missing and non-git project dirs are reported distinctly', () => {
    const plain = mkdtempSync(join(tmpdir(), 'hm-plain-'));
    const r = scanClaude(emptyHome, [join(tmpdir(), 'hm-nope-xyz'), plain]);
    assert.equal(r.projects[0].exists, false);
    assert.equal(r.projects[1].exists, true);
    assert.equal(r.projects[1].isGitWorktree, false);
    assert.equal(r.projects[1].toplevel, null);
    rmSync(plain, { recursive: true, force: true });
  });
  it('real git repo is detected with toplevel', () => {
    const repo = mkdtempSync(join(tmpdir(), 'hm-git-'));
    const init = spawnSync('git', ['init', '-q', repo], { encoding: 'utf8', timeout: 15000, windowsHide: true });
    assert.equal(init.status, 0);
    const r = scanClaude(emptyHome, [repo]);
    assert.equal(r.projects[0].exists, true);
    assert.equal(r.projects[0].isGitWorktree, true);
    assert.ok(r.projects[0].toplevel, 'toplevel expected');
    rmSync(repo, { recursive: true, force: true });
  });
});

describe('real environment (read-only, no writes, no model calls)', () => {
  it('finds installed claude with version on this machine', () => {
    const r = scanClaude(homedir());
    assert.equal(r.cli.found, true);
    assert.ok(r.cli.version && r.cli.version.length > 0, 'version expected');
  });
  it('nonexistent home reports all missing without throwing', () => {
    const r = scanClaude(join(tmpdir(), 'hm-nope-xyz-123'));
    for (const f of r.files) assert.equal(f.status.exists, false, f.key);
    assert.equal(r.projects.length, 0);
  });
});
