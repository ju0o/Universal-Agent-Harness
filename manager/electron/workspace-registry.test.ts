import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseRegistry, toNativePath, isPosixInternalPath, filterProjects,
  buildRegisterEntry, applyRegister, applyPlannedPath,
} from './workspace-registry.js';

const raw = {
  generated_at: '2026-12-01T00:00:00.000Z',
  host: 'fixture-host',
  standard_root: '/fixture',
  projects: [
    { id: 'alpha', name: 'Alpha', status: 'ACTIVE', protected: false, reason: '', origin: 'https://example.test/alpha', planned_path: '/fixture/Projects/alpha', primary: { path: '/mnt/f/Development/Projects/alpha', branch: 'main' }, counts: { checkouts: 1, worktrees: 2, dirty_paths: 0, unpushed_paths: 0 }, checkouts: [{ path: '/mnt/f/Development/Projects/alpha', branch: 'main' }], worktrees: [{ path: '/mnt/f/Development/Worktrees/alpha/t1', branch: 'feat', dirty: 0, ahead: 0, upstream: 'origin/feat', ok: true }] },
    { id: 'beta', name: 'Beta', status: 'PROTECTED', protected: true, reason: '보호', origin: null, planned_path: null, primary: { path: '/home/uah/src/beta' }, counts: { checkouts: 1, worktrees: 0, dirty_paths: 0, unpushed_paths: 0 }, checkouts: [], worktrees: [] },
    { id: 'gamma', name: 'Gamma', status: 'RECOVER', protected: false, reason: 'dirty', origin: 'https://example.test/gamma', planned_path: '/fixture/Projects/gamma', primary: { path: 'F:\\Development\\Projects\\gamma' }, counts: { checkouts: 1, worktrees: 1, dirty_paths: 3, unpushed_paths: 1 }, checkouts: [], worktrees: [] },
  ],
};

describe('workspace registry parsing', () => {
  it('parses projects, computes summary, and normalizes fields', () => {
    const r = parseRegistry(raw);
    assert.ok(r.ok);
    if (!r.ok) return;
    assert.equal(r.data.projectList.length, 3);
    assert.equal(r.data.summary.projects, 3);
    assert.equal(r.data.summary.protected, 1);
    assert.equal(r.data.summary.byStatus.PROTECTED, 1);
    assert.equal(r.data.summary.checkouts, 3);
    assert.equal(r.data.summary.worktrees, 3);
    assert.equal(r.data.host, 'fixture-host');
    const alpha = r.data.projectList.find((p) => p.id === 'alpha');
    assert.equal(alpha?.counts.worktrees, 2);
    assert.equal(alpha?.worktrees[0].upstream, 'origin/feat');
  });

  it('rejects malformed registries without throwing', () => {
    assert.equal(parseRegistry(null).ok, false);
    assert.equal(parseRegistry([]).ok, false);
    assert.equal(parseRegistry({}).ok, false);
    const bad = parseRegistry({ projects: [null, 42, { name: 'OnlyName' }] });
    assert.ok(bad.ok);
    if (bad.ok) assert.equal(bad.data.projectList.length, 1);
  });
});

describe('path conversion matches ws.py to_native', () => {
  it('converts /mnt/<letter> to Windows and back', () => {
    assert.equal(toNativePath('/mnt/f/Development/Projects/x', true), 'F:\\Development\\Projects\\x');
    assert.equal(toNativePath('F:/Development/Projects/x', false), '/mnt/f/Development/Projects/x');
  });
  it('keeps WSL-internal POSIX paths on Windows', () => {
    assert.equal(toNativePath('/home/uah/src/x', true), '/home/uah/src/x');
    assert.equal(toNativePath('/mnt/wsl/x', true), '/mnt/wsl/x');
  });
  it('detects POSIX-internal paths that Windows cannot open directly', () => {
    assert.equal(isPosixInternalPath('/home/uah/x'), true);
    assert.equal(isPosixInternalPath('/mnt/f/x'), false);
    assert.equal(isPosixInternalPath('F:\\x'), false);
  });
});

describe('project filtering/search', () => {
  const parsed = parseRegistry(raw);
  const projects = parsed.ok ? parsed.data.projectList : [];
  it('filters by status, protected, and query', () => {
    assert.equal(filterProjects(projects, { status: 'PROTECTED' }).length, 1);
    assert.equal(filterProjects(projects, { protectedOnly: true }).length, 1);
    assert.equal(filterProjects(projects, { query: 'gamma' }).length, 1);
    assert.equal(filterProjects(projects, { query: 'example.test' }).length, 2);
    assert.equal(filterProjects(projects, { query: 'nothing-here' }).length, 0);
  });
});

describe('register and metadata-only path change', () => {
  it('builds a valid entry and rejects missing fields', () => {
    const ok = buildRegisterEntry({ id: 'delta', path: 'F:\\Development\\Projects\\delta' });
    assert.ok(ok.ok);
    if (ok.ok) { assert.equal(ok.entry.status, 'REVIEW'); assert.equal(ok.entry.primary?.path, 'F:\\Development\\Projects\\delta'); }
    assert.equal(buildRegisterEntry({ id: '', path: 'x' }).ok, false);
    assert.equal(buildRegisterEntry({ id: 'x', path: '' }).ok, false);
  });

  it('appends to the same registry and refuses duplicates', () => {
    const built = buildRegisterEntry({ id: 'delta', name: 'Delta', path: '/fixture/Projects/delta' });
    assert.ok(built.ok);
    if (!built.ok) return;
    const applied = applyRegister(raw, built.entry);
    assert.ok(applied.ok);
    if (applied.ok) {
      const list = applied.data.projects as unknown[];
      assert.equal(list.length, 4);
      assert.notEqual(applied.data, raw);
      assert.equal(applyRegister(applied.data, built.entry).ok, false, 'duplicate id must be refused');
    }
  });

  it('changes only planned_path metadata for an existing project', () => {
    const changed = applyPlannedPath(raw, 'gamma', '/fixture/Projects/gamma-moved');
    assert.ok(changed.ok);
    if (changed.ok) {
      const list = changed.data.projects as Record<string, unknown>[];
      const gamma = list.find((p) => p.id === 'gamma') as Record<string, unknown>;
      assert.equal(gamma.planned_path, '/fixture/Projects/gamma-moved');
      assert.equal(gamma.path_migrated, false);
      const alpha = list.find((p) => p.id === 'alpha') as Record<string, unknown>;
      assert.equal(alpha.planned_path, '/fixture/Projects/alpha'); // untouched
    }
    assert.equal(applyPlannedPath(raw, 'missing', '/x').ok, false);
    assert.equal(applyPlannedPath(raw, 'gamma', '').ok, false);
  });
});

describe('stabilization regressions', () => {
  it('preserves UNC paths and does not treat them as WSL-internal', () => {
    assert.equal(toNativePath('//wsl$/Ubuntu/home/uah', true), '\\\\wsl$\\Ubuntu\\home\\uah');
    assert.equal(isPosixInternalPath('//wsl$/Ubuntu/home/uah'), false);
  });
  it('writes the CLI protected summary key too', async () => {
    const { computeSummary } = await import('./workspace-registry.js');
    const summary = computeSummary([{ status: 'ACTIVE', protected: true }, { status: 'ACTIVE', protected: false }], {});
    assert.equal(summary.protected, 1);
    assert.equal(summary.protected_projects, 1);
  });
});
