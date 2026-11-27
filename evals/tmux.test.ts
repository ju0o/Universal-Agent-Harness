import test from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { ProcessRunner } from '../runtime/process.js';
import { TmuxSessionManager, tmuxCapability, type TmuxCreateOptions, type TmuxRunResult, type TmuxRunner } from '../runtime/tmux.js';

interface FakeSession { id: string; tmuxId: string; owner: string; proof: string }
class FakeTmux implements TmuxRunner {
  calls: { command: string; args: string[]; options: Parameters<TmuxRunner['run']>[2] }[] = [];
  sessions: FakeSession[] = [];
  serial = 0;
  createFailure = false;
  lostCreateReply = false;
  queryError = '';
  malformedInventory = false;
  beforeGuard?: () => void;
  async run(command: string, args: string[], options: Parameters<TmuxRunner['run']>[2]): Promise<TmuxRunResult> {
    this.calls.push({ command, args, options });
    assert.equal(args[0], '-S'); assert.equal(args[2], '-f'); assert.equal(args[3], '/dev/null');
    assert(!args.includes('kill-server')); assert(!args.includes('send-keys'));
    const a = args.slice(args[4] === '-N' ? 5 : 4);
    const result = (code = 0, stdout = '', stderr = '') => ({ code, stdout, stderr });
    if (a[0] === 'list-sessions') {
      assert(args.includes('-N'));
      if (this.queryError) return result(1, '', this.queryError);
      if (this.malformedInventory) return result(0, 'garbage');
      if (!this.sessions.length) return result(1, '', `no server running on ${args[1]}`);
      return result(0, this.sessions.map(s => [s.tmuxId, s.id, s.owner, s.proof].join('|')).join('\n') + '\n');
    }
    if (a[0] === 'new-session') {
      assert(a.includes('-d')); assert(a.includes('-E')); assert(!a.includes('-A'));
      if (this.createFailure) return result(1, '', 'synthetic create error');
      const id = a[a.indexOf('-s') + 1];
      if (this.sessions.some(s => s.id === id)) return result(1, '', 'duplicate session');
      this.sessions.push({ id, tmuxId: `$${this.serial++}`, owner: a.find(s => s.startsWith('UAH_TMUX_OWNER='))!.split('=')[1], proof: a.find(s => s.startsWith('UAH_TMUX_PROOF='))!.split('=')[1] });
      return this.lostCreateReply ? { ...result(null as unknown as number), timedOut: true } : result();
    }
    if (a[0] === 'if-shell') {
      this.beforeGuard?.();
      assert.equal(a[1], '-F');
      assert.match(a[3], /^\$\d+:$/);
      const s = this.sessions.find(s => s.tmuxId === a[3].slice(0, -1));
      if (s && a[4].includes(`#{session_name},${s.id}`) && a[4].includes(`#{UAH_TMUX_OWNER},${s.owner}`) && a[4].includes(`#{UAH_TMUX_PROOF},${s.proof}`)) {
        assert.equal(a[5], `kill-session -t '${s.tmuxId}'`);
        this.sessions = this.sessions.filter(row => row !== s);
      }
      return result();
    }
    throw Error(`Unexpected synthetic tmux command: ${a[0]}`);
  }
}

function fixture(t: test.TestContext) {
  // macOS per-user TMPDIR can exceed the UNIX socket path limit by itself.
  const root = realpathSync(mkdtempSync(join(process.platform==='darwin'?'/tmp':tmpdir(), 'uah-tmux-')));
  t.after(() => rmSync(root, { recursive: true }));
  const runner = new FakeTmux(), manager = new TmuxSessionManager({ stateRoot: root, runner, host: 'test-host' });
  const logPath = join(root, 'execution.log'); writeFileSync(logPath, 'synthetic log\n');
  const input = (id = 'uah-one'): Extract<TmuxCreateOptions, { mode: 'log-monitor' }> => ({ id, project: 'project-a', executionId: 'exec-1', role: 'builder', provider: 'codex', account: 'test-account', host: 'test-host', cwd: root, mode: 'log-monitor', logPath });
  const registry = () => JSON.parse(readFileSync(join(manager.directory, 'registry.json'), 'utf8'));
  return { root, runner, manager, input, logPath, registry };
}

test('tmux registry: overlong POSIX socket paths remain rejected',{skip:process.platform==='win32'},t=>{
 const root=realpathSync(mkdtempSync('/tmp/uah-tmux-'));t.after(()=>rmSync(root,{recursive:true}));
 const long=join(root,'x'.repeat(100));mkdirSync(long);
 assert.throws(()=>new TmuxSessionManager({stateRoot:long,runner:new FakeTmux(),host:'test-host'}),/socket path too long/);
});

test('tmux mock: create/list preserve metadata and use only the explicit dedicated socket', async t => {
  const { manager, runner, input, registry } = fixture(t);
  const created = await manager.create(input());
  assert.equal(created.lifecycle, 'open'); assert.equal(created.project, 'project-a'); assert.equal(created.executionId, 'exec-1');
  assert.equal(created.role, 'builder'); assert.equal(created.provider, 'codex'); assert.equal(created.account, 'test-account'); assert.equal(created.host, 'test-host');
  assert(!('proof' in created));
  const listed = await manager.list();
  assert.equal(listed.sessions[0].status, 'live'); assert.equal(listed.executionTruth, 'controller');
  assert.deepEqual(listed.foreignSessionIds, []);
  assert.match(registry().sessions[0].proof, /^[a-f0-9]{32}$/);
  for (const call of runner.calls) { assert.equal(call.args[1], manager.socketPath); assert.equal(call.options.env.TMUX, undefined); assert.equal(call.options.env.TMUX_PANE, undefined); }
});

test('tmux mock: log-monitor attach is read-only, guarded and never executed by the module', async t => {
  const { manager, runner, input } = fixture(t); await manager.create(input());
  const attach = await manager.attachCommand('uah-one');
  assert.equal(attach.readOnly, true); assert.equal(attach.mode, 'log-monitor'); assert.match(attach.notice, /읽기 전용/);
  assert(!('env' in attach)); assert.deepEqual(attach.unsetEnv, ['TMUX', 'TMUX_PANE']);
  assert(attach.args.includes("attach-session -E -r -t '$0'")); assert(attach.args.includes('-N'));
  assert(attach.args.some(v => v.includes('#{UAH_TMUX_PROOF}')));
  assert(!runner.calls.some(c => c.args.includes('if-shell')));
  const command = runner.calls.find(c => c.args.includes('new-session'))!.args.at(-1)!;
  assert.match(command, /Harness log-monitor/); assert.match(command, /O_RDONLY/); assert(!command.includes('send-keys'));
});

test('tmux mock: interactive argv is POSIX-quoted without interpolation or tmux separators', async t => {
  const { manager, runner, input, root } = fixture(t);
  const base = input();
  await manager.create({ ...base, mode: 'interactive', logPath: undefined, command: process.execPath, args: ['-e', 'setInterval(()=>{},1000)', "a'$(touch oops);`echo bad`", ';', '', 'line\nnext'] });
  const attach = await manager.attachCommand(base.id);
  assert.equal(attach.readOnly, false); assert(attach.args.includes("attach-session -E -t '$0'"));
  const command = runner.calls.find(c => c.args.includes('new-session'))!.args.at(-1)!;
  assert(command.includes(`'a'"'"'$(touch oops);\`echo bad\`'`)); assert(command.endsWith("'line\nnext'"));
  assert(!existsSync(join(root, 'oops')));
});

test('tmux mock: strict IDs reject target matching, options and traversal before any process call', async t => {
  const { manager, runner, input } = fixture(t);
  for (const id of ['one', 'uah-', 'uah-A', 'uah-one:0', 'uah-*', 'uah-a.b', '../uah-a', '-a', 'uah-a;kill-server', 'uah-a\n']) {
    await assert.rejects(manager.create(input(id)), /invalid tmux session ID/);
    await assert.rejects(manager.close(id), /invalid tmux session ID/);
    await assert.rejects(manager.attachCommand(id), /invalid tmux session ID/);
  }
  assert.equal(runner.calls.length, 0);
});

test('tmux mock: invalid mode/host/path/monitor command cannot start an agent', async t => {
  const { manager, runner, input } = fixture(t);
  await assert.rejects(manager.create({ ...input(), host: 'other-host' }), /host/);
  await assert.rejects(manager.create({ ...input(), cwd: 'relative' }), /absolute/);
  await assert.rejects(manager.create({ ...input(), logPath: 'relative' }), /absolute/);
  await assert.rejects(manager.create({ ...input(), mode: 'wrong' } as unknown as TmuxCreateOptions), /mode/);
  await assert.rejects(manager.create({ ...input(), command: process.execPath } as unknown as TmuxCreateOptions), /cannot run an agent/);
  assert.equal(runner.calls.length, 0);
});

test('tmux mock: close only the exact owned instance and preserve the second session', async t => {
  const { manager, runner, input } = fixture(t);
  await manager.create(input()); await manager.create(input('uah-two'));
  assert.deepEqual(await manager.close('uah-one'), { id: 'uah-one', status: 'closed', executionStopped: false });
  assert.deepEqual(runner.sessions.map(s => s.id), ['uah-two']);
  assert.equal((await manager.list()).sessions.find(s => s.id === 'uah-two')!.status, 'live');
});

test('tmux mock: foreign nonce or recycled tmux ID refuses close and attach', async t => {
  const { manager, runner, input } = fixture(t); await manager.create(input());
  const original = { ...runner.sessions[0] };
  for (const changed of [{ proof: 'e'.repeat(32) }, { owner: 'd'.repeat(32) }, { tmuxId: '$999' }]) {
    runner.sessions[0] = { ...original, ...changed };
    assert.equal((await manager.list()).sessions[0].status, 'ownership-mismatch');
    await assert.rejects(manager.close('uah-one'), /ownership mismatch/);
    await assert.rejects(manager.attachCommand('uah-one'), /ownership mismatch/);
  }
  assert(!runner.calls.some(c => c.args.includes('if-shell')));
});

test('tmux mock: ownership is rechecked at destructive command time', async t => {
  const { manager, runner, input, registry } = fixture(t); await manager.create(input());
  runner.beforeGuard = () => { runner.sessions[0].proof = 'b'.repeat(32); };
  await assert.rejects(manager.close('uah-one'), /unconfirmed/);
  assert.equal(runner.sessions.length, 1); assert.equal(registry().sessions[0].lifecycle, 'open');
});

test('tmux mock: external session collision is not adopted, replaced or killed', async t => {
  const { manager, runner, input, registry } = fixture(t);
  runner.sessions.push({ id: 'uah-one', tmuxId: '$3', owner: '', proof: '' });
  await assert.rejects(manager.create(input()), /external tmux session name collision/);
  assert.deepEqual((await manager.list()).foreignSessionIds, ['$3']);
  await assert.rejects(manager.close('uah-one'), /not owned/);
  assert.equal(registry().sessions.length, 0);
  assert(!runner.calls.some(c => c.args.includes('new-session') || c.args.includes('if-shell')));
});

test('tmux mock: unrelated foreign session prevents reusing the dedicated server', async t => {
  const { manager, runner, input } = fixture(t);
  runner.sessions.push({ id: 'external', tmuxId: '$3', owner: '', proof: '' });
  await assert.rejects(manager.create(input()), /unowned tmux session/);
  assert.equal(runner.sessions.length, 1);
});

test('tmux mock: stale registry stays visible and explicit close does not claim process exit', async t => {
  const { manager, runner, input, registry } = fixture(t); await manager.create(input()); runner.sessions = [];
  assert.equal((await manager.list()).sessions[0].status, 'stale');
  await assert.rejects(manager.create(input('uah-two')), /stale registry/);
  await assert.rejects(manager.attachCommand('uah-one'), /stale/);
  assert.deepEqual(await manager.close('uah-one'), { id: 'uah-one', status: 'already-absent', executionStopped: false });
  assert.equal(registry().sessions[0].lifecycle, 'closed');
  await assert.rejects(manager.create(input()), /already registered/);
  await manager.create(input('uah-two'));
});

test('tmux mock: failed create persists creating record, lost reply can be safely reconciled', async t => {
  const { manager, runner, input, registry } = fixture(t);
  runner.createFailure = true;
  await assert.rejects(manager.create(input()), /create failed/);
  assert.equal(registry().sessions[0].lifecycle, 'creating');
  await manager.close('uah-one'); runner.createFailure = false; runner.lostCreateReply = true;
  await assert.rejects(manager.create(input('uah-two')), /interrupted/);
  assert.equal((await manager.list()).sessions.find(s => s.id === 'uah-two')!.status, 'live');
  assert.equal((await manager.close('uah-two')).status, 'closed');
});

test('tmux mock: failed queries and malformed inventory never mean an empty server', async t => {
  const { manager, runner, input, registry } = fixture(t); await manager.create(input());
  runner.queryError = 'error connecting to private (Permission denied)';
  await assert.rejects(manager.close('uah-one'), /state is unknown/);
  await assert.rejects(manager.create(input('uah-two')), /state is unknown/);
  assert.equal(registry().sessions[0].lifecycle, 'open');
  runner.queryError = ''; runner.malformedInventory = true;
  await assert.rejects(manager.list(), /invalid tmux session inventory/);
});

test('tmux mock: socket path impostor is preserved with no tmux invocation', async t => {
  const { manager, runner, input } = fixture(t); writeFileSync(manager.socketPath, 'foreign file');
  await assert.rejects(manager.create(input()), /not a socket/);
  assert.equal(readFileSync(manager.socketPath, 'utf8'), 'foreign file'); assert.equal(runner.calls.length, 0);
});

test('tmux registry: marker replacement and corrupted registry fail closed', async t => {
  const { manager, runner } = fixture(t);
  writeFileSync(join(manager.directory, 'registry.json'), '{broken');
  await assert.rejects(manager.list());
  writeFileSync(join(manager.directory, 'owner.json'), JSON.stringify({ version: 1, nonce: 'f'.repeat(32), stateRoot: manager.stateRoot, host: manager.host }));
  await assert.rejects(manager.list(), /owner identity mismatch/); assert.equal(runner.calls.length, 0);
});

test('tmux registry: lock never stolen on time or numeric PID assumptions', async t => {
  const { manager, runner, input } = fixture(t);
  const lock = join(manager.directory, 'mutation.lock'); writeFileSync(lock, 'foreign-owner', { mode: 0o600 });
  await assert.rejects(manager.create(input()), /registry locked/);
  assert.equal(readFileSync(lock, 'utf8'), 'foreign-owner'); assert.equal(runner.calls.length, 0);
});

test('tmux registry: reopened manager retains ownership and rejects another host', async t => {
  const { root, manager, runner, input } = fixture(t); await manager.create(input());
  const reopened = new TmuxSessionManager({ stateRoot: root, runner, host: 'test-host' });
  assert.equal(reopened.socketPath, manager.socketPath); assert.equal((await reopened.list()).sessions[0].status, 'live');
  assert.throws(() => new TmuxSessionManager({ stateRoot: root, runner, host: 'other' }), /owner identity mismatch/);
});

test('tmux registry: concurrent managers cannot both mutate the registry', async t => {
  const { root, manager, runner, input, registry } = fixture(t);
  const other = new TmuxSessionManager({ stateRoot: root, runner, host: 'test-host' });
  const first = manager.create(input());
  await assert.rejects(other.create(input('uah-two')), /registry locked/);
  await first;
  assert.deepEqual(registry().sessions.map((s: { id: string }) => s.id), ['uah-one']);
});

test('tmux mock: closed history is not confused with a new server reusing numeric tmux IDs', async t => {
  const { manager, runner, input } = fixture(t);
  await manager.create(input()); await manager.close('uah-one');
  runner.serial = 0;
  await manager.create(input('uah-two'));
  const rows = await manager.list();
  assert.equal(rows.sessions.find(s => s.id === 'uah-one')!.status, 'closed');
  assert.equal(rows.sessions.find(s => s.id === 'uah-two')!.status, 'live');
  assert.equal((await manager.close('uah-one')).status, 'already-absent');
  assert.equal(runner.sessions[0].id, 'uah-two');
});

test('tmux registry: preexisting unowned directory is not initialized or cleared', t => {
  const root = mkdtempSync(join(tmpdir(), 'uah-tmux-')); t.after(() => rmSync(root, { recursive: true }));
  mkdirSync(join(root, 'tmux'), { mode: 0o700 }); const file = join(root, 'tmux', 'keep'); writeFileSync(file, 'keep');
  assert.throws(() => new TmuxSessionManager({ stateRoot: root, runner: new FakeTmux() }));
  assert.equal(readFileSync(file, 'utf8'), 'keep'); assert(!existsSync(join(root, 'tmux', 'owner.json')));
});

test('tmux registry: symlink directory is refused', t => {
  const root = mkdtempSync(join(tmpdir(), 'uah-tmux-')); t.after(() => rmSync(root, { recursive: true }));
  const target = join(root, 'elsewhere'); mkdirSync(target);
  symlinkSync(target, join(root, 'tmux'), process.platform === 'win32' ? 'junction' : 'dir');
  assert.throws(() => new TmuxSessionManager({ stateRoot: root, runner: new FakeTmux() }), /symlink/);
  assert(!existsSync(join(target, 'owner.json')));
});

test('tmux capability: unavailable executable is reported without starting a server', async () => {
  let calls = 0;
  const result = await tmuxCapability({ async run(_command, args) { calls++; assert.deepEqual(args, ['-V']); throw Error('ENOENT'); } });
  assert.equal(result.available, false); assert.equal(calls, 1);
});

test('tmux LIVE POSIX: dedicated socket, two sessions, literal argv, log monitor and exact close', { skip: process.platform === 'win32' || process.env.UAH_TMUX_LIVE !== '1' }, async t => {
  const capability = await tmuxCapability();
  assert(capability.available, 'UAH_TMUX_LIVE=1 requires installed tmux; this is a failure, not mock success');
  t.diagnostic(JSON.stringify({ kind: 'LIVE_LINUX_TMUX', ...capability }));
  const root = mkdtempSync('/tmp/uah-tmux-'), runner = new ProcessRunner();
  const manager = new TmuxSessionManager({ stateRoot: root, runner, host: 'live-linux' });
  const logPath = join(root, 'agent.log'); writeFileSync(logPath, 'first synthetic line\n');
  const meta = { project: 'synthetic', executionId: 'synthetic-execution', role: 'builder', provider: 'synthetic-node', account: 'no-auth', host: 'live-linux', cwd: root };
  let cleaned = false;
  t.after(async () => {
    // Only registered sessions with matching proof; never kill-server or default socket.
    const rows = await manager.list();
    for (const row of rows.sessions) if (row.status === 'live' || row.status === 'stale') await manager.close(row.id);
    const after = await manager.list();
    cleaned = after.sessions.every(s => s.status === 'closed') && !after.foreignSessionIds.length;
    assert(cleaned, `cleanup unconfirmed; preserved ${root}`);
    rmSync(root, { recursive: true });
  });
  const tricky = "literal'$(touch injected);`touch injected2`";
  const script = "require('node:fs').writeFileSync('argv.json',JSON.stringify(process.argv.slice(1)));setInterval(()=>{},1000)";
  await manager.create({ ...meta, id: 'uah-interactive', mode: 'interactive', command: process.execPath, args: ['-e', script, tricky, ';', '', 'line\nnext'] });
  await manager.create({ ...meta, id: 'uah-monitor', mode: 'log-monitor', logPath });
  for (let i = 0; i < 30 && !existsSync(join(root, 'argv.json')); i++) await delay(50);
  assert.deepEqual(JSON.parse(readFileSync(join(root, 'argv.json'), 'utf8')), [tricky, ';', '', 'line\nnext']);
  assert(!existsSync(join(root, 'injected'))); assert(!existsSync(join(root, 'injected2')));
  appendFileSync(logPath, 'second synthetic line\n');
  const attach = await manager.attachCommand('uah-monitor'); assert(attach.readOnly); assert.match(attach.notice, /로그 모니터/);
  let pane = '';
  for (let i = 0; i < 30; i++) {
    const r = await runner.run('tmux', ['-S', manager.socketPath, '-f', '/dev/null', '-N', 'capture-pane', '-p', '-t', '=uah-monitor:0.0'], { cwd: root, timeoutMs: 5000 });
    assert.equal(r.code, 0); pane = r.stdout;
    if (pane.includes('second synthetic line')) break;
    await delay(100);
  }
  assert.match(pane, /Read-only logs/); assert.match(pane, /second synthetic line/);
  assert.equal((await manager.close('uah-monitor')).executionStopped, false);
  assert.equal((await manager.list()).sessions.find(s => s.id === 'uah-interactive')!.status, 'live');
  await manager.close('uah-interactive');
  assert((await manager.list()).sessions.every(s => s.status === 'closed'));
  t.diagnostic(`live root ${resolve(root)}; foreground attach/TUI interaction not exercised; no model calls`);
});
