import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { discoverCodexProfiles, readCodexProfileRegistry, registerCodexProfile, unregisterCodexProfile } from './profiles.js';

const root = mkdtempSync(join(tmpdir(), 'hm-codex-profiles-'));
after(() => rmSync(root, { recursive: true, force: true }));

describe('Codex profile discovery and registration', () => {
  it('finds the default, active CODEX_HOME, and direct .codex profile directories only', () => {
    const home = join(root, 'user');
    mkdirSync(join(home, '.codex'), { recursive: true });
    mkdirSync(join(home, '.codex-work'), { recursive: true });
    mkdirSync(join(home, '.other', '.codex-hidden'), { recursive: true });
    const profiles = discoverCodexProfiles({ home, platform: process.platform, env: { CODEX_HOME: join(root, 'active') } });
    assert.equal(profiles[0].path, join(root, 'active'));
    assert.ok(profiles.some((p) => p.path === join(home, '.codex') && p.source === 'default'));
    assert.ok(profiles.some((p) => p.path === join(home, '.codex-work')));
    assert.ok(!profiles.some((p) => p.path.endsWith('.codex-hidden')));
  });

  it('registers a directory in an atomic local metadata file without reading auth contents', () => {
    const home = join(root, 'registered-home');
    mkdirSync(home, { recursive: true });
    writeFileSync(join(home, 'auth.json'), '');
    const registry = join(root, 'app-data', 'codex-profiles.json');
    const records = registerCodexProfile(registry, home, process.platform, 'Work profile');
    assert.deepEqual(readCodexProfileRegistry(registry), records);
    const renamed = registerCodexProfile(registry, home, process.platform, 'Work profile renamed');
    assert.equal(renamed.length, 1);
    assert.equal(readCodexProfileRegistry(registry)[0].name, 'Work profile renamed');
    const item = discoverCodexProfiles({ home: root, platform: process.platform, registered: records }).find((p) => p.path === home);
    assert.equal(item?.name, 'Work profile');
    assert.equal(item?.registered, true);
    assert.equal(item?.authFilePresent, true);
    const next = unregisterCodexProfile(registry, item!.id, process.platform);
    assert.deepEqual(next, []);
  });

  it('rejects missing profile directories without creating them', () => {
    assert.throws(() => registerCodexProfile(join(root, 'registry.json'), join(root, 'absent'), process.platform), /not-directory/);
  });
});
