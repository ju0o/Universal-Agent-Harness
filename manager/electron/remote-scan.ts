import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, posix, relative, resolve } from 'node:path';
import { scanClaude } from './scan.js';
import { scanCodex, scanOpencode } from './providers.js';
import { REMOTE_WORKER_SOURCE } from './remote-worker.js';
import { remoteVirtualPath, runRemoteJson, type RemoteReply } from './remote-hosts.js';
import type { ClaudeScan, ExecutionTarget } from '../src/api.js';

type Provider = 'claude' | 'codex' | 'opencode';
interface SnapshotRoot { root: string; dirs: string[]; files: { path: string; size: number; content: string | null; error?: string }[]; deniedDirs?: string[]; exists?: boolean; readable?: boolean; error?: string }
interface Snapshot { provider: Provider; home: string; configHome: string; platform: 'macos' | 'linux'; cli: Record<Provider, string | null>; roots: SnapshotRoot[]; projects: { input: string; exists: boolean; isGitWorktree: boolean; toplevel: string | null; worktrees: string[] }[] }
export interface RemoteScanState { alias: string; roots: string[] }
export const remoteScanStates = new Map<string, RemoteScanState>();
const remoteScanSequence = new Map<string, number>();

export async function remoteRequest(alias: string, payload: unknown, sshConfig?: string, timeoutMs = 20000): Promise<any> {
  const reply = await runRemoteJson(alias, payload, { sshConfig, timeoutMs, workerSource: REMOTE_WORKER_SOURCE });
  if (!reply.ok) throw new Error(reply.error || 'remote-operation-failed');
  return reply.result;
}

function mirrorSnapshot(snapshot: Snapshot, codexHome?: string): { root: string; home: string; configHome: string; projects: string[]; mappings: [string, string][] } {
  const root = mkdtempSync(join(tmpdir(), 'uah-remote-scan-'));
  const home = join(root, 'home'); mkdirSync(home, { recursive: true });
  const mappings: [string, string][] = [[home, snapshot.home]];
  const chosenConfig = codexHome || snapshot.configHome;
  const configLocal = chosenConfig === snapshot.home || chosenConfig.startsWith(`${snapshot.home}/`)
    ? join(home, relative(snapshot.home, chosenConfig).split(/[\\/]/).join(posix.sep))
    : join(root, 'provider-config');
  mkdirSync(configLocal, { recursive: true });
  mappings.push([configLocal, chosenConfig]);
  const projects: string[] = [];
  snapshot.projects.forEach((project, i) => {
    const local = join(root, 'projects', String(i)); mkdirSync(local, { recursive: true });
    projects.push(local); mappings.push([local, project.input]);
  });
  const mapTarget = (remote: string) => {
    const candidates = mappings.filter(([, prefix]) => remote === prefix || remote.startsWith(`${prefix.replace(/\/$/, '')}/`)).sort((a, b) => b[1].length - a[1].length);
    const found = candidates[0];
    if (!found) return null;
    return join(found[0], remote.slice(found[1].length).split('/').filter(Boolean).join('/'));
  };
  for (const item of snapshot.roots) {
    for (const dir of item.dirs) { const target = mapTarget(dir); if (target) mkdirSync(target, { recursive: true }); }
    for (const file of item.files) {
      const target = mapTarget(file.path); if (!target || file.content === null) continue;
      mkdirSync(dirname(target), { recursive: true }); writeFileSync(target, file.content, 'utf8');
    }
  }
  return { root, home, configHome: configLocal, projects, mappings };
}

function translatePath(value: string, alias: string, mappings: [string, string][]): string {
  const normalized = resolve(value);
  const mapping = mappings.filter(([local]) => normalized === local || normalized.startsWith(`${local}/`) || normalized.startsWith(`${local}\\`)).sort((a, b) => b[0].length - a[0].length)[0];
  return mapping ? remoteVirtualPath(alias, posix.join(mapping[1], relative(mapping[0], normalized).split(/[\\/]/).join('/'))) : value;
}
function translateScan(scan: ClaudeScan, alias: string, mappings: [string, string][], snapshot: Snapshot): ClaudeScan {
  const mapFile = (f: any): any | null => {
    const path = translatePath(f.path, alias, mappings);
    if (path === f.path && !path.toLowerCase().startsWith('\\\\hm-remote\\')) return null;
    return { ...f, path, ...(f.children ? { children: f.children.map(mapFile).filter(Boolean) } : {}) };
  };
  scan.home = remoteVirtualPath(alias, snapshot.home);
  scan.configHome = remoteVirtualPath(alias, snapshot.configHome);
  scan.runtime = { platform: snapshot.platform === 'macos' ? 'darwin' : 'linux', kind: snapshot.platform, label: `${snapshot.platform === 'macos' ? 'macOS' : 'Linux'} Native · ${alias}`, home: scan.home };
  scan.cli = { found: Boolean(snapshot.cli[scan.provider]), path: snapshot.cli[scan.provider] ? remoteVirtualPath(alias, snapshot.cli[scan.provider]!) : null, version: null, error: '원격 실행 파일 경로만 확인했습니다. Manager는 CLI를 실행하지 않았습니다.' };
  scan.files = scan.files.map(mapFile).filter(Boolean) as any;
  scan.projects = scan.projects.map((project, i) => {
    const remote = snapshot.projects[i];
    return { ...project, input: remoteVirtualPath(alias, remote.input), exists: remote.exists, isGitWorktree: remote.isGitWorktree, toplevel: remote.toplevel ? remoteVirtualPath(alias, remote.toplevel) : null, worktrees: remote.worktrees.map((p) => remoteVirtualPath(alias, p)), files: project.files.map(mapFile).filter(Boolean) as any };
  });
  for (const store of scan.memory) { store.dir = translatePath(store.dir, alias, mappings); store.index = store.index.map((entry) => ({ ...entry, file: translatePath(entry.file, alias, mappings) })); }
  const inaccessible = new Map(snapshot.roots.flatMap((root) => root.files.filter((f) => f.content === null).map((f) => [f.path, f] as const)));
  const annotate = (f: any) => {
    const raw = remoteRawPath(f.path)?.path;
    const source = raw ? inaccessible.get(raw) : undefined;
    if (source) f.status = { exists: true, size: source.size, readable: false, error: source.error ?? 'permission-denied' };
    else if (raw) {
      const denied = snapshot.roots.some((root) => root.exists && ((!root.readable && (raw === root.root || raw.startsWith(`${root.root.replace(/\/$/, '')}/`))) || (root.deniedDirs ?? []).some((dir) => raw === dir || raw.startsWith(`${dir.replace(/\/$/, '')}/`))));
      if (denied) f.status = { exists: false, error: 'permission-denied' };
    }
    for (const child of f.children ?? []) annotate(child);
  };
  scan.files.forEach(annotate); scan.projects.forEach((project) => project.files.forEach(annotate));
  return scan;
}

export async function scanRemote(alias: string, provider: Provider, projects: string[], codexHome?: string, sshConfig?: string): Promise<ClaudeScan> {
  const key = alias.toLowerCase();
  const sequence = (remoteScanSequence.get(key) ?? 0) + 1;
  remoteScanSequence.set(key, sequence);
  const snapshot = await remoteRequest(alias, { op: 'snapshot', provider, projects: projects.map((p) => remotePath(p)), ...(codexHome ? { codexHome: remotePath(codexHome) } : {}) }, sshConfig, 35000) as Snapshot;
  if (!snapshot || !snapshot.home || !snapshot.configHome || !Array.isArray(snapshot.roots)) throw new Error('remote-snapshot-invalid');
  if (!['macos','linux'].includes(snapshot.platform)) throw new Error('remote-platform-unsupported');
  const mirror = mirrorSnapshot(snapshot, codexHome ? remotePath(codexHome) : undefined);
  try {
    const options: any = { runtime: { platform: snapshot.platform === 'macos' ? 'darwin' : 'linux', kind: snapshot.platform, label: `${snapshot.platform} Native · ${alias}`, home: mirror.home }, cli: { found: Boolean(snapshot.cli[provider]), path: snapshot.cli[provider] ? remotePath(snapshot.cli[provider]!) : null, version: null, error: '원격 실행 파일 경로만 확인했습니다. Manager는 CLI를 실행하지 않았습니다.' }, queryCli: false, queryMcp: false };
    const cfg = codexHome ? mirror.configHome : join(mirror.home, relative(snapshot.home, snapshot.configHome).split(/[\\/]/).join('/'));
    const result = provider === 'codex' ? scanCodex(mirror.home, mirror.projects, cfg, options)
      : provider === 'opencode' ? scanOpencode(mirror.home, mirror.projects, cfg, options)
        : scanClaude(mirror.home, mirror.projects, cfg, options);
    const final = translateScan(result, alias, mirror.mappings, snapshot);
    const roots = [...new Set([snapshot.home, snapshot.configHome, ...snapshot.projects.map((p) => p.input)])];
    if (remoteScanSequence.get(key) === sequence) remoteScanStates.set(key, { alias, roots });
    return final;
  } finally { rmSync(mirror.root, { recursive: true, force: true }); }
}

export function remotePath(path: string): string {
  const value = String(path ?? '').trim();
  if (value.length > 2048) throw new Error('remote-path-invalid');
  if (value === '~' || value.startsWith('~/')) { if (value.split('/').includes('..') || value.includes('\0')) throw new Error('remote-path-invalid'); return value; }
  if (!value.startsWith('/') || value.split('/').includes('..') || value.includes('\0')) throw new Error('remote-path-invalid');
  return posix.normalize(value);
}

export function remoteRawPath(virtualPath: string): { alias: string; path: string } | null {
  const match = virtualPath.match(/^\\\\hm-remote\\([^\\]+)(?:\\(.*))?$/i);
  if (!match) return null;
  const parts = (match[2] || '').split('\\').filter(Boolean);
  if (parts.some((p) => p === '.' || p === '..' || p.includes(':'))) return null;
  return { alias: match[1], path: `/${parts.join('/')}` };
}

export async function remoteFileOperation(alias: string, op: string, virtualPath: string, data: Record<string, unknown>, sshConfig?: string): Promise<any> {
  const parsed = remoteRawPath(virtualPath);
  if (!parsed || parsed.alias.toLowerCase() !== alias.toLowerCase()) throw new Error('remote-path-invalid');
  const state = remoteScanStates.get(alias.toLowerCase());
  if (!state || !state.roots.some((root) => parsed.path === root || parsed.path.startsWith(`${root.replace(/\/$/, '')}/`))) throw new Error('path-not-discovered');
  const payload: Record<string, unknown> = { op, path: parsed.path, roots: state.roots, ...data };
  if (typeof payload.backup === 'string') {
    const backupVirtual = remoteRawPath(payload.backup);
    if (backupVirtual) {
      if (backupVirtual.alias.toLowerCase() !== alias.toLowerCase()) throw new Error('backup-outside-dir');
      payload.backup = backupVirtual.path;
    } else if (payload.backup.startsWith('/')) payload.backup = remotePath(payload.backup);
  }
  const result = await remoteRequest(alias, payload, sshConfig, 20000);
  if (Array.isArray(result)) return result.map((p) => typeof p === 'string' && p.startsWith('/') ? remoteVirtualPath(alias, p) : p);
  if (result && typeof result.backup === 'string' && result.backup.startsWith('/')) return { ...result, backup: remoteVirtualPath(alias, result.backup) };
  return result;
}
