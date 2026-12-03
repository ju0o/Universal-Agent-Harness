// Cross-writer safety for the existing Registry files. The GUI takes an
// advisory lock before writing. ws.py uses the same Registry/.lock path with a
// 60s stale window, so both writers share the same exclusion window. A unique
// token ensures a writer that lost its lease can never delete a newer writer's
// lock. Hash checks still detect external edits.
import { existsSync, mkdirSync, openSync, closeSync, statSync, unlinkSync, writeFileSync, utimesSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

const STALE_MS = 60_000;

export type LockHandle = { ok: true; release: () => void; touch: () => void } | { ok: false; error: 'registry-busy' | 'lock-failed' };

function lockPath(root: string): string { return join(root, 'Registry', '.lock'); }

function readToken(path: string): string | null {
  try { const raw = JSON.parse(readFileSync(path, 'utf8')) as { token?: unknown }; return typeof raw.token === 'string' ? raw.token : null; } catch { return null; }
}

/** Acquire an exclusive advisory lock. The stale window matches ws.py (60s).
 * Long operations must call touch() so a live writer is not reclaimed. */
export function acquireRegistryLock(root: string): LockHandle {
  const path = lockPath(root);
  try { mkdirSync(join(root, 'Registry'), { recursive: true }); } catch { /* checked below */ }
  for (let attempt = 0; attempt < 2; attempt++) {
    const token = randomUUID();
    try {
      const fd = openSync(path, 'wx');
      try { writeFileSync(fd, JSON.stringify({ pid: process.pid, token, at: new Date().toISOString() })); } catch { /* ignore */ }
      closeSync(fd);
      const owns = () => readToken(path) === token;
      const touch = () => { try { if (owns()) { const now = new Date(); utimesSync(path, now, now); } } catch { /* ignore */ } };
      return {
        ok: true,
        touch,
        release: () => { try { if (owns()) unlinkSync(path); } catch { /* ignore */ } },
      };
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
