import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve, win32, posix } from 'node:path';

export type ManagedProvider = 'claude' | 'codex' | 'opencode';
export type RuntimeKind = 'windows' | 'wsl' | 'macos' | 'linux';

export interface RuntimeEnvironment {
  platform: NodeJS.Platform;
  kind: RuntimeKind;
  label: string;
  home: string;
  /** Linux home of the WSL shell when it invokes a Windows-native CLI. */
  invocationHome?: string;
}

export interface EnvironmentInput {
  platform: NodeJS.Platform;
  home: string;
  env?: NodeJS.ProcessEnv;
  kernelRelease?: string;
}

function pathFor(platform: NodeJS.Platform) { return platform === 'win32' ? win32 : posix; }

export function runtimeEnvironment(input: EnvironmentInput): RuntimeEnvironment {
  const env = input.env ?? {};
  if (input.platform === 'win32') return { platform: input.platform, kind: 'windows', label: 'Windows (Native)', home: input.home };
  if (input.platform === 'darwin') return { platform: input.platform, kind: 'macos', label: 'macOS (Native)', home: input.home };
  if (input.platform === 'linux') {
    let release = input.kernelRelease ?? '';
    if (!release) { try { release = readFileSync('/proc/sys/kernel/osrelease', 'utf8'); } catch { /* not Linux or unavailable */ } }
    const distro = env.WSL_DISTRO_NAME;
    if (distro || /microsoft|wsl/i.test(release)) return { platform: input.platform, kind: 'wsl', label: distro ? `WSL · ${distro}` : 'WSL', home: input.home };
    return { platform: input.platform, kind: 'linux', label: 'Linux (Native)', home: input.home };
  }
  return { platform: input.platform, kind: 'linux', label: `Native · ${input.platform}`, home: input.home };
}

export function providerConfigHome(provider: ManagedProvider, input: EnvironmentInput): { path: string; source: 'environment' | 'default' } {
  const env = input.env ?? {};
  const paths = pathFor(input.platform);
  const override = provider === 'claude' ? env.CLAUDE_CONFIG_DIR
    : provider === 'codex' ? env.CODEX_HOME
      : env.OPENCODE_CONFIG_DIR;
  if (override?.trim()) return { path: paths.resolve(override), source: 'environment' };
  if (provider === 'claude') return { path: paths.join(input.home, '.claude'), source: 'default' };
  if (provider === 'codex') return { path: paths.join(input.home, '.codex'), source: 'default' };
  return { path: paths.join(env.XDG_CONFIG_HOME || paths.join(input.home, '.config'), 'opencode'), source: 'default' };
}

export function currentEnvironment(home = homedir(), env: NodeJS.ProcessEnv = process.env): RuntimeEnvironment {
  return runtimeEnvironment({ platform: process.platform, home, env });
}

export function currentProviderConfigHome(provider: ManagedProvider, home = homedir(), env: NodeJS.ProcessEnv = process.env) {
  return providerConfigHome(provider, { platform: process.platform, home, env });
}
