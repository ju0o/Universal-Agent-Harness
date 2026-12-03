import { spawnSync } from 'node:child_process';
import { readFileSync, statSync, writeFileSync, renameSync, mkdirSync } from 'node:fs';
import { dirname, join, win32 } from 'node:path';

const LXSS_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Lxss';

export interface WslDistribution { id: string; name: string }
export interface WslHomeRecord { distribution: string; homePath: string; linuxHome: string }
export interface WslWindowsWrappers {
  codex?: { executable: string; profiles: { alias: string; home: string }[] };
  claude?: { executable: string; alias: string };
  opencode?: { executable: string; alias: string };
}
export interface ExecutionTarget {
  id: string;
  kind: 'windows' | 'wsl' | 'wsl-windows-wrapper' | 'ssh-native';
  label: string;
  homePath: string;
  runtimeHome: string;
  distribution?: string;
  wrappers?: WslWindowsWrappers;
  sshAlias?: string;
  connectionState?: string;
}

function mntPathToWindows(value: string): string | null {
  const match = value.match(/^\/mnt\/([a-z])\/(.+)$/i);
  return match ? `${match[1].toUpperCase()}:\\${match[2].replace(/\//g, '\\')}` : null;
}

/** Read only the literal command paths and CODEX_HOME arguments from known WSL aliases. */
export function parseWslWindowsWrappers(text: string): WslWindowsWrappers {
  const codexExeMatch = text.match(/^\s*__uah_codex_exe\s*=\s*["']([^"']+)["']/m);
  const codexExecutable = codexExeMatch ? mntPathToWindows(codexExeMatch[1]) : null;
  const profiles = ['1', '2', '3'].flatMap((n) => {
    const match = text.match(new RegExp(`^\\s*codex${n}\\(\\)\\s*\\{\\s*__uah_run_codex\\s+([^\\s;]+)`, 'm'));
    const home = match ? mntPathToWindows(match[1]) : null;
    return home ? [{ alias: `codex${n}`, home }] : [];
  });
  const direct = (alias: string) => {
    const match = text.match(new RegExp(`^\\s*${alias}\\(\\)\\s*\\{\\s*([^\\s;]+)`, 'm'));
    return match ? mntPathToWindows(match[1]) : null;
  };
  const claude = direct('claudew');
  const opencode = direct('opencodew');
  return {
    ...(codexExecutable && profiles.length ? { codex: { executable: codexExecutable, profiles } } : {}),
    ...(claude ? { claude: { executable: claude, alias: 'claudew' } } : {}),
    ...(opencode ? { opencode: { executable: opencode, alias: 'opencodew' } } : {}),
  };
}

function readWslWindowsWrappers(record: WslHomeRecord): WslWindowsWrappers {
  try { return parseWslWindowsWrappers(readFileSync(join(record.homePath, '.bash_aliases'), 'utf8')); }
  catch { return {}; }
}

export function parseRegistryKeys(text: string): string[] {
  return text.split(/\r?\n/).map((line) => line.trim())
    .filter((line) => /^HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Lxss\\\{[0-9a-f-]+\}$/i.test(line));
}

export function parseRegistryString(text: string, valueName: string): string | null {
  const line = text.split(/\r?\n/).find((x) => new RegExp(`^\\s*${valueName}\\s+REG_(?:SZ|EXPAND_SZ)\\s+`, 'i').test(x));
  return line?.replace(new RegExp(`^\\s*${valueName}\\s+REG_(?:SZ|EXPAND_SZ)\\s+`, 'i'), '').trim() || null;
}

function runReg(args: string[]): string {
  const result = spawnSync('reg.exe', args, { encoding: 'utf8', timeout: 2500, windowsHide: true });
  return result.status === 0 ? (result.stdout ?? '') : '';
}

let wslCache: { at: number; platform: NodeJS.Platform; value: WslDistribution[] } | null = null;
export function discoverWslDistributions(platform: NodeJS.Platform = process.platform): WslDistribution[] {
  if (platform !== 'win32') return [];
  if (wslCache && wslCache.platform === platform && Date.now() - wslCache.at < 30_000) return wslCache.value;
  const value = parseRegistryKeys(runReg(['query', LXSS_KEY])).flatMap((key) => {
    const name = parseRegistryString(runReg(['query', key, '/v', 'DistributionName']), 'DistributionName');
    return name ? [{ id: name.toLocaleLowerCase('en-US'), name }] : [];
  }).sort((a, b) => a.name.localeCompare(b.name));
  wslCache = { at: Date.now(), platform, value };
  return value;
}

export function wslShareRoot(distribution: string): string {
  if (!distribution.trim() || /[\\/:]/.test(distribution)) throw new Error('invalid-wsl-distribution');
  return `\\\\wsl$\\${distribution}`;
}

export function validateWslHome(distribution: string, selectedPath: string, isDirectory = (p: string) => {
  try { return statSync(p).isDirectory(); } catch { return false; }
}): WslHomeRecord {
  const root = win32.resolve(wslShareRoot(distribution));
  const homePath = win32.resolve(selectedPath);
  const rel = win32.relative(root, homePath);
  if (!rel || rel.startsWith('..') || win32.isAbsolute(rel)) throw new Error('wsl-home-outside-distro');
  const linuxHome = `/${rel.split(/[\\/]+/).filter(Boolean).join('/')}`;
  if (!/^\/(?:home\/[^/]+|root)$/i.test(linuxHome)) throw new Error('wsl-home-must-be-user-home');
  if (!isDirectory(homePath)) throw new Error('wsl-home-not-directory');
  return { distribution, homePath, linuxHome };
}

export function readWslHomeRegistry(path: string): WslHomeRecord[] {
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as { version?: unknown; homes?: unknown };
    if (parsed.version !== 1 || !Array.isArray(parsed.homes)) return [];
    return parsed.homes.filter((item): item is WslHomeRecord => {
      if (!item || typeof item !== 'object') return false;
      const row = item as Record<string, unknown>;
      return typeof row.distribution === 'string' && typeof row.homePath === 'string' && typeof row.linuxHome === 'string';
    }).slice(0, 32);
  } catch { return []; }
}

export function registerWslHome(path: string, distribution: string, homePath: string, isDirectory?: (p: string) => boolean): WslHomeRecord[] {
  const nextHome = validateWslHome(distribution, homePath, isDirectory);
  const records = readWslHomeRegistry(path).filter((x) => !(x.distribution.toLowerCase() === distribution.toLowerCase() && x.linuxHome === nextHome.linuxHome));
  records.push(nextHome);
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp-${process.pid}`;
  writeFileSync(tmp, `${JSON.stringify({ version: 1, homes: records.slice(-32) }, null, 2)}\n`, 'utf8');
  renameSync(tmp, path);
  return records.slice(-32);
}

export function unregisterWslHome(path: string, id: string): WslHomeRecord[] {
  const records = readWslHomeRegistry(path).filter((x) => wslTargetId(x) !== id);
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.tmp-${process.pid}`;
  writeFileSync(tmp, `${JSON.stringify({ version: 1, homes: records }, null, 2)}\n`, 'utf8');
  renameSync(tmp, path);
  return records;
}

export function wslTargetId(record: WslHomeRecord): string {
  return `wsl:${record.distribution.toLocaleLowerCase('en-US')}:${record.linuxHome}`;
}

export function buildExecutionTargets(windowsHome: string, records: WslHomeRecord[]): ExecutionTarget[] {
  return [
    { id: 'windows-native', kind: 'windows', label: 'Windows Native', homePath: windowsHome, runtimeHome: windowsHome },
    ...records.flatMap((record) => {
      const wrappers = readWslWindowsWrappers(record);
      const native: ExecutionTarget = {
        id: wslTargetId(record), kind: 'wsl',
        label: `WSL Native · ${record.distribution} · ${record.linuxHome}`,
        homePath: record.homePath, runtimeHome: record.linuxHome, distribution: record.distribution,
      };
      const hasWrappers = Boolean(wrappers.codex || wrappers.claude || wrappers.opencode);
      return [native, ...(hasWrappers ? [{
        id: `${wslTargetId(record)}:windows-wrappers`, kind: 'wsl-windows-wrapper' as const,
        label: `WSL → Windows CLI · ${record.distribution} · ${record.linuxHome}`,
        homePath: windowsHome, runtimeHome: record.linuxHome, distribution: record.distribution, wrappers,
      }] : [])];
    }),
  ];
}

export function defaultWslHomePickerPath(distribution: string): string {
  return join(wslShareRoot(distribution), 'home');
}

