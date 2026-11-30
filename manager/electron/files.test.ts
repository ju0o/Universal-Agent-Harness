// Fixture tests for managed editing. Temp dirs only; real user files untouched.
// Covers: create/edit/verify, malformed-JSON refusal, simultaneous-change
// conflict, forbidden auth/sensitive paths, save failure on bad path,
// restore with content verification.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { readManaged, writeManaged, createManaged, deleteManaged, listBackups, restoreBackup, sha256 } from './files.js';

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'hm-edit-'));
  writeFileSync(join(root, 'settings.json'), JSON.stringify({ a: 1 }));
  writeFileSync(join(root, 'CLAUDE.md'), '# hi\n');
  writeFileSync(join(root, '.credentials.json'), '{"k":"v"}');
  writeFileSync(join(root, '.claude.json'), '{"x":1}');
  return root;
}

describe('create + edit + verify', () => {
  it('edits with backup and hash verification', () => {
    const root = fixture();
    const before = readManaged(join(root, 'settings.json'));
    const res = writeManaged(join(root, 'settings.json'), JSON.stringify({ a: 2 }), before.hash);
    assert.equal(res.hash, sha256(JSON.stringify({ a: 2 })));
    assert.ok(res.backup.endsWith('.json') === false, 'backup path recorded');
    assert.equal(readFileSync(res.backup, 'utf8'), JSON.stringify({ a: 1 }));
    assert.equal(listBackups(join(root, 'settings.json')).length, 1);
    assert.equal(readFileSync(join(root, 'settings.json'), 'utf8'), JSON.stringify({ a: 2 }));
    rmSync(root, { recursive: true, force: true });
  });
  it('creates only known official names', () => {
    const root = fixture();
    mkdirSync(join(root, 'sub'));
    const c = createManaged(join(root, 'sub', 'CLAUDE.md'), '# new\n');
    assert.equal(readFileSync(join(root, 'sub', 'CLAUDE.md'), 'utf8'), '# new\n');
    assert.throws(() => createManaged(join(root, 'sub', 'evil.txt'), 'x'), /create-scope-denied/);
    assert.throws(() => createManaged(join(root, 'sub', 'CLAUDE.md'), '# dup\n'), /already-exists/);
    assert.equal(c.backup, null);
    rmSync(root, { recursive: true, force: true });
  });
});

describe('refusals keep the original intact', () => {
  it('malformed JSON never touches the file', () => {
    const root = fixture();
    const before = readManaged(join(root, 'settings.json'));
    assert.throws(() => writeManaged(join(root, 'settings.json'), '{oops', before.hash), /SyntaxError|Unexpected/);
    assert.equal(readFileSync(join(root, 'settings.json'), 'utf8'), JSON.stringify({ a: 1 }));
    assert.equal(listBackups(join(root, 'settings.json')).length, 0);
    rmSync(root, { recursive: true, force: true });
  });
  it('simultaneous change is refused, not overwritten', () => {
    const root = fixture();
    const stale = readManaged(join(root, 'CLAUDE.md'));
    writeFileSync(join(root, 'CLAUDE.md'), '# external\n');
    assert.throws(() => writeManaged(join(root, 'CLAUDE.md'), '# mine\n', stale.hash), /simultaneous-change/);
    assert.equal(readFileSync(join(root, 'CLAUDE.md'), 'utf8'), '# external\n');
    rmSync(root, { recursive: true, force: true });
  });
  it('auth and sensitive paths are excluded', () => {
    const root = fixture();
    assert.throws(() => readManaged(join(root, '.credentials.json')), /auth-or-sensitive-excluded/);
    assert.throws(() => writeManaged(join(root, '.credentials.json'), '{}', 'x'), /auth-or-sensitive-excluded/);
    assert.throws(() => readManaged(join(root, '.claude.json')), /auth-or-sensitive-excluded/);
    rmSync(root, { recursive: true, force: true });
  });
  it('save to a bad path fails without side effects', () => {
    assert.throws(() => writeManaged(join(tmpdir(), 'hm-nope-dir-xyz', 'settings.json'), '{}', 'x'), /ENOENT/);
  });
});

describe('restore verifies content', () => {
  it('edits then restores to the exact original', () => {
    const root = fixture();
    const orig = readManaged(join(root, 'settings.json'));
    writeManaged(join(root, 'settings.json'), JSON.stringify({ a: 9 }), orig.hash);
    const backups = listBackups(join(root, 'settings.json'));
    assert.equal(backups.length, 1);
    const r = restoreBackup(join(root, 'settings.json'), backups[0]);
    assert.equal(r.hash, orig.hash);
    assert.equal(readFileSync(join(root, 'settings.json'), 'utf8'), JSON.stringify({ a: 1 }));
    rmSync(root, { recursive: true, force: true });
  });
  it('outside-dir and missing backups are refused', () => {
    const root = fixture();
    assert.throws(() => restoreBackup(join(root, 'settings.json'), join(tmpdir(), 'other.json')), /backup-outside-dir|backup-missing/);
    rmSync(root, { recursive: true, force: true });
  });
  it('deletes discovered markdown with a backup and restores a missing target', () => {
    const root = fixture();
    const path = join(root, 'CLAUDE.md');
    const original = readManaged(path);
    const removed = deleteManaged(path, original.hash);
    assert.equal(readFileSync(removed.backup, 'utf8'), '# hi\n');
    assert.deepEqual(listBackups(path), [removed.backup]);
    assert.throws(() => readManaged(path), /ENOENT/);
    const restored = restoreBackup(path, removed.backup, original.hash);
    assert.equal(restored.hash, original.hash);
    assert.equal(readFileSync(path, 'utf8'), '# hi\n');
    rmSync(root, { recursive: true, force: true });
  });
  it('restore with a stale hash is refused (simultaneous change)', () => {
    const root = fixture();
    const orig = readManaged(join(root, 'settings.json'));
    writeManaged(join(root, 'settings.json'), JSON.stringify({ a: 9 }), orig.hash);
    const backups = listBackups(join(root, 'settings.json'));
    writeFileSync(join(root, 'settings.json'), JSON.stringify({ a: 7 }));
    assert.throws(() => restoreBackup(join(root, 'settings.json'), backups[0], orig.hash), /simultaneous-change/);
    assert.equal(readFileSync(join(root, 'settings.json'), 'utf8'), JSON.stringify({ a: 7 }));
    rmSync(root, { recursive: true, force: true });
  });
});

describe('unknown fields are preserved', () => {
  it('round-trips keys the app does not understand', () => {
    const root = fixture();
    const orig = readManaged(join(root, 'settings.json'));
    const withUnknown = JSON.stringify({ a: 1, futureKey: { nested: [1, 2] }, custom: 'x' });
    writeManaged(join(root, 'settings.json'), withUnknown, orig.hash);
    const after = JSON.parse(readFileSync(join(root, 'settings.json'), 'utf8'));
    assert.deepEqual(after, { a: 1, futureKey: { nested: [1, 2] }, custom: 'x' });
    rmSync(root, { recursive: true, force: true });
  });
});
