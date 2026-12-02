import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createRemoteExecutor, runRemoteAssignment, validateRemoteReceipt, type RemoteAssignment, type RemoteReceipt, type RemoteTransportOptions } from '../runtime/remote-worker.js';
import type { Task } from '../runtime/types.js';

// Real local Node child protocol, synthetic callback. No models, SSH, SQLite or auth.
const WORKER = `import {startWorkerProtocol} from ${JSON.stringify(new URL('../runtime/remote-worker.js', import.meta.url).href)};
import fs,{appendFileSync,writeFileSync,closeSync} from 'node:fs';import {join} from 'node:path';import {setTimeout as delay} from 'node:timers/promises';import {Writable} from 'node:stream';import {syncBuiltinESMExports} from 'node:module';
const cfg=JSON.parse(process.argv[1]);
const realFsync=fs.fsyncSync;
if(cfg.slowPreparation){fs.fsyncSync=(fd)=>{realFsync(fd);Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,80);};syncBuiltinESMExports();}
if(cfg.closeInputBeforeReceipt||cfg.slowPreparation)cfg.options.output=new Writable({write(chunk,encoding,done){
  const type=JSON.parse(chunk.toString()).type;
  if(type==='accepted'&&cfg.slowPreparation){fs.fsyncSync=realFsync;syncBuiltinESMExports();}
  if(type!=='receipt'||!cfg.closeInputBeforeReceipt){process.stdout.write(chunk,done);return;}
  closeSync(0);writeFileSync(join(cfg.options.workspace,'input-closed.log'),'closed before receipt flush');
  setTimeout(()=>{if(cfg.dropReceipt){done();return;}process.stdout.write(chunk,done);},cfg.receiptDelayMs??250);
}});
await startWorkerProtocol(async(a,signal)=>{
  if(!Object.isFrozen(a)||!Object.isFrozen(a.task))throw Error('assignment mutable');
  appendFileSync(join(a.workspace,'runs.log'),a.executionId+'\\n');
  writeFileSync(join(a.workspace,'uncommitted.txt'),'synthetic source change');
  if(cfg.mode==='throw')throw Error('synthetic exception');
  if(cfg.mode==='ignore')return new Promise(()=>{});
  if(cfg.mode==='wait')await new Promise(resolve=>{if(signal.aborted)resolve();else signal.addEventListener('abort',resolve,{once:true});});
  else try{await delay(cfg.delayMs??30,undefined,{signal});}catch{}
  if(signal.aborted)appendFileSync(join(a.workspace,'aborts.log'),String(signal.reason?.message)+'\\n');
  return {handoff:{taskId:a.task.id,lease:cfg.mode==='wrong-handoff'?'wrong':a.task.lease,role:a.task.role,outcome:'pass',changedFiles:[],commits:[],checks:[],failure:null,nextAction:'synthetic protocol complete',cost:null,session:null},cleanup:{executionId:a.executionId,lease:a.task.lease,allExited:cfg.mode!=='unverified',remaining:cfg.mode==='unverified'?1:0,evidence:['synthetic callback; no child agent processes']}};
},cfg.options);`;

const activeChildren = new Map<string, Set<ChildProcess>>();

async function waitForFile(path: string) {
  const until = Date.now() + 4000;
  while (!existsSync(path) && Date.now() < until) await delay(10);
  assert(existsSync(path), 'worker did not reach callback readiness');
}

function fixture(t: test.TestContext) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'uah-remote-'))), workspace = join(root, 'workspace'), ownerRoot = join(root, 'owner');
  mkdirSync(workspace); activeChildren.set(workspace, new Set());
  t.after(() => { assert.equal(activeChildren.get(workspace)!.size, 0, `local worker still active; preserve ${root}`); activeChildren.delete(workspace); rmSync(root, { recursive: true }); });
  const task: Task = { id: 'task-1', project: 'p', issue: 'mock:remote-protocol', prompt: 'synthetic', role: 'builder', state: 'running', provider: 'mock', attempt: 1, max_attempts: 3, failures: 0, last_failure: null, budget: 1, spent: 0, reserve: 0, lease: 'lease-1', owner: 'controller-test', expires: null, control: '', session: null, plan: null };
  const assignment: RemoteAssignment = { version: 1, executionId: 'exec-1', host: 'local-test', workspace, ownerRoot, ownerId: 'fixture-owner', task };
  const transport = (mode = 'complete', extra: Record<string, unknown> = {}, optionOverrides: Record<string, unknown> = {}): RemoteTransportOptions => ({ command: process.execPath, args: ['--input-type=module', '-e', WORKER, JSON.stringify({ mode, ...extra, options: { ownerRoot, ownerId: assignment.ownerId, host: assignment.host, workspace, assignmentTimeoutMs: 1000, heartbeatTimeoutMs: 400, executionTimeoutMs: 3000, abortGraceMs: 150, ...optionOverrides } })], cwd: workspace, heartbeatMs: 40, timeoutMs: 5000, disconnectGraceMs: 1000 });
  const receiptPath = (id = 'exec-1') => join(ownerRoot, 'executions', id, 'receipt.json');
  const runs = () => readFileSync(join(workspace, 'runs.log'), 'utf8').trim().split('\n');
  return { root, workspace, ownerRoot, task, assignment, transport, receiptPath, runs };
}

function rawChild(t: test.TestContext, options: RemoteTransportOptions) {
  const child = spawn(options.command, options.args, { cwd: options.cwd, shell: false, windowsHide: true, stdio: 'pipe' });
  activeChildren.get(options.cwd)!.add(child);
  const events = new EventEmitter(), frames: Record<string, unknown>[] = []; let output = '', stderr = '', ended = false, beat: ReturnType<typeof setInterval> | undefined;
  child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
  child.stdout.on('data', (data: string) => {
    output += data;
    while (output.includes('\n')) { const end = output.indexOf('\n'), line = output.slice(0, end); output = output.slice(end + 1); const frame = JSON.parse(line) as Record<string, unknown>; frames.push(frame); events.emit('frame', frame); }
  });
  child.stderr.on('data', (data: string) => { stderr += data; }); child.stdin.on('error', () => {});
  const closed = new Promise<number | null>((resolve, reject) => { child.once('error', reject); child.once('close', n => { clearInterval(beat); ended = true; activeChildren.get(options.cwd)?.delete(child); resolve(n); }); });
  t.after(async () => {
    clearInterval(beat);
    if (!ended) { child.stdin.end(); child.kill('SIGTERM'); await Promise.race([closed, delay(1500)]); }
    if (!ended) { child.kill('SIGKILL'); await Promise.race([closed, delay(1500)]); }
    assert(ended, 'owned local worker cleanup unconfirmed');
  });
  const wait = (type: string) => {
    const found = frames.find(frame => frame.type === type); if (found) return Promise.resolve(found);
    return new Promise<Record<string, unknown>>((resolve, reject) => {
      const timer = setTimeout(() => { events.off('frame', receive); reject(Error(`missing ${type}: ${stderr}`)); }, 4000);
      const receive = (frame: Record<string, unknown>) => { if (frame.type === type) { clearTimeout(timer); events.off('frame', receive); resolve(frame); } };
      events.on('frame', receive);
    });
  };
  const keepAlive = (a: RemoteAssignment) => {
    let sequence = 0;
    beat = setInterval(() => { if (!child.stdin.destroyed && !child.stdin.writableEnded) child.stdin.write(JSON.stringify({ version: 1, type: 'heartbeat', executionId: a.executionId, lease: a.task.lease, sequence: ++sequence }) + '\n'); }, 40);
  };
  return { child, frames, wait, closed, keepAlive, send: (frame: unknown) => child.stdin.write(JSON.stringify(frame) + '\n') };
}

test('remote actual local child: heartbeat transport completes while stdin stays open, persists receipt before return', async t => {
  const f = fixture(t);
  const receipt = await runRemoteAssignment(f.assignment, f.transport('complete', { delayMs: 800 }));
  assert.equal(receipt.status, 'completed'); assert(receipt.cleanup.verified); assert(receipt.cleanup.workspaceReleased);
  assert.deepEqual(JSON.parse(readFileSync(f.receiptPath(), 'utf8')), receipt);
  assert(!existsSync(join(f.workspace, '.uah-remote-workspace.lock')));
  assert.equal(readFileSync(join(f.workspace, 'uncommitted.txt'), 'utf8'), 'synthetic source change');
  assert.deepEqual(f.runs(), ['exec-1']);
});

test('remote actual local child: same execution replay returns identical persisted receipt without running callback', async t => {
  const f = fixture(t);
  const first = await runRemoteAssignment(f.assignment, f.transport());
  const replay = await runRemoteAssignment(f.assignment, f.transport('throw'));
  assert.deepEqual(replay, first); assert.deepEqual(f.runs(), ['exec-1']);
  assert.equal(readFileSync(join(f.workspace, 'uncommitted.txt'), 'utf8'), 'synthetic source change');
});

test('remote actual local child: changed task payload or task/lease/workspace binding cannot replay', async t => {
  const f = fixture(t); await runRemoteAssignment(f.assignment, f.transport());
  const changed = [
    { ...f.assignment, task: { ...f.task, prompt: 'changed' } },
    { ...f.assignment, task: { ...f.task, id: 'other-task' } },
    { ...f.assignment, task: { ...f.task, lease: 'other-lease' } }
  ];
  for (const a of changed) await assert.rejects(runRemoteAssignment(a, f.transport()), /binding-conflict/);
  await assert.rejects(runRemoteAssignment({ ...f.assignment, host: 'other-host' }, f.transport()), /owner-binding/);
  await assert.rejects(runRemoteAssignment({ ...f.assignment, workspace: f.root }, f.transport()), /owner-binding/);
  assert.deepEqual(f.runs(), ['exec-1']);
});

test('remote actual local child: a new execution ID cannot rerun an already bound task lease', async t => {
  const f = fixture(t); await runRemoteAssignment(f.assignment, f.transport());
  await assert.rejects(runRemoteAssignment({ ...f.assignment, executionId: 'exec-alias' }, f.transport()), /lease-already-bound/);
  assert.deepEqual(f.runs(), ['exec-1']); assert(!existsSync(join(f.workspace, '.uah-remote-workspace.lock')));
});

test('remote actual local child: EOF aborts callback, records cleanup and allows receipt-only replay', async t => {
  const f = fixture(t), raw = rawChild(t, f.transport('wait'));
  raw.send({ version: 1, type: 'assignment', assignment: f.assignment }); await raw.wait('accepted');
  raw.child.stdin.end();
  const frame = await raw.wait('receipt'); assert.equal(await raw.closed, 0);
  const receipt = frame.receipt as RemoteReceipt;
  assert.equal(receipt.status, 'aborted'); assert.equal(receipt.reason, 'transport-eof'); assert(receipt.cleanup.verified);
  assert.match(readFileSync(join(f.workspace, 'aborts.log'), 'utf8'), /transport-eof/);
  assert.deepEqual(await runRemoteAssignment(f.assignment, f.transport()), receipt); assert.deepEqual(f.runs(), ['exec-1']);
});

test('remote actual local child: missing heartbeat aborts with durable cleanup receipt', async t => {
  const f = fixture(t), raw = rawChild(t, f.transport('wait', {}, { heartbeatTimeoutMs: 150 }));
  raw.send({ version: 1, type: 'assignment', assignment: f.assignment });
  const receipt = (await raw.wait('receipt')).receipt as RemoteReceipt; assert.equal(await raw.closed, 0);
  assert.equal(receipt.reason, 'heartbeat-timeout'); assert.equal(receipt.status, 'aborted'); assert(receipt.cleanup.verified);
});

test('remote actual local child: execution deadline is independent of continuing heartbeats', async t => {
  const f = fixture(t), receipt = await runRemoteAssignment(f.assignment, f.transport('wait', {}, { executionTimeoutMs: 180 }));
  assert.equal(receipt.reason, 'execution-timeout'); assert.equal(receipt.status, 'aborted'); assert(receipt.cleanup.verified);
});

test('remote actual local child: callback ignoring abort yields bounded unverified receipt and keeps workspace locked', async t => {
  const f = fixture(t), started = Date.now();
  const receipt = await runRemoteAssignment(f.assignment, f.transport('ignore', {}, { executionTimeoutMs: 100, abortGraceMs: 80 }));
  assert(Date.now() - started < 3000); assert.equal(receipt.status, 'unverified'); assert.equal(receipt.reason, 'abort-grace-exceeded');
  assert.equal(receipt.cleanup.workspaceReleased, false); assert(existsSync(join(f.workspace, '.uah-remote-workspace.lock')));
  assert.deepEqual(await runRemoteAssignment(f.assignment, f.transport()), receipt); assert.deepEqual(f.runs(), ['exec-1']);
  await assert.rejects(runRemoteAssignment({ ...f.assignment, executionId: 'exec-2', task: { ...f.task, lease: 'lease-2' } }, f.transport()), /workspace-busy/);
});

test('remote actual local child: exception or missing cleanup proof cannot free workspace resources', async t => {
  const f = fixture(t), receipt = await runRemoteAssignment(f.assignment, f.transport('throw'));
  assert.equal(receipt.status, 'unverified'); assert.equal(receipt.reason, 'callback-failed'); assert(!receipt.cleanup.verified);
  assert(existsSync(join(f.workspace, '.uah-remote-workspace.lock'))); assert.deepEqual(f.runs(), ['exec-1']);
});

test('remote actual local child: invalid handoff is rejected even with verified process cleanup', async t => {
  const f = fixture(t), receipt = await runRemoteAssignment(f.assignment, f.transport('wrong-handoff'));
  assert.equal(receipt.status, 'failed'); assert.equal(receipt.handoff, null); assert(receipt.cleanup.verified);
  assert(!existsSync(join(f.workspace, '.uah-remote-workspace.lock')));
});

test('remote actual local child: concurrent owner roots cannot acquire the same workspace', async t => {
  const f = fixture(t), raw = rawChild(t, f.transport('wait'));
  raw.send({ version: 1, type: 'assignment', assignment: f.assignment }); raw.keepAlive(f.assignment); await raw.wait('accepted');
  const secondRoot = join(f.root, 'second-owner'), second = { ...f.assignment, executionId: 'exec-2', ownerRoot: secondRoot, ownerId: 'other-owner', task: { ...f.task, lease: 'lease-2' } };
  await assert.rejects(runRemoteAssignment(second, f.transport('complete', {}, { ownerRoot: secondRoot, ownerId: 'other-owner' })), /workspace-busy/);
  raw.child.stdin.end(); await raw.wait('receipt'); assert.equal(await raw.closed, 0); assert.deepEqual(f.runs(), ['exec-1']);
});

test('remote actual local child: abrupt worker death leaves durable incomplete execution, never a numeric PID takeover', async t => {
  const f = fixture(t), raw = rawChild(t, f.transport('wait'));
  raw.send({ version: 1, type: 'assignment', assignment: f.assignment }); await raw.wait('accepted');
  raw.child.kill('SIGKILL'); await raw.closed;
  assert(!existsSync(f.receiptPath())); assert(existsSync(join(f.workspace, '.uah-remote-workspace.lock')));
  const before = existsSync(join(f.workspace, 'runs.log')) ? f.runs() : [];
  await assert.rejects(runRemoteAssignment(f.assignment, f.transport()), /incomplete-execution/);
  assert.deepEqual(existsSync(join(f.workspace, 'runs.log')) ? f.runs() : [], before);
});

test('remote actual local child: new lease runs after cleanup; old receipt replay cannot release the new lock', async t => {
  const f = fixture(t); const first = await runRemoteAssignment(f.assignment, f.transport());
  const second = { ...f.assignment, executionId: 'exec-2', task: { ...f.task, lease: 'lease-2' } };
  const raw = rawChild(t, f.transport('wait', {}, { heartbeatTimeoutMs: 2000 }));
  raw.send({ version: 1, type: 'assignment', assignment: second }); raw.keepAlive(second); await raw.wait('accepted');
  assert.deepEqual(await runRemoteAssignment(f.assignment, f.transport()), first);
  assert.equal(JSON.parse(readFileSync(join(f.workspace, '.uah-remote-workspace.lock'), 'utf8')).executionId, 'exec-2');
  raw.child.stdin.end(); await raw.wait('receipt'); assert.equal(await raw.closed, 0);
  assert.deepEqual(f.runs(), ['exec-1', 'exec-2']);
});

test('remote actual local child: cleanup refuses to unlink a workspace lock whose proof changed', async t => {
  const f = fixture(t), raw = rawChild(t, f.transport('complete', { delayMs: 250 }));
  raw.send({ version: 1, type: 'assignment', assignment: f.assignment }); await raw.wait('accepted');
  const path = join(f.workspace, '.uah-remote-workspace.lock'); writeFileSync(path, 'changed owner proof');
  const receipt = (await raw.wait('receipt')).receipt as RemoteReceipt; assert.equal(await raw.closed, 0);
  assert.equal(receipt.status, 'unverified'); assert.equal(receipt.reason, 'workspace-lock-release-unverified');
  assert.equal(readFileSync(path, 'utf8'), 'changed owner proof');
});

test('remote actual local child: mismatched heartbeat fences execution immediately', async t => {
  const f = fixture(t), raw = rawChild(t, f.transport('wait'));
  raw.send({ version: 1, type: 'assignment', assignment: f.assignment }); await raw.wait('accepted');
  raw.send({ version: 1, type: 'heartbeat', executionId: 'wrong', lease: f.task.lease, sequence: 1 });
  const receipt = (await raw.wait('receipt')).receipt as RemoteReceipt; assert.equal(await raw.closed, 0);
  assert.equal(receipt.reason, 'heartbeat-binding-mismatch'); assert.equal(receipt.status, 'aborted');
});

test('remote actual local child: foreign workspace lock is preserved and cannot be adopted', async t => {
  const f = fixture(t), path = join(f.workspace, '.uah-remote-workspace.lock'); writeFileSync(path, 'user-preserved-file');
  await assert.rejects(runRemoteAssignment(f.assignment, f.transport()), /workspace-busy/);
  assert.equal(readFileSync(path, 'utf8'), 'user-preserved-file'); assert(!existsSync(join(f.workspace, 'runs.log')));
});

test('remote actual local child: unowned nonempty state root is never initialized', async t => {
  const f = fixture(t); mkdirSync(f.ownerRoot, { mode: 0o700 }); const path = join(f.ownerRoot, 'preserve'); writeFileSync(path, 'original');
  await assert.rejects(runRemoteAssignment(f.assignment, f.transport()), /unowned-nonempty-root/);
  assert.equal(readFileSync(path, 'utf8'), 'original'); assert(!existsSync(join(f.ownerRoot, 'owner.json')));
});

test('remote POSIX state permissions: a public owner root is rejected before adoption', { skip: process.platform === 'win32' }, async t => {
  const f = fixture(t); mkdirSync(f.ownerRoot, { mode: 0o700 }); chmodSync(f.ownerRoot, 0o755);
  const path = join(f.ownerRoot, 'preserve'); writeFileSync(path, 'original');
  await assert.rejects(runRemoteAssignment(f.assignment, f.transport()), /state-not-private/);
  assert.equal(readFileSync(path, 'utf8'), 'original'); assert(!existsSync(join(f.ownerRoot, 'owner.json')));
});

test('remote actual local child: oversized or invalid initial frame never reaches callback', async t => {
  const f = fixture(t), raw = rawChild(t, f.transport());
  raw.child.stdin.write('x'.repeat(262_145));
  assert.equal((await raw.wait('error')).code, 'frame-too-large'); assert.equal(await raw.closed, 0);
  assert(!existsSync(join(f.workspace, 'runs.log'))); assert(!existsSync(join(f.workspace, '.uah-remote-workspace.lock')));
});

test('remote controller Executor: returns handoff only after receipt hook and verified cleanup', async t => {
  const f = fixture(t); let saved: RemoteReceipt | undefined;
  const executor = createRemoteExecutor({ ...f.transport(), bind: () => f.assignment, onReceipt: r => { assert(Object.isFrozen(r) && Object.isFrozen(r.cleanup)); saved = r; } });
  const handoff = await executor(f.task, new AbortController().signal);
  assert(saved?.cleanup.verified); assert.equal(handoff.taskId, f.task.id); assert.equal(handoff.lease, f.task.lease);
});

test('remote controller Executor: unverified cleanup is recorded but cannot become a successful handoff', async t => {
  const f = fixture(t); let saved: RemoteReceipt | undefined;
  const executor = createRemoteExecutor({ ...f.transport('unverified'), bind: () => f.assignment, onReceipt: r => { saved = r; } });
  await assert.rejects(executor(f.task, new AbortController().signal), /not verified/);
  assert.equal(saved?.status, 'unverified'); assert(existsSync(join(f.workspace, '.uah-remote-workspace.lock')));
});

test('remote controller Executor: cancellation asks for cleanup and records an aborted receipt', async t => {
  const f = fixture(t); let saved: RemoteReceipt | undefined; const abort = new AbortController();
  // This verifies the production cancellation/receipt contract. Use its default
  // grace: the fixture's accelerated 1s bound can expire during real durable fsync.
  // Separate disconnect tests still assert their explicit short deadline.
  const executor = createRemoteExecutor({ ...f.transport('wait'), disconnectGraceMs: undefined, bind: () => f.assignment, onReceipt: r => { saved = r; } });
  const rejected = assert.rejects(executor(f.task, abort.signal), /not verified/);
  await waitForFile(join(f.workspace, 'runs.log')); abort.abort();
  await rejected;
  assert.equal(saved?.status, 'aborted'); assert.equal(saved?.reason, 'controller-cancelled'); assert(saved?.cleanup.verified);
});

test('remote receipt validation: mismatched binding or invented cleanup cannot pass centrally', async t => {
  const f = fixture(t), receipt = await runRemoteAssignment(f.assignment, f.transport());
  assert.throws(() => validateRemoteReceipt({ ...receipt, host: 'other' }, f.assignment), /identity-mismatch/);
  assert.throws(() => validateRemoteReceipt({ ...receipt, cleanup: { ...receipt.cleanup, remaining: 1 } }, f.assignment), /cleanup-proof/);
  assert.throws(() => validateRemoteReceipt({ ...receipt, cleanup: { ...receipt.cleanup, workspaceReleased: false } }, f.assignment), /cleanup-proof/);
  assert.throws(() => validateRemoteReceipt(receipt, { ...f.assignment, task: { ...f.task, prompt: 'other' } }), /binding-mismatch/);
});

test('remote actual local transport: an unresponsive peer hits a finite deadline without inventing cleanup', async t => {
  const f = fixture(t), started = Date.now();
  await assert.rejects(runRemoteAssignment(f.assignment, { command: process.execPath, args: ['-e', 'process.stdin.resume();setInterval(()=>{},1000)'], cwd: f.workspace, heartbeatMs: 20, timeoutMs: 100, disconnectGraceMs: 100 }), /cancel-cleanup-receipt-missing/);
  assert(Date.now() - started < 3000); assert(!existsSync(f.receiptPath()));
});

// Closing fd 0 produces the required POSIX input error. This Windows fixture
// does not reliably produce that error before process exit; do not claim its
// different ordering as EPIPE evidence. Linux uses actual Node processes here.
const posixInputClose = { skip: process.platform === 'win32' ? 'POSIX stdin half-close capability; run with Linux Node' : false };

test('remote stdin-close race: valid final receipt survives input closing before stdout flush', posixInputClose, async t => {
  const f = fixture(t);
  const receipt = await runRemoteAssignment(f.assignment, { ...f.transport('complete', { closeInputBeforeReceipt: true, receiptDelayMs: 250 }, { heartbeatTimeoutMs: 2000 }), heartbeatMs: 20, disconnectGraceMs: 1000 });
  assert.equal(readFileSync(join(f.workspace, 'input-closed.log'), 'utf8'), 'closed before receipt flush');
  assert.equal(receipt.status, 'completed', receipt.reason); assert(receipt.cleanup.verified && receipt.cleanup.workspaceReleased);
  assert.deepEqual(receipt, JSON.parse(readFileSync(f.receiptPath(), 'utf8')));
  assert.deepEqual(f.runs(), ['exec-1']);
});

test('remote stdin-close race: missing final receipt fails within grace without a central release', posixInputClose, async t => {
  const f = fixture(t); let receipts = 0;
  const executor = createRemoteExecutor({ ...f.transport('complete', { closeInputBeforeReceipt: true, dropReceipt: true, receiptDelayMs: 3000 }, { heartbeatTimeoutMs: 2000 }), heartbeatMs: 20, disconnectGraceMs: 150, bind: () => f.assignment, onReceipt: () => { receipts++; } });
  await assert.rejects(executor(f.task, new AbortController().signal), /transport-input-disconnected/);
  // The transport bound begins at the disconnect, after durable preparation.
  assert(Date.now() - statSync(join(f.workspace, 'input-closed.log')).mtimeMs < 2000); assert.equal(receipts, 0);
  assert(existsSync(f.receiptPath()), 'durable remote record is preserved for explicit reconciliation, never blindly accepted by the client');
});

test('remote stdin-close race: genuine early disconnect without assignment receipt still fails closed', async t => {
  const f = fixture(t), started = Date.now(); f.task.prompt = 'synthetic pipe buffer pressure '.repeat(8000);
  await assert.rejects(runRemoteAssignment(f.assignment, { command: process.execPath, args: ['-e', 'setTimeout(()=>process.exit(0),30)'], cwd: f.workspace, heartbeatMs: 20, timeoutMs: 5000, disconnectGraceMs: 150 }), /transport-input-disconnected/);
  assert(Date.now() - started < 2000); assert(!existsSync(f.receiptPath()));
});

test('remote startup: real fsync plus injected latency cannot consume the heartbeat window before acceptance', async t => {
  const f = fixture(t);
  const receipt = await runRemoteAssignment(f.assignment, f.transport('complete', { slowPreparation: true, delayMs: 500 }));
  assert.equal(receipt.status, 'completed', receipt.reason); assert(receipt.cleanup.verified);
  assert.deepEqual(f.runs(), ['exec-1']);
});
