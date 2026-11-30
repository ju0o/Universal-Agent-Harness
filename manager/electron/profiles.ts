import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync, writeFileSync, renameSync, mkdirSync } from 'node:fs';
import { basename, dirname, resolve, win32, posix } from 'node:path';
import { providerConfigHome } from './environment.js';

export interface CodexProfileRecord { path: string; name: string }
export interface CodexProfile {
  id: string;
  name: string;
  path: string;
  source: 'environment' | 'default' | 'discovered' | 'registered';
  active: boolean;
  registered: boolean;
  exists: boolean;
  configPresent: boolean;
  authFilePresent: boolean;
}

function pathFor(platform: NodeJS.Platform) { return platform === 'win32' ? win32 : posix; }
function keyFor(path: string, platform: NodeJS.Platform) {
  const normalized = pathFor(platform).normalize(pathFor(platform).resolve(path));
  return platform === 'win32' ? normalized.toLocaleLowerCase('en-US') : normalized;
}
function idFor(path: string, platform: NodeJS.Platform) {
  return createHash('sha256').update(keyFor(path, platform)).digest('hex').slice(0, 20);
}
function isDirectory(path: string) { try { return statSync(path).isDirectory(); } catch { return false; } }
function isFile(path: string) { try { return statSync(path).isFile(); } catch { return false; } }

export function discoverCodexProfiles(input: {
  home: string;
  platform: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  registered?: CodexProfileRecord[];
}): CodexProfile[] {
  const env = input.env ?? {};
  const p = pathFor(input.platform);
  const candidates = new Map<string, { path: string; source: CodexProfile['source']; name?: string; active: boolean; registered: boolean }>();
  const add = (path: string, source: CodexProfile['source'], flags: { name?: string; active?: boolean; registered?: boolean } = {}) => {
    if (!path.trim()) return;
    const canonical = p.resolve(path);
    const key = keyFor(canonical, input.platform);
    const existing = candidates.get(key);
    if (existing) {
      existing.active ||= flags.active ?? false;
      existing.registered ||= flags.registered ?? false;
      if (flags.name) existing.name = flags.name;
      if (source === 'environment' || source === 'registered') existing.source = source;
    } else candidates.set(key, { path: canonical, source, name: flags.name, active: flags.active ?? false, registered: flags.registered ?? false });
  };

  const activeOverride = env.CODEX_HOME?.trim();
  const defaults = providerConfigHome('codex', { platform: input.platform, home: input.home, env: {} }).path;
  if (activeOverride) add(activeOverride, 'environment', { active: true });
  add(defaults, 'default');

  try {
    for (const entry of readdirSync(input.home, { withFileTypes: true })) {
      if (!entry.name.toLowerCase().startsWith('.codex')) continue;
      const path = p.join(input.home, entry.name);
      if (isDirectory(path)) add(path, 'discovered');
    }
  } catch { /* HOME cannot be enumerated; explicit and default paths remain visible. */ }

  for (const record of input.registered ?? []) add(record.path, 'registered', { name: record.name, registered: true });

  return [...candidates.values()].map((item) => {
    const exists = isDirectory(item.path);
    let name = item.name?.trim();
    if (!name) name = item.active ? '현재 CODEX_HOME' : item.source === 'default' ? '기본 Codex 홈' : basename(item.path) || item.path;
    return {
      id: idFor(item.path, input.platform), name, path: item.path, source: item.source,
      active: item.active, registered: item.registered, exists,
      configPresent: isFile(p.join(item.path, 'config.toml')),
      // Existence only: the auth file is never opened or parsed.
      authFilePresent: isFile(p.join(item.path, 'auth.json')),
    };
  }).sort((a, b) => Number(b.active) - Number(a.active) || Number(b.source === 'default') - Number(a.source === 'default') || a.name.localeCompare(b.name));
}

export function readCodexProfileRegistry(path: string): CodexProfileRecord[] {
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as { version?: unknown; profiles?: unknown };
    if (parsed.version !== 1 || !Array.isArray(parsed.profiles)) return [];
    return parsed.profiles.filter((value): value is CodexProfileRecord => {
      if (!value || typeof value !== 'object') return false;
      const item = value as Record<string, unknown>;
      return typeof item.path === 'string' && typeof item.name === 'string' && item.path.length > 0 && item.name.trim().length > 0;
    }).slice(0, 100).map((item) => ({ path: resolve(item.path), name: item.name.trim().slice(0, 64) }));
  } catch { return []; }
}

export function registerCodexProfile(registryPath: string, profilePath: string, platform: NodeJS.Platform, name?: string): CodexProfileRecord[] {
  const canonical = pathFor(platform).resolve(profilePath);
  if (!isDirectory(canonical)) throw new Error('codex-home-not-directory');
  const profiles = readCodexProfileRegistry(registryPath);
  const key = keyFor(canonical, platform);
  const label = (name?.trim() || basename(canonical) || 'Codex home').slice(0, 64);
  const existing = profiles.find((p) => keyFor(p.path, platform) === key);
  const next = existing
    ? profiles.map((p) => keyFor(p.path, platform) === key ? { ...p, name: label } : p)
    : [...profiles, { path: canonical, name: label }].slice(-100);
  mkdirSync(dirname(registryPath), { recursive: true });
  const tmp = `${registryPath}.tmp-${process.pid}`;
  writeFileSync(tmp, `${JSON.stringify({ version: 1, profiles: next }, null, 2)}\n`, { encoding: 'utf8', flag: 'w' });
  renameSync(tmp, registryPath);
  return next;
}

export function unregisterCodexProfile(registryPath: string, profileId: string, platform: NodeJS.Platform): CodexProfileRecord[] {
  const profiles = readCodexProfileRegistry(registryPath).filter((p) => idFor(p.path, platform) !== profileId);
  mkdirSync(dirname(registryPath), { recursive: true });
  const tmp = `${registryPath}.tmp-${process.pid}`;
  writeFileSync(tmp, `${JSON.stringify({ version: 1, profiles }, null, 2)}\n`, { encoding: 'utf8', flag: 'w' });
  renameSync(tmp, registryPath);
  return profiles;
}
export { idFor as codexProfileId };
