// Edit allowlist built from an actual scan. Path-based (not filename-only):
// only files the scanner discovered as editable kinds, plus their config dirs
// for creation. Auth/sensitive kinds never enter the policy.
import { resolve, dirname } from 'node:path';

export interface EditPolicy {
  files: Set<string>;
  dirs: Set<string>;
}

interface ScanLike {
  files: { kind: string; path: string }[];
  projects: { files: { kind: string; path: string }[] }[];
}

const EDITABLE_KINDS = new Set(['settings', 'memory']);

export function buildPolicy(scan: ScanLike): EditPolicy {
  const files = new Set<string>();
  const dirs = new Set<string>();
  const consider = (kind: string, path: string) => {
    if (!EDITABLE_KINDS.has(kind)) return;
    const p = resolve(path);
    files.add(p);
    dirs.add(dirname(p));
  };
  for (const f of scan.files) consider(f.kind, f.path);
  for (const p of scan.projects ?? []) for (const f of p.files ?? []) consider(f.kind, f.path);
  return { files, dirs };
}

export function checkEdit(path: string, policy: EditPolicy): { ok: boolean; reason?: string } {
  if (policy.files.has(resolve(path))) return { ok: true };
  return { ok: false, reason: 'path-not-discovered' };
}

export function checkCreate(path: string, policy: EditPolicy): { ok: boolean; reason?: string } {
  if (policy.dirs.has(dirname(resolve(path)))) return { ok: true };
  return { ok: false, reason: 'create-outside-config-dir' };
}
