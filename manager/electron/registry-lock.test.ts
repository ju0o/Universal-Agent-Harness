import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, utimesSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { acquireRegistryLock, withRegistryLock } from './registry-lock.js';

describe('registry advisory lock', () => {
  it('grants one writer, reports busy for the second, and releases', () => {
    const root = mkdtempSync(join(tmpdir(), 'uah-lock-'));
    mkdirSync(join(root, 'Registry'));
    try {
      const a = acquireRegistryLock(root);
      assert.ok(a.ok);
      if (!a.ok) return;
      const b = acquireRegistryLock(root);
      assert.equal(b.ok, false);
      if (!b.ok) assert.equal(b.error, 'registry-busy');
      a.release();
      const c = acquireRegistryLock(root);
      assert.ok(c.ok);
      if (c.ok) c.release();
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  it('reclaims a stale lock and runs a critical section', () => {
    const root = mkdtempSync(join(tmpdir(), 'uah-lock-'));
    mkdirSync(join(root, 'Registry'));
    try {
      const lock = join(root, 'Registry', '.lock');
      writeFileSync(lock, '{}');
      const old = new Date(Date.now() - 15 * 60_000);
      utimesSync(lock, old, old);
      const r = withRegistryLock(root, () => 42);
      assert.ok(r.ok);
      if (r.ok) assert.equal(r.value, 42);
      assert.equal(existsSync(lock), false);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  it('does not delete a newer lock after losing its lease', () => {
    const root = mkdtempSync(join(tmpdir(), 'uah-lock-'));
    mkdirSync(join(root, 'Registry'));
    const lockFile = join(root, 'Registry', '.lock');
    try {
      const a = acquireRegistryLock(root);
      assert.ok(a.ok);
      if (!a.ok) return;
      const old = new Date(Date.now() - 2 * 60_000);
      utimesSync(lockFile, old, old);
      const b = acquireRegistryLock(root);
      assert.ok(b.ok, 'stale lock should be reclaimed');
      if (!b.ok) return;
      a.release();
      assert.equal(existsSync(lockFile), true, 'old holder must not delete the new lock');
      b.release();
      assert.equal(existsSync(lockFile), false);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
});
