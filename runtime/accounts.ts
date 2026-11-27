import { createHash, randomUUID } from 'node:crypto';
import {
  closeSync, existsSync, fsyncSync, lstatSync, mkdirSync, openSync, readFileSync,
  readdirSync, renameSync, rmdirSync, unlinkSync, writeFileSync, type Stats,
} from 'node:fs';
import { homedir, hostname } from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { invariant, type Role } from './types.js';

export type AccountProvider = 'codex' | 'claude' | 'opencode' | 'github';
export type Authentication = 'unknown' | 'authenticated' | 'unauthenticated';
export type CheckSource = 'none' | 'local-cli' | 'live-identity';
export type QuotaState = 'unknown' | 'available' | 'exhausted';
export interface AccountStatus {
  authentication: Authentication;
  source: CheckSource;
  checkedAt: number | null;
  identity: { fingerprint: string } | null;
  expiresAt: number | null;
  quota: QuotaState;
  quotaResetAt: number | null;
  disabled: boolean;
}
export interface AccountProfile {
  id: string;
  provider: AccountProvider;
  model: string | null;
  home: string;
  createdAt: number;
  updatedAt: number;
  revision: number;
  status: AccountStatus;
}
export interface AccountSelection {
  provider: AccountProvider;
  profileId: string;
  project: string | null;
  role: Role | null;
}
export type SelectionSource = 'explicit' | 'project-role' | 'project' | 'role' | 'selected' | 'session';
export interface ExecutionAccount {
  executionId: string;
  provider: AccountProvider;
  profileId: string;
  model: string | null;
  home: string;
  project: string | null;
  role: Role | null;
  selectedBy: SelectionSource;
  boundAt: number;
  profileRevision: number;
  status: AccountStatus;
  resumeSessionId: string | null;
}
export interface SessionAccount {
  provider: AccountProvider;
  sessionId: string;
  profileId: string;
  executionId: string;
}
interface Registry {
  schema: 1;
  registryId: string;
  hostKey: string;
  managedHomeRoot: string;
  profiles: AccountProfile[];
  defaults: AccountSelection[];
  executions: ExecutionAccount[];
  sessions: SessionAccount[];
}
export interface AccountManagerOptions {
  registryPath: string;
  managedHomeRoot: string;
  repositoryRoot: string;
  lockTimeoutMs?: number;
}
export interface RunAccountSelection {
  executionId: string;
  provider: AccountProvider;
  project?: string;
  role?: Role;
  profileId?: string;
  model?: string | null;
  sessionId?: string;
}
export interface AccountCheck {
  authentication: Authentication;
  source: Exclude<CheckSource, 'none'>;
  /** Raw identity is hashed with a registry-specific salt; never persisted or returned. */
  identity?: string;
  expiresAt?: number | null;
}
export interface AvailabilityUpdate {
  disabled?: boolean;
  expiresAt?: number | null;
  quota?: QuotaState;
  quotaResetAt?: number | null;
}
export interface AuthCommandPlan {
  provider: AccountProvider;
  profileId: string;
  action: 'login' | 'check';
  command: string;
  args: readonly string[];
  cwd: string;
  /** Full replacement environment, not a patch to spread over process.env. */
  env: Readonly<Record<string, string>>;
  shell: false;
  interactive: boolean;
  evidence: 'local-cli' | 'live-identity' | 'inventory-only';
  timeoutMs: number;
  maxOutputBytes: number;
}
export interface AuthCommandResult { exitCode: number | null; stdout: string; stderr?: string }
export type AuthCheckRunner = (plan: AuthCommandPlan) => Promise<AuthCommandResult>;

const providers: readonly string[] = ['codex', 'claude', 'opencode', 'github'];
const roles: readonly string[] = ['planner', 'builder', 'evaluator', 'finish', 'pm'];
const ownerFile = '.uah-account-home-owner.json';
const maxRegistryBytes = 16 * 1024 * 1024;
const hostKey = createHash('sha256').update(`${hostname()}\0${process.platform}\0${homedir()}`).digest('hex');

// Errors deliberately contain no caller-supplied strings, CLI output, or credential data.
function keys(value: unknown, allowed: string[], required = allowed): asserts value is Record<string, unknown> {
  invariant(value !== null && typeof value === 'object' && !Array.isArray(value), 'invalid metadata object');
  invariant(Object.keys(value).every(k => allowed.includes(k)) && required.every(k => Object.hasOwn(value, k)), 'invalid metadata fields');
}
function identifier(value: unknown): asserts value is string {
  invariant(typeof value === 'string' && /^[a-z0-9][a-z0-9_-]{0,63}$/.test(value)
    && !/^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/.test(value), 'invalid account identifier');
}
function sessionIdentifier(value: unknown): asserts value is string {
  invariant(typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$/.test(value)
    && !value.includes('..'), 'invalid session identifier');
}
function provider(value: unknown): asserts value is AccountProvider {
  invariant(typeof value === 'string' && providers.includes(value), 'invalid account provider');
}
function role(value: unknown): asserts value is Role {
  invariant(typeof value === 'string' && roles.includes(value), 'invalid account role');
}
function model(value: unknown, kind: AccountProvider): asserts value is string | null {
  invariant(value === null || (kind !== 'github' && typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,127}$/.test(value)
    && !value.includes('..')), 'invalid provider model');
}
function timestamp(value: unknown, nullable = false): void {
  invariant((nullable && value === null) || (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0), 'invalid metadata timestamp');
}
function freeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    for (const item of Object.values(value)) freeze(item);
    Object.freeze(value);
  }
  return value;
}
function copy<T>(value: T): T { return freeze(structuredClone(value)); }
function code(error: unknown): string | undefined { return (error as NodeJS.ErrnoException)?.code; }
function inside(parent: string, child: string, paths = path): boolean {
  const relative = paths.relative(parent, child);
  return relative === '' || (!paths.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${paths.sep}`));
}
function absolute(value: string, paths = path): string {
  invariant(typeof value === 'string' && value.length > 0 && !/[\0\r\n]/.test(value)
    && paths.isAbsolute(value) && !/^[\\/]{2}/.test(value)
    && !value.split(/[\\/]/).some(x => x === '..' || x === '.'), 'unsafe local account path');
  if (paths === path.win32 || process.platform === 'win32' && paths === path) {
    invariant(/^[a-z]:[\\/]/i.test(value), 'local drive path required');
    invariant(value.slice(3).split(/[\\/]/).every(x => !/[<>:"|?*]/.test(x)
      && !/[. ]$/.test(x) && !/^(con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(x)), 'unsafe Windows account path');
  }
  return paths.resolve(value);
}
/** Pure path calculation; filesystem operations always use the current host's path flavor. */
export function managedProfileHome(root: string, kind: AccountProvider, id: string, flavor: 'win32' | 'posix' = process.platform === 'win32' ? 'win32' : 'posix'): string {
  provider(kind); identifier(id);
  const paths = flavor === 'win32' ? path.win32 : path.posix;
  return paths.join(absolute(root, paths), kind, id);
}
function stat(file: string): Stats | null {
  try { return lstatSync(file); } catch (error) { if (code(error) === 'ENOENT') return null; throw new Error('account path inspection failed'); }
}
function directory(dir: string, create = false): void {
  const root = path.parse(dir).root;
  let current = root;
  for (const component of path.relative(root, dir).split(path.sep).filter(Boolean)) {
    current = path.join(current, component);
    let info = stat(current);
    if (!info && create) {
      try { mkdirSync(current, { mode: 0o700 }); } catch (error) { if (code(error) !== 'EEXIST') throw new Error('account directory creation failed'); }
      info = stat(current);
    }
    invariant(info?.isDirectory() && !info.isSymbolicLink(), 'account directory missing or symlink/reparse escape');
  }
}
function privateOwner(info: Stats): void {
  if (process.platform !== 'win32' && process.getuid) {
    invariant(info.uid === process.getuid() && (info.mode & 0o077) === 0, 'account path must be private and owned by current user');
  }
}
function regular(file: string, optional = false): Stats | null {
  directory(path.dirname(file));
  const info = stat(file);
  if (!info && optional) return null;
  invariant(info && info.isFile() && !info.isSymbolicLink() && info.nlink === 1, 'unsafe account metadata file');
  privateOwner(info);
  return info;
}
function inspectNativePaths(profile: Pick<AccountProfile, 'provider' | 'home'>): void {
  // Native tool aliases and caches may legitimately contain symlinks. Inspect only
  // authentication/configuration paths and their ancestors, without reading contents.
  const files: Record<AccountProvider, string[]> = {
    codex: ['codex/auth.json', 'codex/config.toml'],
    claude: ['claude/.credentials.json', 'claude/.claude.json', 'claude/settings.json', 'claude/settings.local.json', 'claude.json'],
    opencode: ['data/opencode/auth.json', 'data/opencode/opencode.db', 'data/opencode/opencode.db-wal', 'data/opencode/opencode.db-shm',
      'config/opencode/opencode.json', 'config/opencode/opencode.jsonc', 'config/opencode/config.json', 'config/opencode/config.jsonc'],
    github: ['github/hosts.yml', 'github/config.yml'],
  };
  for (const relative of [...files[profile.provider], '.netrc', '.gitconfig', '.git-credentials', '.npmrc', '.claude.json']) {
    let current = profile.home;
    const parts = relative.split('/');
    for (let index = 0; index < parts.length; index++) {
      current = path.join(current, parts[index]);
      const info = stat(current);
      if (!info) break;
      invariant(!info.isSymbolicLink(), 'native auth path contains a symlink/reparse escape');
      if (index < parts.length - 1) invariant(info.isDirectory(), 'unsafe native auth directory');
      else invariant(info.isFile() && info.nlink === 1, 'native auth path contains an unsafe file');
    }
  }
}
function json(file: string): unknown {
  const info = regular(file)!;
  invariant(info.size <= maxRegistryBytes, 'account metadata size exceeded');
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch { throw new Error('invalid account metadata JSON'); }
}
function writeNew(file: string, value: unknown): void {
  const fd = openSync(file, 'wx', 0o600);
  try { writeFileSync(fd, JSON.stringify(value) + '\n'); fsyncSync(fd); } finally { closeSync(fd); }
}
function validateStatus(value: unknown): asserts value is AccountStatus {
  keys(value, ['authentication', 'source', 'checkedAt', 'identity', 'expiresAt', 'quota', 'quotaResetAt', 'disabled']);
  invariant(['unknown', 'authenticated', 'unauthenticated'].includes(value.authentication as string), 'invalid authentication state');
  invariant(['none', 'local-cli', 'live-identity'].includes(value.source as string), 'invalid check source');
  timestamp(value.checkedAt, true); timestamp(value.expiresAt, true); timestamp(value.quotaResetAt, true);
  invariant(['unknown', 'available', 'exhausted'].includes(value.quota as string) && typeof value.disabled === 'boolean', 'invalid availability');
  if (value.identity !== null) {
    keys(value.identity, ['fingerprint']);
    invariant(typeof value.identity.fingerprint === 'string' && /^[a-f0-9]{64}$/.test(value.identity.fingerprint), 'invalid redacted identity');
  }
  invariant(value.source !== 'none' || (value.authentication === 'unknown' && value.checkedAt === null && value.identity === null), 'unchecked authentication cannot be trusted');
  invariant(value.source === 'none' || value.checkedAt !== null, 'check timestamp required');
}
function initialStatus(): AccountStatus {
  return { authentication: 'unknown', source: 'none', checkedAt: null, identity: null, expiresAt: null, quota: 'unknown', quotaResetAt: null, disabled: false };
}
export function accountBlockReason(status: AccountStatus, now = Date.now()): 'disabled' | 'expired' | 'quota-exhausted' | 'authentication-required' | null {
  validateStatus(status); timestamp(now);
  if (status.disabled) return 'disabled';
  if (status.expiresAt !== null && status.expiresAt <= now) return 'expired';
  // A reset estimate never proves that quota or billing eligibility has recovered.
  if (status.quota === 'exhausted') return 'quota-exhausted';
  if (status.authentication !== 'authenticated') return 'authentication-required';
  return null;
}

/** Narrow allowlist prevents unknown provider keys, cloud credentials and config overrides leaking in. */
export function profileEnvironment(profile: Pick<AccountProfile, 'provider' | 'home'>, inherited: NodeJS.ProcessEnv = process.env): Readonly<Record<string, string>> {
  provider(profile.provider);
  const home = absolute(profile.home);
  const env: Record<string, string> = {};
  for (const [name, value] of Object.entries(inherited)) {
    if (typeof value === 'string' && /^(PATH|PATHEXT|SYSTEMROOT|WINDIR|COMSPEC|TERM|COLORTERM|LANG|LC_(ALL|COLLATE|CTYPE|MESSAGES|MONETARY|NUMERIC|TIME|PAPER|NAME|ADDRESS|TELEPHONE|MEASUREMENT|IDENTIFICATION)|TZ|PROCESSOR_ARCHITECTURE|NUMBER_OF_PROCESSORS)$/i.test(name)) env[name] = value;
  }
  Object.assign(env, {
    HOME: home, USERPROFILE: home, APPDATA: path.join(home, 'appdata'), LOCALAPPDATA: path.join(home, 'localappdata'),
    TMP: path.join(home, 'tmp'), TEMP: path.join(home, 'tmp'), TMPDIR: path.join(home, 'tmp'),
    XDG_CONFIG_HOME: path.join(home, 'config'), XDG_DATA_HOME: path.join(home, 'data'),
    XDG_STATE_HOME: path.join(home, 'state'), XDG_CACHE_HOME: path.join(home, 'cache'),
  });
  if (profile.provider === 'codex') env.CODEX_HOME = path.join(home, 'codex');
  if (profile.provider === 'claude') Object.assign(env, { CLAUDE_CONFIG_DIR: path.join(home, 'claude'), CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', DISABLE_AUTOUPDATER:'1' });
  if (profile.provider === 'opencode') Object.assign(env, {
    OPENCODE_CONFIG_DIR: path.join(home, 'config', 'opencode'), OPENCODE_DISABLE_AUTOUPDATE: '1', OPENCODE_DISABLE_PROJECT_CONFIG: '1', OPENCODE_PURE: '1',
  });
  if (profile.provider === 'github') Object.assign(env, { GH_CONFIG_DIR: path.join(home, 'github'), GH_HOST: 'github.com', GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1', GH_NO_EXTENSION_UPDATE_NOTIFIER: '1' });
  return freeze(env);
}

/** Include these in native execution argv too, so Codex cannot fall back to the OS keyring. */
export function providerAccountArguments(kind: AccountProvider): readonly string[] {
  provider(kind);
  return freeze(kind === 'codex' ? ['-c', 'cli_auth_credentials_store="file"'] : []);
}

export class AccountManager {
  readonly registryPath: string;
  readonly managedHomeRoot: string;
  readonly repositoryRoot: string;
  private readonly lockTimeoutMs: number;

  private constructor(options: AccountManagerOptions) {
    keys(options, ['registryPath', 'managedHomeRoot', 'repositoryRoot', 'lockTimeoutMs'], ['registryPath', 'managedHomeRoot', 'repositoryRoot']);
    this.registryPath = absolute(options.registryPath);
    this.managedHomeRoot = absolute(options.managedHomeRoot);
    this.repositoryRoot = absolute(options.repositoryRoot);
    invariant(!inside(this.repositoryRoot, this.managedHomeRoot) && !inside(this.managedHomeRoot, this.repositoryRoot), 'managed home root must be outside repository');
    invariant(!inside(this.managedHomeRoot, this.registryPath), 'registry must be outside native auth homes');
    invariant(this.managedHomeRoot !== path.parse(this.managedHomeRoot).root, 'dedicated managed home root required');
    this.lockTimeoutMs = options.lockTimeoutMs ?? 5000;
    invariant(Number.isInteger(this.lockTimeoutMs) && this.lockTimeoutMs >= 0 && this.lockTimeoutMs <= 60000, 'invalid account lock timeout');
  }

  static async open(options: AccountManagerOptions): Promise<AccountManager> {
    const manager = new AccountManager(options);
    directory(manager.repositoryRoot);
    directory(path.dirname(manager.registryPath), true);
    await manager.locked(() => {
      if (regular(manager.registryPath, true)) { manager.read(); return; }
      const existing = stat(manager.managedHomeRoot);
      if (existing) { directory(manager.managedHomeRoot); privateOwner(existing); invariant(readdirSync(manager.managedHomeRoot).length === 0, 'refusing to adopt an unowned auth root'); }
      directory(manager.managedHomeRoot, true);
      privateOwner(stat(manager.managedHomeRoot)!);
      const registry: Registry = { schema: 1, registryId: randomUUID(), hostKey, managedHomeRoot: manager.managedHomeRoot, profiles: [], defaults: [], executions: [], sessions: [] };
      writeNew(path.join(manager.managedHomeRoot, ownerFile), { schema: 1, registryId: registry.registryId, hostKey });
      manager.write(registry);
    });
    Object.freeze(manager);
    return manager;
  }

  private async locked<T>(action: () => T): Promise<T> {
    const lockPath = this.registryPath + '.lock', started = Date.now(), token = randomUUID();
    directory(path.dirname(this.registryPath));
    for (;;) {
      try { mkdirSync(lockPath, { mode: 0o700 }); break; }
      catch (error) {
        if (code(error) !== 'EEXIST') throw new Error('account lock creation failed');
        const found = stat(lockPath);
        invariant(!found || found.isDirectory() && !found.isSymbolicLink(), 'unsafe account lock');
        invariant(Date.now() - started < this.lockTimeoutMs, 'account registry locked; inspect owner, never steal a stale lock automatically');
        await delay(10);
      }
    }
    const owned = stat(lockPath)!;
    const ownerPath = path.join(lockPath, 'owner.json');
    try {
      writeNew(ownerPath, { token, pid: process.pid, createdAt: Date.now() });
      return action();
    } finally {
      const current = stat(lockPath);
      invariant(current?.isDirectory() && !current.isSymbolicLink() && current.dev === owned.dev && current.ino === owned.ino, 'account lock ownership changed; preserved');
      const owner = json(ownerPath);
      keys(owner, ['token', 'pid', 'createdAt']);
      invariant(owner.token === token, 'account lock ownership changed; preserved');
      unlinkSync(ownerPath); rmdirSync(lockPath);
      // Yield after releasing, before the caller can reacquire in a tight loop.
      // Waiting OS processes use the same interval; keep the existing bounded timeout.
      await delay(10);
    }
  }

  private validate(registry: unknown): asserts registry is Registry {
    keys(registry, ['schema', 'registryId', 'hostKey', 'managedHomeRoot', 'profiles', 'defaults', 'executions', 'sessions']);
    invariant(registry.schema === 1 && typeof registry.registryId === 'string' && /^[a-f0-9-]{36}$/.test(registry.registryId), 'unsupported account registry');
    invariant(registry.hostKey === hostKey && registry.managedHomeRoot === this.managedHomeRoot, 'account registry belongs to a different host or root');
    invariant(Array.isArray(registry.profiles) && Array.isArray(registry.defaults) && Array.isArray(registry.executions) && Array.isArray(registry.sessions), 'invalid account collections');
    const ids = new Set<string>();
    for (const item of registry.profiles) {
      keys(item, ['id', 'provider', 'model', 'home', 'createdAt', 'updatedAt', 'revision', 'status']);
      identifier(item.id); provider(item.provider); timestamp(item.createdAt); timestamp(item.updatedAt);
      model(item.model, item.provider);
      invariant(!ids.has(item.id), 'duplicate account profile'); ids.add(item.id);
      invariant(item.home === managedProfileHome(this.managedHomeRoot, item.provider, item.id), 'account home ownership mismatch');
      invariant(Number.isSafeInteger(item.revision) && Number(item.revision) > 0, 'invalid profile revision');
      validateStatus(item.status);
    }
    const profiles = registry.profiles as AccountProfile[];
    const find = (id: unknown, kind: unknown) => profiles.find(p => p.id === id && p.provider === kind);
    const defaults = new Set<string>();
    for (const item of registry.defaults) {
      keys(item, ['provider', 'profileId', 'project', 'role']); provider(item.provider); identifier(item.profileId);
      if (item.project !== null) identifier(item.project);
      if (item.role !== null) role(item.role);
      invariant(find(item.profileId, item.provider), 'default references unknown account');
      const key = JSON.stringify([item.provider, item.project, item.role]);
      invariant(!defaults.has(key), 'duplicate account default'); defaults.add(key);
    }
    const executions = new Set<string>();
    for (const item of registry.executions) {
      keys(item, ['executionId', 'provider', 'profileId', 'model', 'home', 'project', 'role', 'selectedBy', 'boundAt', 'profileRevision', 'status', 'resumeSessionId']);
      identifier(item.executionId); provider(item.provider); identifier(item.profileId); timestamp(item.boundAt);
      model(item.model, item.provider);
      if (item.project !== null) identifier(item.project);
      if (item.role !== null) role(item.role);
      if (item.resumeSessionId !== null) sessionIdentifier(item.resumeSessionId);
      invariant(!executions.has(item.executionId), 'duplicate execution binding'); executions.add(item.executionId);
      invariant(item.home === find(item.profileId, item.provider)?.home, 'execution home ownership mismatch');
      invariant(['explicit', 'project-role', 'project', 'role', 'selected', 'session'].includes(item.selectedBy as string), 'invalid selection source');
      invariant(Number.isSafeInteger(item.profileRevision) && Number(item.profileRevision) > 0, 'invalid bound revision');
      validateStatus(item.status);
    }
    const sessions = new Set<string>();
    for (const item of registry.sessions) {
      keys(item, ['provider', 'sessionId', 'profileId', 'executionId']); provider(item.provider); sessionIdentifier(item.sessionId); identifier(item.profileId); identifier(item.executionId);
      const execution = (registry.executions as ExecutionAccount[]).find(e => e.executionId === item.executionId);
      invariant(execution?.profileId === item.profileId && execution.provider === item.provider, 'session account ownership mismatch');
      const key = JSON.stringify([item.provider, item.sessionId]);
      invariant(!sessions.has(key), 'duplicate session binding'); sessions.add(key);
    }
  }

  private read(): Registry {
    directory(this.repositoryRoot);
    directory(this.managedHomeRoot);
    privateOwner(stat(this.managedHomeRoot)!);
    const registry = json(this.registryPath); this.validate(registry);
    const marker = json(path.join(this.managedHomeRoot, ownerFile));
    keys(marker, ['schema', 'registryId', 'hostKey']);
    invariant(marker.schema === 1 && marker.registryId === registry.registryId && marker.hostKey === hostKey, 'managed auth root ownership mismatch');
    return registry;
  }

  private write(registry: Registry): void {
    this.validate(registry);
    regular(this.registryPath, true);
    invariant(Buffer.byteLength(JSON.stringify(registry)) <= maxRegistryBytes, 'account registry size exceeded');
    const temporary = this.registryPath + '.' + randomUUID() + '.tmp';
    writeNew(temporary, registry);
    try { regular(this.registryPath, true); renameSync(temporary, this.registryPath); }
    catch { if (existsSync(temporary)) unlinkSync(temporary); throw new Error('atomic account registry write failed'); }
  }

  private async transaction<T>(action: (registry: Registry) => T, write = true): Promise<T> {
    return this.locked(() => {
      const registry = this.read(), result = action(registry);
      if (write) this.write(registry);
      return copy(result);
    });
  }

  private profile(registry: Registry, id: string): AccountProfile {
    identifier(id);
    const profile = registry.profiles.find(p => p.id === id);
    invariant(profile, 'account profile not found');
    this.checkHome(profile);
    return profile;
  }

  private checkHome(profile: Pick<AccountProfile, 'provider' | 'home'>): void {
    directory(profile.home); privateOwner(stat(profile.home)!);
    const env = profileEnvironment(profile, {});
    // Only generated directory values are inspected; native credential files are never opened.
    for (const [key, value] of Object.entries(env)) if (key.endsWith('_HOME') || key.endsWith('_DIR') || ['HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'TEMP', 'TMP', 'TMPDIR'].includes(key)) directory(value);
    inspectNativePaths(profile);
  }

  async register(input: { id: string; provider: AccountProvider; model?: string | null }): Promise<AccountProfile> {
    keys(input, ['id', 'provider', 'model'], ['id', 'provider']); identifier(input.id); provider(input.provider); model(input.model ?? null, input.provider);
    return this.transaction(registry => {
      invariant(!registry.profiles.some(p => p.id === input.id), 'account profile already registered');
      const home = managedProfileHome(this.managedHomeRoot, input.provider, input.id);
      directory(path.dirname(home), true);
      invariant(!stat(home), 'refusing to adopt an existing profile home');
      mkdirSync(home, { mode: 0o700 });
      const now = Date.now();
      const profile: AccountProfile = { id: input.id, provider: input.provider, model: input.model ?? null, home, createdAt: now, updatedAt: now, revision: 1, status: initialStatus() };
      const env = profileEnvironment(profile, {});
      for (const [key, value] of Object.entries(env)) if (key.endsWith('_HOME') || key.endsWith('_DIR') || ['HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'TEMP', 'TMP', 'TMPDIR'].includes(key)) directory(value, true);
      registry.profiles.push(profile);
      return profile;
    });
  }

  async list(): Promise<readonly AccountProfile[]> { return this.transaction(r => r.profiles.map(p => this.profile(r, p.id)), false); }
  async selections(): Promise<readonly AccountSelection[]> { return this.transaction(r => r.defaults, false); }
  async setModel(profileId: string, selectedModel: string | null): Promise<AccountProfile> {
    return this.transaction(registry => {
      const profile = this.profile(registry, profileId); model(selectedModel, profile.provider);
      profile.model = selectedModel; profile.revision++; profile.updatedAt = Date.now();
      return profile;
    });
  }
  async select(profileId: string): Promise<AccountSelection> { return this.setDefault({ profileId }); }
  async clearSelection(kind:AccountProvider):Promise<void> {
    provider(kind);
    await this.transaction(registry=>{registry.defaults=registry.defaults.filter(s=>s.provider!==kind||s.project!==null||s.role!==null);});
  }
  async setDefault(input: { profileId: string; project?: string; role?: Role }): Promise<AccountSelection> {
    keys(input, ['profileId', 'project', 'role'], ['profileId']); identifier(input.profileId);
    if (input.project !== undefined) identifier(input.project);
    if (input.role !== undefined) role(input.role);
    return this.transaction(registry => {
      const profile = this.profile(registry, input.profileId);
      const selection: AccountSelection = { profileId: profile.id, provider: profile.provider, project: input.project ?? null, role: input.role ?? null };
      registry.defaults = registry.defaults.filter(s => !(s.provider === selection.provider && s.project === selection.project && s.role === selection.role));
      registry.defaults.push(selection);
      return selection;
    });
  }

  async setAvailability(profileId: string, update: AvailabilityUpdate, expectedRevision?:number): Promise<AccountProfile> {
    keys(update, ['disabled', 'expiresAt', 'quota', 'quotaResetAt'], []);
    return this.transaction(registry => {
      const profile = this.profile(registry, profileId);
      invariant(expectedRevision===undefined||profile.revision===expectedRevision,'stale account availability; repeat explicitly');
      const status = { ...profile.status, ...update }; validateStatus(status);
      profile.status = status; profile.revision++; profile.updatedAt = Date.now();
      return profile;
    });
  }

  async recordCheck(profileId: string, check: AccountCheck, expectedRevision?: number): Promise<AccountProfile> {
    keys(check, ['authentication', 'source', 'identity', 'expiresAt'], ['authentication', 'source']);
    invariant(['local-cli', 'live-identity'].includes(check.source), 'explicit authentication check required');
    if (check.identity !== undefined) invariant(typeof check.identity === 'string' && check.identity.length > 0 && check.identity.length <= 4096, 'invalid identity metadata');
    return this.transaction(registry => {
      const profile = this.profile(registry, profileId);
      invariant(expectedRevision === undefined || profile.revision === expectedRevision, 'stale account check; repeat explicitly');
      const identity = check.authentication === 'authenticated' && check.identity !== undefined
        ? { fingerprint: createHash('sha256').update(`${registry.registryId}\0${profile.provider}\0${check.identity}`).digest('hex') } : null;
      const status: AccountStatus = { ...profile.status, authentication: check.authentication, source: check.source, checkedAt: Date.now(), identity,
        expiresAt: check.expiresAt === undefined ? profile.status.expiresAt : check.expiresAt };
      validateStatus(status);
      profile.status = status; profile.revision++; profile.updatedAt = Date.now();
      return profile;
    });
  }

  async bindExecution(input: RunAccountSelection): Promise<ExecutionAccount> {
    keys(input, ['executionId', 'provider', 'project', 'role', 'profileId', 'model', 'sessionId'], ['executionId', 'provider']);
    identifier(input.executionId); provider(input.provider);
    if (input.model !== undefined) model(input.model, input.provider);
    if (input.project !== undefined) identifier(input.project);
    if (input.role !== undefined) role(input.role);
    if (input.profileId !== undefined) identifier(input.profileId);
    if (input.sessionId !== undefined) sessionIdentifier(input.sessionId);
    return this.transaction(registry => {
      const project = input.project ?? null, taskRole = input.role ?? null;
      const existing = registry.executions.find(e => e.executionId === input.executionId);
      if (existing) {
        invariant(existing.provider === input.provider && existing.project === project && existing.role === taskRole
          && (input.profileId === undefined || input.profileId === existing.profileId)
          && (input.model === undefined || input.model === existing.model)
          && (input.sessionId === undefined || input.sessionId === existing.resumeSessionId), 'immutable execution account conflict');
        this.checkHome(existing);
        return existing;
      }
      let selectedBy: SelectionSource = 'explicit', profileId = input.profileId, resumedModel: string | null | undefined;
      if (input.sessionId !== undefined) {
        const session = registry.sessions.find(s => s.provider === input.provider && s.sessionId === input.sessionId);
        invariant(session, 'unknown session; refusing cross-account resume');
        invariant(profileId === undefined || profileId === session.profileId, 'session belongs to a different account');
        resumedModel = registry.executions.find(e => e.executionId === session.executionId)!.model;
        invariant(input.model === undefined || input.model === resumedModel, 'immutable session model conflict');
        profileId = session.profileId; selectedBy = 'session';
      }
      if (profileId === undefined) {
        const candidates: [string | null, Role | null, SelectionSource][] = [];
        if (project !== null && taskRole !== null) candidates.push([project, taskRole, 'project-role']);
        if (project !== null) candidates.push([project, null, 'project']);
        if (taskRole !== null) candidates.push([null, taskRole, 'role']);
        candidates.push([null, null, 'selected']);
        for (const [p, r, source] of candidates) {
          const choice = registry.defaults.find(s => s.provider === input.provider && s.project === p && s.role === r);
          if (choice) { profileId = choice.profileId; selectedBy = source; break; }
        }
      }
      invariant(profileId !== undefined, 'no account selected; explicit selection required');
      const profile = this.profile(registry, profileId);
      invariant(profile.provider === input.provider, 'selected account provider mismatch');
      const blocked = accountBlockReason(profile.status);
      invariant(blocked === null, `account blocked: ${blocked}; no automatic switching or purchase`);
      const selectedModel = resumedModel !== undefined ? resumedModel : input.model === undefined ? profile.model : input.model;
      const snapshot: ExecutionAccount = { executionId: input.executionId, provider: profile.provider, profileId: profile.id, model: selectedModel, home: profile.home,
        project, role: taskRole, selectedBy, boundAt: Date.now(), profileRevision: profile.revision, status: structuredClone(profile.status), resumeSessionId: input.sessionId ?? null };
      registry.executions.push(snapshot);
      return snapshot;
    });
  }

  async execution(executionId: string): Promise<ExecutionAccount> {
    identifier(executionId);
    return this.transaction(registry => {
      const binding = registry.executions.find(e => e.executionId === executionId);
      invariant(binding, 'execution binding not found'); this.checkHome(binding); return binding;
    }, false);
  }
  async bindSession(executionId: string, sessionId: string): Promise<SessionAccount> {
    identifier(executionId); sessionIdentifier(sessionId);
    return this.transaction(registry => {
      const execution = registry.executions.find(e => e.executionId === executionId);
      invariant(execution, 'execution binding not found'); this.checkHome(execution);
      const existing = registry.sessions.find(s => s.provider === execution.provider && s.sessionId === sessionId);
      if (existing) {
        invariant(existing.profileId === execution.profileId
          && (existing.executionId === executionId || execution.resumeSessionId === sessionId), 'immutable session account conflict');
        return existing;
      }
      invariant(!registry.sessions.some(s => s.executionId === executionId), 'execution already has a session');
      invariant(execution.resumeSessionId === null || execution.resumeSessionId === sessionId, 'resumed execution session conflict');
      const binding: SessionAccount = { executionId, sessionId, profileId: execution.profileId, provider: execution.provider };
      registry.sessions.push(binding); return binding;
    });
  }
  async executionEnvironment(executionId: string, inherited: NodeJS.ProcessEnv = process.env): Promise<Readonly<Record<string, string>>> {
    return profileEnvironment(await this.execution(executionId), inherited);
  }

  async authPlan(profileId: string, action: 'login' | 'check', inherited: NodeJS.ProcessEnv = process.env): Promise<AuthCommandPlan> {
    invariant(action === 'login' || action === 'check', 'unsupported auth action');
    return this.transaction(registry => {
      const profile = this.profile(registry, profileId), login = action === 'login';
      const env = { ...profileEnvironment(profile, inherited) };
      if (login) delete env.GH_PROMPT_DISABLED;
      if (login && process.platform==='linux' && existsSync('/usr/bin/wslview') && /^\/run\/WSL\/[0-9]+_interop$/.test(inherited.WSL_INTEROP??'')) {
        env.BROWSER='/usr/bin/wslview';env.WSL_INTEROP=inherited.WSL_INTEROP!;
        if(inherited.WSL_DISTRO_NAME)env.WSL_DISTRO_NAME=inherited.WSL_DISTRO_NAME;
      }
      let command: string = profile.provider, args: string[], evidence: AuthCommandPlan['evidence'] = 'local-cli';
      if (profile.provider === 'codex') args = [...providerAccountArguments(profile.provider), 'login', ...(login ? ['--device-auth'] : ['status'])];
      else if (profile.provider === 'claude') args = ['auth', login ? 'login' : 'status', ...(login ? ['--claudeai'] : ['--json'])];
      else if (profile.provider === 'opencode') {
        if(!login&&profile.model?.startsWith('opencode-go/')){command=process.execPath;args=[fileURLToPath(new URL('./opencode-go.js',import.meta.url))];evidence='live-identity';}
        else {args = ['auth', login ? 'login' : 'list']; evidence = 'inventory-only';}
      }
      else {
        command = 'gh'; evidence = 'live-identity';
        args = login ? ['auth', 'login', '--hostname', 'github.com', '--git-protocol', 'https', '--web', '--insecure-storage', '--scopes', 'project']
          : ['api', '--hostname', 'github.com', '--method', 'GET', 'user', '--jq', '{login: .login, id: .id}'];
      }
      return { provider: profile.provider, profileId: profile.id, action, command, args, cwd: profile.home, env, shell: false,
        interactive: login, evidence, timeoutMs: login ? 300000 : 15000, maxOutputBytes: 65536 };
    }, false);
  }

  /** Only executes an explicit check through a caller-owned bounded process runner. Never logs raw results. */
  async check(profileId: string, runner: AuthCheckRunner): Promise<AccountProfile> {
    const profile = await this.transaction(r => this.profile(r, profileId), false);
    const plan = await this.authPlan(profileId, 'check');
    let result: AuthCommandResult;
    try {
      result = await runner(plan);
      invariant(typeof result?.stdout === 'string' && (result.stderr === undefined || typeof result.stderr === 'string')
        && (result.exitCode === null || Number.isInteger(result.exitCode))
        && Buffer.byteLength(result.stdout) + Buffer.byteLength(result.stderr ?? '') <= plan.maxOutputBytes, 'invalid or oversized account check output');
    } catch {
      await this.recordCheck(profileId, { authentication: 'unknown', source: plan.evidence === 'live-identity' ? 'live-identity' : 'local-cli' }, profile.revision);
      throw new Error('account check failed or oversized; raw diagnostics withheld');
    }
    const observation: AccountCheck = { authentication: 'unknown', source: plan.evidence === 'live-identity' ? 'live-identity' : 'local-cli' };
    // Inventory, exit 0 alone and auth-file existence never establish authentication.
    if (profile.provider === 'codex') {
      const message = (result.stdout + '\n' + (result.stderr ?? '')).trim();
      if (result.exitCode === 0 && message === 'Logged in using ChatGPT') observation.authentication = 'authenticated';
      else if (result.exitCode === 1 && message === 'Not logged in') observation.authentication = 'unauthenticated';
    } else if (profile.provider === 'claude' || profile.provider === 'github') {
      let value: Record<string, unknown> = {};
      try { const parsed: unknown = JSON.parse(result.stdout); if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) value = parsed as Record<string, unknown>; } catch { /* unknown, not an auth claim */ }
      if (profile.provider === 'claude') {
        if (value.configDirectory === plan.env.CLAUDE_CONFIG_DIR) {
          if (result.exitCode === 0 && value.loggedIn === true && value.authMethod === 'claude.ai') {
            observation.authentication = 'authenticated';
            if (typeof value.email === 'string') observation.identity = value.email;
            if (typeof value.loginExpiresAt === 'string' && Number.isSafeInteger(Date.parse(value.loginExpiresAt))) observation.expiresAt = Date.parse(value.loginExpiresAt);
          } else if (value.loggedIn === false && result.exitCode === 1) observation.authentication = 'unauthenticated';
        }
      } else if (result.exitCode === 0 && typeof value.login === 'string' && /^[a-zA-Z0-9-]{1,39}$/.test(value.login)
        && typeof value.id === 'number' && Number.isSafeInteger(value.id) && value.id > 0) {
        observation.authentication = 'authenticated'; observation.identity = String(value.id);
      }
    }
    let goQuota:QuotaState|undefined;
    if(profile.provider==='opencode'&&profile.model?.startsWith('opencode-go/')&&plan.evidence==='live-identity'){
      try{const value=JSON.parse(result.stdout);
        if(value.provider==='opencode-go'&&value.httpStatus===200&&result.exitCode===0&&value.authentication==='authenticated'&&['available','exhausted'].includes(value.quota)){
          observation.authentication='authenticated';goQuota=value.quota;
        }else if(value.provider==='opencode-go'&&value.httpStatus===401&&result.exitCode===1&&value.authentication==='unauthenticated')observation.authentication='unauthenticated';
      }catch{ /* fail closed without retaining diagnostics */ }
    }
    const checked=await this.recordCheck(profileId, observation, profile.revision);
    return goQuota?this.setAvailability(profileId,{quota:goQuota},checked.revision):checked;
  }
}
