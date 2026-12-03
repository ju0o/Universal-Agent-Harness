import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildLaunchPlan } from './workspace-launch.js';

describe('native launch plan (explicit, no spawn)', () => {
  it('builds a terminal plan that opens the project folder', () => {
    const r = buildLaunchPlan({ mode: 'terminal', cwd: 'F:\\Development\\Projects\\x', platform: 'win32' });
    assert.ok(r.ok);
    if (r.ok) {
      assert.equal(r.plan.provider, null);
      assert.match(r.plan.args.join(' '), /Set-Location/);
      assert.match(r.plan.args.join(' '), /Projects/);
    }
  });

  it('builds provider plans and validates the provider set', () => {
    for (const provider of ['claude', 'codex', 'opencode'] as const) {
      const r = buildLaunchPlan({ mode: 'provider', provider, cwd: '/proj', platform: 'linux' });
      assert.ok(r.ok, provider);
      if (r.ok) assert.equal(r.plan.provider, provider);
    }
    assert.equal(buildLaunchPlan({ mode: 'provider', provider: 'nope', cwd: '/p', platform: 'linux' }).ok, false);
    assert.equal(buildLaunchPlan({ mode: 'bogus', cwd: '/p', platform: 'linux' }).ok, false);
    assert.equal(buildLaunchPlan({ mode: 'terminal', cwd: '', platform: 'linux' }).ok, false);
  });

  it('only attaches CODEX_HOME for the codex provider', () => {
    const codex = buildLaunchPlan({ mode: 'provider', provider: 'codex', codexHome: 'F:\\codex1', cwd: 'F:\\p', platform: 'win32' });
    assert.ok(codex.ok);
    if (codex.ok) assert.equal(codex.plan.env.CODEX_HOME, 'F:\\codex1');
    const claude = buildLaunchPlan({ mode: 'provider', provider: 'claude', cwd: 'F:\\p', platform: 'win32' });
    assert.ok(claude.ok);
    if (claude.ok) assert.deepEqual(claude.plan.env, {});
    assert.equal(buildLaunchPlan({ mode: 'provider', provider: 'claude', codexHome: 'F:\\codex1', cwd: 'F:\\p', platform: 'win32' }).ok, false);
  });
});

describe('stabilization regressions', () => {
  it('reports asynchronous spawn failure instead of success', async () => {
    const { mkdtempSync, rmSync } = await import('node:fs');
    const { join } = await import('node:path');
    const { tmpdir } = await import('node:os');
    const { runLaunchPlan } = await import('./workspace-launch.js');
    const dir = mkdtempSync(join(tmpdir(), 'uah-launch-'));
    try {
      const r = await runLaunchPlan({ mode: 'terminal', provider: null, cwd: dir, shell: 'posix', command: join(dir, 'does-not-exist'), args: [], env: {}, note: '' });
      assert.equal(r.ok, false);
      assert.ok(r.error && r.error.length > 0);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});
