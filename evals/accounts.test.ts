import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync, linkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  AccountManager, accountBlockReason, managedProfileHome, profileEnvironment, providerAccountArguments,
  type AccountManagerOptions, type AccountProvider,
} from '../runtime/accounts.js';

async function fixture(t: test.TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'uah-accounts-'));
  const repositoryRoot = join(root, 'repo'); mkdirSync(repositoryRoot);
  const options: AccountManagerOptions = { registryPath: join(root, 'metadata', 'registry.json'), managedHomeRoot: join(root, 'homes'), repositoryRoot };
  const manager = await AccountManager.open(options);
  // The exact mkdtemp result is owned by this test; no real credential material is used.
  t.after(() => rmSync(root, { recursive: true }));
  return { root, options, manager };
}
async function ready(manager: AccountManager, id: string, provider: AccountProvider = 'codex') {
  await manager.register({ id, provider });
  return manager.recordCheck(id, { authentication: 'authenticated', source: 'live-identity', identity: 'synthetic-fixture-identity' });
}
function raw(options: AccountManagerOptions): string { return readFileSync(options.registryPath, 'utf8'); }

test('profiles start unknown; auth-file existence and single-profile registration never imply readiness or selection', async t => {
  const { manager } = await fixture(t);
  const p = await manager.register({ id: 'personal', provider: 'codex' });
  writeFileSync(join(p.home, 'codex', 'auth.json'), '{"access_token":"synthetic-private-value"}');
  assert.equal((await manager.list())[0].status.authentication, 'unknown');
  await assert.rejects(manager.bindExecution({ executionId: 'run-a', provider: 'codex' }), /no account selected/);
  await manager.select('personal');
  await assert.rejects(manager.bindExecution({ executionId: 'run-a', provider: 'codex' }), /authentication-required/);
  assert.equal(accountBlockReason(p.status), 'authentication-required');
});

test('full environment replacement isolates each provider and strips mixed-case inherited secrets and config overrides', async t => {
  const { manager, options } = await fixture(t);
  const inherited = {
    PATH: 'synthetic-safe-path', SystemRoot: 'C:\\Windows', LANG: 'en_US.UTF-8',
    OPENAI_API_KEY: 'synthetic-openai', codex_access_token: 'synthetic-codex', ANTHROPIC_API_KEY: 'synthetic-anthropic',
    CLAUDE_CODE_OAUTH_TOKEN: 'synthetic-oauth', GH_TOKEN: 'synthetic-gh', github_token: 'synthetic-github',
    GH_ENTERPRISE_TOKEN: 'synthetic-enterprise', AWS_PROFILE: 'synthetic-aws', GOOGLE_APPLICATION_CREDENTIALS: '/other/credentials',
    OPENCODE_CONFIG_CONTENT: '{"secret":"synthetic-inline"}', OPENCODE_SERVER_PASSWORD: 'synthetic-server',
    CODEX_HOME: '/other/codex', CLAUDE_CONFIG_DIR: '/other/claude', GH_CONFIG_DIR: '/other/gh', HOME: '/other/home',
    NODE_OPTIONS: '--require=/other/inject.cjs', ANTHROPIC_BASE_URL: 'https://other.invalid', CUSTOM_API_KEY: 'synthetic-custom',
    LC_OPENAI_API_KEY: 'synthetic-misnamed-token',
  };
  for (const provider of ['codex', 'claude', 'opencode', 'github'] as const) {
    const p = await ready(manager, provider, provider);
    const plan = await manager.authPlan(p.id, 'check', inherited);
    assert.equal(plan.env.PATH, inherited.PATH); assert.equal(plan.env.SystemRoot, inherited.SystemRoot);
    assert.equal(plan.env.HOME, p.home); assert.equal(plan.env.USERPROFILE, p.home);
    assert.equal(plan.env.XDG_STATE_HOME, join(p.home, 'state'));
    for (const [name, value] of Object.entries(inherited)) {
      if (!['PATH', 'SystemRoot', 'LANG'].includes(name)) assert.notEqual(plan.env[name], value, name);
    }
    if (provider === 'codex') assert.equal(plan.env.CODEX_HOME, join(p.home, 'codex'));
    if (provider === 'claude') assert.equal(plan.env.CLAUDE_CONFIG_DIR, join(p.home, 'claude'));
    if (provider === 'github') assert.equal(plan.env.GH_CONFIG_DIR, join(p.home, 'github'));
    if (provider === 'opencode') {
      assert.equal(plan.env.XDG_CONFIG_HOME, join(p.home, 'config'));
      assert.equal(plan.env.XDG_DATA_HOME, join(p.home, 'data'));
      assert.equal(plan.env.OPENCODE_CONFIG_DIR, join(p.home, 'config', 'opencode'));
    }
    assert(!raw(options).includes('synthetic-openai')); assert(!raw(options).includes('synthetic-fixture-identity'));
  }
  assert.equal(inherited.GH_TOKEN, 'synthetic-gh');
});

test('two accounts of the same provider use disjoint native homes without reading or copying credentials', async t => {
  const { manager, options } = await fixture(t);
  const a = await ready(manager, 'personal'), b = await ready(manager, 'team');
  const auth = join(a.home, 'codex', 'auth.json'); writeFileSync(auth, 'synthetic-personal-auth');
  const before = readFileSync(auth, 'utf8');
  const pa = await manager.authPlan('personal', 'check'), pb = await manager.authPlan('team', 'check');
  assert.notEqual(pa.env.CODEX_HOME, pb.env.CODEX_HOME);
  assert.deepEqual(readdirSync(join(b.home, 'codex')), []);
  assert.equal(readFileSync(auth, 'utf8'), before); assert(!raw(options).includes(before));
});

test('explicit selection, project-role, project, role and selected defaults have deterministic precedence', async t => {
  const { manager } = await fixture(t);
  for (const id of ['selected', 'role-default', 'project-default', 'project-role', 'explicit']) await ready(manager, id);
  await manager.select('selected');
  await manager.setDefault({ profileId: 'role-default', role: 'builder' });
  await manager.setDefault({ profileId: 'project-default', project: 'demo' });
  await manager.setDefault({ profileId: 'project-role', project: 'demo', role: 'builder' });
  const cases = [
    { executionId: 'a', project: 'demo', role: 'builder' as const, profileId: 'explicit', expected: 'explicit', source: 'explicit' },
    { executionId: 'b', project: 'demo', role: 'builder' as const, expected: 'project-role', source: 'project-role' },
    { executionId: 'c', project: 'demo', role: 'planner' as const, expected: 'project-default', source: 'project' },
    { executionId: 'd', project: 'another', role: 'builder' as const, expected: 'role-default', source: 'role' },
    { executionId: 'e', project: 'another', role: 'planner' as const, expected: 'selected', source: 'selected' },
  ];
  for (const { expected, source, ...input } of cases) {
    const result = await manager.bindExecution({ ...input, provider: 'codex' });
    assert.equal(result.profileId, expected); assert.equal(result.selectedBy, source);
  }
  await assert.rejects(manager.bindExecution({ executionId: 'f', provider: 'claude', profileId: 'explicit' }), /provider mismatch/);
  await assert.rejects(manager.bindExecution({ executionId: 'g', provider: 'claude' }), /no account selected/);
});

test('execution snapshots stay deeply immutable across selection, status, session and manager restart changes', async t => {
  const { manager, options } = await fixture(t);
  await ready(manager, 'personal'); await ready(manager, 'team'); await manager.select('personal');
  const a = await manager.bindExecution({ executionId: 'run-a', provider: 'codex', project: 'demo', role: 'builder' });
  assert(Object.isFrozen(a)); assert(Object.isFrozen(a.status)); assert(Object.isFrozen(a.status.identity));
  assert.throws(() => { a.profileId = 'team'; }, TypeError);
  await manager.bindSession('run-a', 'session-123');
  await manager.select('team');
  await manager.setAvailability('personal', { disabled: true, quota: 'exhausted', expiresAt: 1 });
  const reopened = await AccountManager.open(options);
  assert.deepEqual(await reopened.execution('run-a'), a);
  assert.deepEqual(await reopened.bindExecution({ executionId: 'run-a', provider: 'codex', project: 'demo', role: 'builder' }), a);
  assert.equal((await reopened.executionEnvironment('run-a')).CODEX_HOME, join(a.home, 'codex'));
  assert.equal((await reopened.bindExecution({ executionId: 'run-b', provider: 'codex' })).profileId, 'team');
  await assert.rejects(reopened.bindExecution({ executionId: 'run-a', provider: 'codex', project: 'demo', role: 'builder', profileId: 'team' }), /immutable/);
});

test('session resume keeps its account despite default changes and rejects cross-account reassignment', async t => {
  const { manager } = await fixture(t);
  await ready(manager, 'personal'); await ready(manager, 'team'); await manager.select('personal');
  await manager.bindExecution({ executionId: 'first', provider: 'codex' });
  const session = await manager.bindSession('first', 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee');
  await manager.select('team');
  const resumed = await manager.bindExecution({ executionId: 'resume', provider: 'codex', sessionId: session.sessionId });
  assert.equal(resumed.profileId, 'personal'); assert.equal(resumed.selectedBy, 'session');
  assert.deepEqual(await manager.bindSession('resume', session.sessionId), session);
  await manager.bindExecution({ executionId: 'other', provider: 'codex' });
  await assert.rejects(manager.bindSession('other', session.sessionId), /immutable session/);
  await assert.rejects(manager.bindExecution({ executionId: 'bad', provider: 'codex', profileId: 'team', sessionId: session.sessionId }), /different account/);
  await assert.rejects(manager.bindExecution({ executionId: 'unknown', provider: 'codex', sessionId: 'not-registered' }), /unknown session/);
  await assert.rejects(manager.bindSession('first', 'another-session'), /already has a session/);
  await manager.setAvailability('personal', { quota: 'exhausted' });
  await assert.rejects(manager.bindExecution({ executionId: 'blocked-resume', provider: 'codex', sessionId: session.sessionId }), /quota-exhausted/);
});

test('expiry, quota and disabled blocks never switch to a healthy fallback or reset automatically', async t => {
  const { manager } = await fixture(t);
  await ready(manager, 'fallback'); await ready(manager, 'blocked'); await manager.select('fallback');
  await manager.setDefault({ profileId: 'blocked', project: 'demo' });
  await manager.setAvailability('blocked', { expiresAt: 1 });
  await assert.rejects(manager.bindExecution({ executionId: 'expired', provider: 'codex', project: 'demo' }), /expired.*no automatic/);
  await manager.setAvailability('blocked', { expiresAt: null, quota: 'exhausted', quotaResetAt: 1 });
  await assert.rejects(manager.bindExecution({ executionId: 'quota', provider: 'codex', project: 'demo' }), /quota-exhausted/);
  await manager.recordCheck('blocked', { authentication: 'authenticated', source: 'live-identity' });
  await assert.rejects(manager.bindExecution({ executionId: 'quota-again', provider: 'codex', project: 'demo' }), /quota-exhausted/);
  await manager.setAvailability('blocked', { quota: 'available', disabled: true });
  await assert.rejects(manager.bindExecution({ executionId: 'disabled', provider: 'codex', project: 'demo' }), /disabled/);
  await manager.setAvailability('blocked', { disabled: false });
  assert.equal((await manager.bindExecution({ executionId: 'usable', provider: 'codex', project: 'demo' })).profileId, 'blocked');
});

test('unknown metadata fields and raw credentials are rejected without echo or serialization; identity is salted', async t => {
  const { manager, options } = await fixture(t);
  const secret = 'SYNTHETIC-DO-NOT-SERIALIZE';
  await assert.rejects(manager.register({ id: 'personal', provider: 'codex', token: secret } as never), error => !String(error).includes(secret));
  await manager.register({ id: 'personal', provider: 'codex' });
  const before = raw(options);
  await assert.rejects(manager.setAvailability('personal', { accessToken: secret } as never), /metadata fields/);
  await assert.rejects(manager.recordCheck('personal', { authentication: 'authenticated', source: 'live-identity', auth: { token: secret } } as never), /metadata fields/);
  assert.equal(raw(options), before);
  const p = await manager.recordCheck('personal', { authentication: 'authenticated', source: 'live-identity', identity: secret });
  assert.match(p.status.identity!.fingerprint, /^[a-f0-9]{64}$/);
  assert(!raw(options).includes(secret)); assert(!JSON.stringify(p).includes(secret));
  const other = await fixture(t); await other.manager.register({ id: 'personal', provider: 'codex' });
  const q = await other.manager.recordCheck('personal', { authentication: 'authenticated', source: 'live-identity', identity: secret });
  assert.notEqual(p.status.identity!.fingerprint, q.status.identity!.fingerprint);
});

test('safe plans use isolated cwd/env, shell-free argv and no token-printing or purchase commands', async t => {
  const { manager } = await fixture(t);
  for (const provider of ['codex', 'claude', 'opencode', 'github'] as const) {
    const p = await manager.register({ id: provider, provider });
    const login = await manager.authPlan(p.id, 'login');
    const check = await manager.authPlan(p.id, 'check');
    assert.equal(login.cwd, p.home); assert.equal(login.shell, false); assert.equal(login.interactive, true);
    assert.equal(check.interactive, false); assert.equal(check.maxOutputBytes, 65536);
    assert(!check.args.includes('--show-token')); assert(!check.args.includes('--with-token'));
    if (provider === 'codex') {
      assert(login.args.includes('cli_auth_credentials_store="file"'));
      assert.deepEqual(providerAccountArguments(provider), ['-c', 'cli_auth_credentials_store="file"']);
    }
    if (provider === 'claude') { assert(login.args.includes('--claudeai')); assert(!login.args.includes('--console')); }
    if (provider === 'github') {
      assert(login.args.includes('--insecure-storage')); assert.equal(check.command, 'gh'); assert.equal(check.args[0], 'api');
      assert.equal(login.args[login.args.indexOf('--scopes') + 1], 'project');
    }
    if (provider === 'opencode') assert.equal(check.evidence, 'inventory-only');
  }
});

test('explicit provider checks parse different contracts and redact output; OpenCode inventory is never live auth', async t => {
  const { manager, options } = await fixture(t);
  for (const provider of ['codex', 'claude', 'opencode', 'github'] as const) await manager.register({ id: provider, provider });
  const codex = await manager.check('codex', async () => ({ exitCode: 0, stdout: '', stderr: 'Logged in using ChatGPT\n' }));
  assert.equal(codex.status.authentication, 'authenticated'); assert.equal(codex.status.source, 'local-cli');
  const claude = await manager.check('claude', async plan => ({ exitCode: 0, stdout: JSON.stringify({ configDirectory: plan.env.CLAUDE_CONFIG_DIR,
    loggedIn: true, authMethod: 'claude.ai', email: 'synthetic-person@example.invalid', loginExpiresAt: '2099-01-01T00:00:00Z', accessToken: 'synthetic-secret-output' }) }));
  assert.equal(claude.status.authentication, 'authenticated'); assert.equal(claude.status.source, 'local-cli'); assert(claude.status.expiresAt! > Date.now());
  const github = await manager.check('github', async () => ({ exitCode: 0, stdout: '{"login":"synthetic-user","id":123,"token":"synthetic-secret-output"}' }));
  assert.equal(github.status.authentication, 'authenticated'); assert.equal(github.status.source, 'live-identity');
  const opencode = await manager.check('opencode', async () => ({ exitCode: 0, stdout: '2 credentials stored: synthetic-secret-output' }));
  assert.equal(opencode.status.authentication, 'unknown');
  for (const value of ['synthetic-person@example.invalid', 'synthetic-user', 'synthetic-secret-output']) assert(!raw(options).includes(value));
});

test('unknown, failed, mismatched-home and foreign-provider auth responses fail closed', async t => {
  const { manager } = await fixture(t);
  await manager.register({ id: 'codex', provider: 'codex' });
  assert.equal((await manager.check('codex', async () => ({ exitCode: 0, stdout: 'unexpected output' }))).status.authentication, 'unknown');
  assert.equal((await manager.check('codex', async () => ({ exitCode: 1, stdout: 'Not logged in' }))).status.authentication, 'unauthenticated');
  await manager.register({ id: 'claude', provider: 'claude' });
  assert.equal((await manager.check('claude', async () => ({ exitCode: 0, stdout: '{"loggedIn":true,"authMethod":"claude.ai","configDirectory":"/other/account"}' }))).status.authentication, 'unknown');
  assert.equal((await manager.check('claude', async plan => ({ exitCode: 0, stdout: JSON.stringify({ loggedIn: true, authMethod: 'api_key_helper', configDirectory: plan.env.CLAUDE_CONFIG_DIR }) }))).status.authentication, 'unknown');
  await manager.register({ id: 'github', provider: 'github' });
  assert.equal((await manager.check('github', async () => ({ exitCode: 1, stdout: '{"login":"synthetic-user","id":123}' }))).status.authentication, 'unknown');
  await assert.rejects(manager.check('github', async () => { throw new Error('SYNTHETIC-PRIVATE-ERROR'); }), error => !String(error).includes('SYNTHETIC-PRIVATE-ERROR'));
  await assert.rejects(manager.check('github', async () => ({ exitCode: 0, stdout: 'x'.repeat(65537) })), /oversized/);
  await manager.recordCheck('github', { authentication: 'authenticated', source: 'live-identity' });
  await assert.rejects(manager.check('github', async () => { throw new Error('timeout'); }), /check failed/);
  assert.equal((await manager.list()).find(p => p.id === 'github')!.status.authentication, 'unknown');
});

test('a delayed explicit check cannot overwrite a newer status observation', async t => {
  const { manager } = await fixture(t); await ready(manager, 'personal');
  let entered!: () => void, finish!: () => void;
  const running = new Promise<void>(resolve => { entered = resolve; });
  const release = new Promise<void>(resolve => { finish = resolve; });
  const check = manager.check('personal', async () => { entered(); await release; return { exitCode: 0, stdout: 'Logged in using ChatGPT' }; });
  await running;
  await manager.recordCheck('personal', { authentication: 'unauthenticated', source: 'live-identity' });
  finish(); await assert.rejects(check, /stale account check/);
  assert.equal((await manager.list())[0].status.authentication, 'unauthenticated');
});

test('same-process parallel mutations preserve every profile and reject duplicate registration', async t => {
  const { manager, options } = await fixture(t);
  const peer = await AccountManager.open(options);
  await Promise.all(Array.from({ length: 16 }, (_, index) => (index % 2 ? manager : peer).register({ id: `profile-${index}`, provider: 'codex' })));
  assert.equal((await manager.list()).length, 16);
  const duplicate = await Promise.allSettled([manager.register({ id: 'duplicate', provider: 'codex' }), peer.register({ id: 'duplicate', provider: 'codex' })]);
  assert.equal(duplicate.filter(x => x.status === 'fulfilled').length, 1);
  assert.equal((await manager.list()).length, 17);
  assert(!readdirSync(join(options.registryPath, '..')).some(name => name.endsWith('.tmp') || name.endsWith('.lock')));
});

test('independent OS processes share the concurrency lock without lost writes or partial JSON', async t => {
  const { manager, options } = await fixture(t);
  const moduleUrl = new URL('../runtime/accounts.js', import.meta.url).href;
  const source = `import {AccountManager} from ${JSON.stringify(moduleUrl)}; const m=await AccountManager.open(JSON.parse(process.argv[1])); for(let i=0;i<8;i++) await m.register({id:process.argv[2]+'-'+i,provider:'codex'});`;
  const run = (prefix: string) => new Promise<void>((resolveChild, rejectChild) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', source, JSON.stringify(options), prefix], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], timeout: 15000 });
    let errors = ''; child.stderr.on('data', chunk => { errors += String(chunk); });
    child.on('error', rejectChild); child.on('close', exit => exit === 0 ? resolveChild() : rejectChild(new Error(`synthetic writer failed: ${errors}`)));
  });
  let observations = 0, invalidReads = 0;
  const observer = setInterval(() => { try { JSON.parse(raw(options)); observations++; } catch { invalidReads++; } }, 2);
  try { await Promise.all([run('child-a'), run('child-b'), run('child-c')]); } finally { clearInterval(observer); }
  assert(observations > 0); assert.equal(invalidReads, 0);
  assert.equal((await manager.list()).length, 24);
  assert.equal(JSON.parse(raw(options)).profiles.length, 24);
});

test('stale lock is bounded and preserved without PID-based recovery or unsafe writes', async t => {
  const { options } = await fixture(t);
  const before = raw(options), lock = options.registryPath + '.lock';
  mkdirSync(lock, { mode: 0o700 }); writeFileSync(join(lock, 'owner.json'), JSON.stringify({ pid: process.pid, token: 'someone-else', createdAt: 0 }), { mode: 0o600 });
  await assert.rejects(AccountManager.open({ ...options, lockTimeoutMs: 30 }), /registry locked/);
  assert.equal(raw(options), before); assert.match(readFileSync(join(lock, 'owner.json'), 'utf8'), /someone-else/);
});

test('unsafe identifiers, native traversal and repository-owned auth roots are rejected', async t => {
  const { manager, root, options } = await fixture(t);
  for (const id of ['../escape', '..\\escape', 'a/b', 'a\\b', 'CON', 'con', 'lpt1', 'a:stream', 'trailing.', '-option', 'Upper', '__proto__']) {
    await assert.rejects(manager.register({ id, provider: 'codex' }), /identifier/);
  }
  await assert.rejects(AccountManager.open({ ...options, managedHomeRoot: join(options.repositoryRoot, 'homes') }), /outside repository/);
  await assert.rejects(AccountManager.open({ ...options, managedHomeRoot: join(root, 'x') + '/../../escape' }), /unsafe/);
  await assert.rejects(AccountManager.open({ ...options, managedHomeRoot: options.repositoryRoot }), /outside repository/);
  await assert.rejects(AccountManager.open({ ...options, registryPath: join(options.managedHomeRoot, 'registry.json') }), /outside native/);
  await assert.rejects(manager.bindExecution({ executionId: 'valid', provider: 'codex', sessionId: '../escape' }), /session identifier/);
});

test('Windows and POSIX path construction has no host-dependent separators or traversal normalization', () => {
  assert.equal(managedProfileHome('C:\\Users\\test\\uah homes', 'codex', 'personal', 'win32'), 'C:\\Users\\test\\uah homes\\codex\\personal');
  assert.equal(managedProfileHome('/home/test/uah homes', 'claude', 'team', 'posix'), '/home/test/uah homes/claude/team');
  for (const root of ['C:relative', '\\\\server\\share', 'C:\\safe\\..\\outside', 'C:\\safe\\auth:stream', '\\\\?\\C:\\safe']) assert.throws(() => managedProfileHome(root, 'codex', 'personal', 'win32'));
  assert.throws(() => managedProfileHome('/safe/../outside', 'codex', 'personal', 'posix'));
  assert.throws(() => profileEnvironment({ provider: 'codex', home: 'relative' }, {}));
});

test('symlink/junction escapes in auth roots and provider directories are rejected and preserved', async t => {
  const { manager, root, options } = await fixture(t);
  const outside = join(root, 'outside'); mkdirSync(outside); writeFileSync(join(outside, 'sentinel'), 'preserve');
  const alias = join(root, 'alias'); symlinkSync(outside, alias, process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(AccountManager.open({ ...options, registryPath: join(root, 'other-metadata', 'registry.json'), managedHomeRoot: alias }), /symlink|reparse/);
  const p = await ready(manager, 'personal');
  const native = join(p.home, 'codex'); renameSync(native, native + '-preserved');
  symlinkSync(outside, native, process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(manager.authPlan('personal', 'check'), /symlink|reparse/);
  assert.equal(readFileSync(join(outside, 'sentinel'), 'utf8'), 'preserve');
});

test('credential hardlinks cannot point into another profile and metadata hardlinks are refused', async t => {
  const { manager, options } = await fixture(t);
  const a = await ready(manager, 'personal'), b = await ready(manager, 'team');
  const auth = join(a.home, 'codex', 'auth.json'); writeFileSync(auth, 'synthetic-credential', { mode: 0o600 });
  linkSync(auth, join(b.home, 'codex', 'auth.json'));
  await assert.rejects(manager.authPlan('team', 'check'), /unsafe file/);
  linkSync(options.registryPath, options.registryPath + '.hardlink');
  await assert.rejects(AccountManager.open(options), /unsafe account metadata/);
  assert.equal(readFileSync(auth, 'utf8'), 'synthetic-credential');
});

test('native cache tool aliases are allowed while nested credential path escapes remain blocked', async t => {
  const { manager, root } = await fixture(t);
  const p = await ready(manager, 'personal');
  const tools = join(root, 'native-tools'); mkdirSync(tools);
  const temp = join(p.home, 'codex', '.tmp'); mkdirSync(temp);
  symlinkSync(tools, join(temp, 'tool-alias'), process.platform === 'win32' ? 'junction' : 'dir');
  assert.equal((await manager.authPlan('personal', 'check', { PATH: '/home/uah/.local/bin:/usr/local/bin:/usr/bin' })).env.PATH, '/home/uah/.local/bin:/usr/local/bin:/usr/bin');
  const opencode = await ready(manager, 'open', 'opencode');
  symlinkSync(tools, join(opencode.home, 'data', 'opencode'), process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(manager.authPlan('open', 'check'), /symlink|reparse/);
});

test('unknown auth homes, mismatched host/root markers and tampered registry schemas are never adopted', async t => {
  const { root, options, manager } = await fixture(t);
  await manager.register({ id: 'personal', provider: 'codex' });
  const untouched = raw(options), tampered = JSON.parse(untouched);
  tampered.hostKey = 'another-host'; writeFileSync(options.registryPath, JSON.stringify(tampered), { mode: 0o600 });
  await assert.rejects(AccountManager.open(options), /different host/);
  tampered.hostKey = JSON.parse(untouched).hostKey; tampered.profiles[0].token = 'synthetic-secret';
  writeFileSync(options.registryPath, JSON.stringify(tampered), { mode: 0o600 });
  await assert.rejects(AccountManager.open(options), /metadata fields/);
  writeFileSync(options.registryPath, untouched, { mode: 0o600 });
  const marker = join(options.managedHomeRoot, '.uah-account-home-owner.json');
  writeFileSync(marker, '{"schema":1,"registryId":"wrong","hostKey":"wrong"}', { mode: 0o600 });
  await assert.rejects(AccountManager.open(options), /ownership mismatch/);
  const occupied = join(root, 'occupied'); mkdirSync(occupied, { mode: 0o700 }); writeFileSync(join(occupied, 'existing'), 'preserve');
  await assert.rejects(AccountManager.open({ ...options, registryPath: join(root, 'new.json'), managedHomeRoot: occupied }), /unowned auth root/);
  assert.equal(readFileSync(join(occupied, 'existing'), 'utf8'), 'preserve');
});

test('profile and explicit run model choices are immutable and never affect earlier executions', async t => {
  const { manager, options } = await fixture(t);
  await manager.register({ id: 'personal', provider: 'opencode', model: 'provider/model-a' });
  await manager.recordCheck('personal', { authentication: 'authenticated', source: 'live-identity' });
  await manager.select('personal');
  const a = await manager.bindExecution({ executionId: 'a', provider: 'opencode' });
  assert.equal(a.model, 'provider/model-a');
  await manager.bindSession('a', 'session-model');
  await manager.setModel('personal', 'provider/model-b');
  assert.equal((await manager.bindExecution({ executionId: 'b', provider: 'opencode' })).model, 'provider/model-b');
  const c = await manager.bindExecution({ executionId: 'c', provider: 'opencode', model: 'provider/model-c' });
  assert.equal(c.model, 'provider/model-c');
  const reopened = await AccountManager.open(options);
  assert.deepEqual(await reopened.execution('a'), a);
  assert.equal((await manager.bindExecution({ executionId: 'resume-a', provider: 'opencode', sessionId: 'session-model' })).model, 'provider/model-a');
  await assert.rejects(manager.bindExecution({ executionId: 'bad-resume', provider: 'opencode', sessionId: 'session-model', model: 'provider/model-b' }), /session model/);
  await assert.rejects(reopened.bindExecution({ executionId: 'a', provider: 'opencode', model: 'provider/model-d' }), /immutable/);
  await assert.rejects(manager.setModel('personal', '--shell-danger'), /invalid provider model/);
  await assert.rejects(manager.register({ id: 'github', provider: 'github', model: 'model' }), /invalid provider model/);
});
