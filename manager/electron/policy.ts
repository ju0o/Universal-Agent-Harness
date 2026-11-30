// Edit allowlist built from actual scan results. Create targets are exact
// missing official files or provider-shaped items inside discovered roots.
import { basename, dirname, relative, resolve, sep } from 'node:path';

export interface EditPolicy {
  files: Set<string>;
  removable: Set<string>;
  createFiles: Set<string>;
  skillRoots: Set<string>;
  agentRoots: Set<string>;
  ruleRoots: Set<string>;
  memoryRoots: Set<string>;
}

interface ScanFile {
  kind: string;
  path: string;
  scope?: string;
  status?: { exists?: boolean };
  children?: ScanFile[];
}
interface ScanLike { files: ScanFile[]; projects: { files: ScanFile[] }[] }

const EDITABLE_KINDS = new Set(['settings', 'memory', 'skills', 'agents', 'rules', 'context', 'tools']);

export function buildPolicy(scan: ScanLike): EditPolicy {
  const files = new Set<string>();
  const removable = new Set<string>();
  const createFiles = new Set<string>();
  const skillRoots = new Set<string>();
  const agentRoots = new Set<string>();
  const ruleRoots = new Set<string>();
  const memoryRoots = new Set<string>();
  const consider = (file: ScanFile) => {
    if (EDITABLE_KINDS.has(file.kind)) {
      const path = resolve(file.path);
      const name = basename(path).toLowerCase();
      const root = file.kind === 'skills' && name === 'skills'
        || file.kind === 'agents' && name === 'agents'
        || file.kind === 'rules' && name === 'rules';
      if (root) {
        if (file.kind === 'skills') skillRoots.add(path);
        if (file.kind === 'agents') agentRoots.add(path);
        if (file.kind === 'rules') ruleRoots.add(path);
      } else files.add(path);
      if (file.kind === 'memory' && name === 'memory.md') memoryRoots.add(dirname(path));
      // Memory topic documents are individually restorable. Keep the
      // provider-maintained MEMORY.md index itself edit-only so deleting it
      // cannot silently orphan every topic link.
      const deletableMemoryTopic = file.kind === 'memory' && basename(path).toLowerCase() !== 'memory.md';
      if (file.status?.exists === true && file.scope !== 'install'
        && (['context', 'skills', 'agents', 'rules'].includes(file.kind) || deletableMemoryTopic)
        && /\.(md|toml|rules)$/i.test(path)) removable.add(path);
      if (file.scope !== 'install' && file.status?.exists === false) {
        if (file.kind === 'context') createFiles.add(path);
        if (file.kind === 'settings' && /^(settings\.json|opencode\.jsonc?|config\.toml|hooks\.json)$/i.test(name)) createFiles.add(path);
        if (file.kind === 'tools' && file.scope === 'project' && name === '.mcp.json') createFiles.add(path);
      }
    }
    for (const child of file.children ?? []) consider(child);
  };
  for (const file of scan.files) consider(file);
  for (const project of scan.projects ?? []) for (const file of project.files ?? []) consider(file);
  return { files, removable, createFiles, skillRoots, agentRoots, ruleRoots, memoryRoots };
}

export function checkEdit(path: string, policy: EditPolicy): { ok: boolean; reason?: string } {
  if (policy.files.has(resolve(path))) return { ok: true };
  return { ok: false, reason: 'path-not-discovered' };
}

export function checkCreate(path: string, policy: EditPolicy): { ok: boolean; reason?: string } {
  const candidate = resolve(path);
  if (policy.createFiles.has(candidate)) return { ok: true };
  const parent = dirname(candidate);
  const name = basename(candidate);
  const validSlug = (slug: string) => /^[a-z0-9][a-z0-9_-]{0,63}$/i.test(slug);
  for (const root of policy.skillRoots) {
    const parts = relative(root, parent).split(sep).filter(Boolean);
    if (parts.length === 1 && validSlug(parts[0]) && name === 'SKILL.md') return { ok: true };
  }
  if (name.toLowerCase() !== 'memory.md' && /^[a-z0-9][a-z0-9_-]{0,63}\.md$/i.test(name) && policy.memoryRoots.has(parent)) return { ok: true };
  if (/^[a-z0-9][a-z0-9_-]{0,63}\.md$/i.test(name)
    && (policy.agentRoots.has(parent) || policy.ruleRoots.has(parent))) return { ok: true };
  if (/^[a-z0-9][a-z0-9_-]{0,63}\.rules$/i.test(name) && policy.ruleRoots.has(parent)) return { ok: true };
  if (/^[a-z0-9][a-z0-9_-]{0,63}\.toml$/i.test(name)
    && policy.agentRoots.has(parent)) return { ok: true };
  return { ok: false, reason: 'create-outside-config-dir' };
}

export function checkDelete(path: string, policy: EditPolicy): { ok: boolean; reason?: string } {
  if (policy.removable.has(resolve(path))) return { ok: true };
  return { ok: false, reason: 'delete-not-allowed-for-discovered-item' };
}
