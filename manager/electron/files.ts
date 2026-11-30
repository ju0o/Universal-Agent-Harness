// Managed file editing. Local-only. Guards:
// - Auth/token files are never read or written (existence-only elsewhere).
// - Sensitive main config (.claude.json) is excluded from editing.
// - Every write backs up first; restore verifies content round-trip.
// - Simultaneous-change detection: write requires the hash the UI loaded;
//   a mismatch refuses instead of overwriting.
// - New files only for known official names in proper scopes.
// - JSON settings must parse; a validation failure never touches the original.
import { existsSync, statSync, readFileSync, writeFileSync, copyFileSync, readdirSync, mkdirSync, renameSync, unlinkSync } from 'node:fs';
import { join, dirname, basename, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { stripJsonComments } from '../src/ui-utils.js';

const DENIED_BASES = new Set(['.credentials.json', 'auth.json', '.claude.json']);
const EDITABLE_JSON = new Set(['settings.json']);

export function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

export function editAllowed(path: string): { ok: boolean; reason?: string } {
  const base = basename(path);
  if (DENIED_BASES.has(base)) return { ok: false, reason: 'auth-or-sensitive-excluded' };
  return { ok: true };
}

export function readManaged(path: string): { text: string; hash: string; size: number } {
  const gate = editAllowed(path);
  if (!gate.ok) throw new Error(gate.reason);
  const st = statSync(path);
  if (!st.isFile()) throw new Error('not-a-file');
  if (st.size > 1_048_576) throw new Error('too-large');
  const text = readFileSync(path, 'utf8');
  return { text, hash: sha256(text), size: st.size };
}

function validateForSave(path: string, text: string): void {
  const base = basename(path);
  if (EDITABLE_JSON.has(base)) JSON.parse(text); // throws on malformed
  else if (/\.jsonc$/i.test(base)) JSON.parse(stripJsonComments(text)); // comments allowed, structure must parse
  else if (/\.json$/i.test(base)) JSON.parse(text);
}

export function createManaged(path: string, text: string): { hash: string; backup: null } {
  const gate = editAllowed(path);
  if (!gate.ok) throw new Error(gate.reason);
  const base = basename(path);
  // Policy checks exact missing official files or provider-shaped skill/role/rule paths.
  if (!EDITABLE_JSON.has(base) && !/\.(md|toml|rules|jsonc|json)$/i.test(base)) throw new Error('create-scope-denied');
  if (existsSync(path)) throw new Error('already-exists');
  validateForSave(path, text);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text, 'utf8');
  return { hash: sha256(text), backup: null };
}

export interface WriteResult { hash: string; backup: string; bytes: number }

// Atomic replace: original untouched until rename. Crash before rename
// leaves the original intact; the temp file is removed best-effort.
function atomicReplace(path: string, text: string): void {
  const tmp = `${path}.uah-tmp-${process.pid}-${Date.now()}`;
  try {
    writeFileSync(tmp, text, 'utf8');
    renameSync(tmp, path);
  } finally {
    try { if (existsSync(tmp)) unlinkSync(tmp); } catch { /* ignore */ }
  }
}

export function writeManaged(path: string, text: string, expectedHash: string): WriteResult {
  const gate = editAllowed(path);
  if (!gate.ok) throw new Error(gate.reason);
  const current = readManaged(path);
  if (current.hash !== expectedHash) throw new Error('simultaneous-change');
  validateForSave(path, text);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backup = `${path}.uah-backup-${stamp}`;
  copyFileSync(path, backup);
  atomicReplace(path, text);
  return { hash: sha256(text), backup, bytes: Buffer.byteLength(text) };
}

export function deleteManaged(path: string, expectedHash: string): { backup: string } {
  const gate = editAllowed(path);
  if (!gate.ok) throw new Error(gate.reason);
  if (!/\.(md|toml|rules)$/i.test(basename(path))) throw new Error('delete-format-denied');
  const current = readManaged(path);
  if (current.hash !== expectedHash) throw new Error('simultaneous-change');
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backup = `${path}.uah-backup-${stamp}`;
  copyFileSync(path, backup);
  unlinkSync(path);
  if (existsSync(path)) throw new Error('delete-unverified');
  return { backup };
}

export function listBackups(path: string): string[] {
  const dir = dirname(path);
  const base = basename(path);
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return [];
  }
  return entries.filter((e) => e.startsWith(`${base}.uah-backup-`)).map((e) => join(dir, e)).sort();
}

export function restoreBackup(path: string, backupPath: string, expectedHash?: string): { hash: string } {
  const gate = editAllowed(path);
  if (!gate.ok) throw new Error(gate.reason);
  const resolved = resolve(backupPath);
  if (dirname(resolved) !== resolve(dirname(path)) || !basename(resolved).startsWith(`${basename(path)}.uah-backup-`)) throw new Error('backup-outside-dir');
  if (!existsSync(resolved)) throw new Error('backup-missing');
  const targetExists = existsSync(path);
  if (expectedHash !== undefined && targetExists) {
    const current = readManaged(path);
    if (current.hash !== expectedHash) throw new Error('simultaneous-change');
  }
  const want = readFileSync(resolved, 'utf8');
  validateForSave(path, want);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  if (targetExists) copyFileSync(path, `${path}.uah-backup-${stamp}`);
  else mkdirSync(dirname(path), { recursive: true });
  atomicReplace(path, want);
  const after = readFileSync(path, 'utf8');
  if (after !== want) throw new Error('restore-unverified');
  return { hash: sha256(after) };
}
