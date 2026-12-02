// Cross-writer safety for the existing Registry files. The GUI and this app
// take an advisory lock file before writing; the pre-existing ws CLI does NOT
// take this lock, so this prevents concurrent GUI writers and reduces (but does
// not fully eliminate) races with the external CLI. Hash checks still detect
// external edits. This is an honest shared-storage contract, not a claim of
// complete mutual exclusion.
import { existsSync, mkdirSync, openSync, closeSync, statSync, unlinkSync, writeFileSync, utimesSync } from 'node:fs';
import { join } from 'node:path';

const STALE_MS = 10 * 60_000;

export type LockHandle = { ok: true; release: () => void; touch: () => void } | { ok: false; error: 'registry-busy' | 'lock-failed' };

function lockPath(root: string): string { return join(root, 'Registry', '.lock'); }

/** Acquire an exclusive advisory lock. Returns release/touch on success.
 * The stale window is intentionally long (10 min) so a slow but live writer
 * (git worktree remove, process termination) is not reclaimed mid-operation. */
export function acquireRegistryLock(root: string): LockHandle {
  const path = lockPath(root);
  try { mkdirSync(join(root, 'Registry'), { recursive: true }); } catch { /* checked below */ }
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = openSync(path, 'wx');
      try { writeFileSync(fd, JSON.stringify({ pid: process.pid, at: new Date().toISOString() })); } catch { /* ignore */ }
      closeSync(fd);
      const touch = () => { try { const now = new Date(); utimesSync(path, now, now); } catch { /* ignore */ } };
      return { ok: true, release: () => { try { unlinkSync(path); } catch { /* ignore */ } }, touch };
    } catch (e) {
      const err = e as NodeJS.ErrnoException;
      if (err.code !== 'EEXIST') return { ok: false, error: 'lock-failed' };
      try {
        const age = Date.now() - statSync(path).mtimeMs;
        if (age > STALE_MS) { unlinkSync(path); continue; }
      } catch { /* ignore */ }
      return { ok: false, error: 'registry-busy' };
    }
  }
  return { ok: false, error: 'registry-busy' };
}

export function withRegistryLock<T>(root: string, fn: () => T): { ok: true; value: T } | { ok: false; error: string } {
  const lock = acquireRegistryLock(root);
  if (!lock.ok) return { ok: false, error: lock.error };
  try { return { ok: true, value: fn() }; }
  finally { lock.release(); }
}

export function lockExists(root: string): boolean { return existsSync(lockPath(root)); }
