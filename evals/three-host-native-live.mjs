// Explicit real Codex run. --self-test never imports the runtime or calls a provider.
import {existsSync, mkdirSync, readFileSync, writeFileSync, realpathSync} from 'node:fs';
import {join, resolve, isAbsolute} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {createHash, randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';

const OWNER = 'UAH-CLI-ENV-20261127', PROFILE = 'codex-personal';
const ROLES = ['planner', 'builder', 'evaluator', 'finish'];
const APP = 'exports.sum = function sum(a, b) { throw new Error("Implement addition"); };\n';
const VERIFIER = `const assert=require('node:assert/strict');
const {sum}=require(require('node:path').join(process.argv[2],'app.cjs'));
assert.equal(typeof sum,'function');
for(const [a,b,want] of [[2,3,5],[-1,1,0],[0,0,0],[-4,-7,-11],[1.25,2.5,3.75],[123,456,579]])assert.equal(sum(a,b),want);
console.log('SUM_PASS');\n`;
const digest = text => createHash('sha256').update(text).digest('hex');
const requireThat = (ok, code) => { if (!ok) throw new Error(code); };
const repoRoot = realpathSync(fileURLToPath(new URL('../', import.meta.url)));

export function accountAdmission(p, now = Date.now()) {
  if (!p || p.id !== PROFILE || p.provider !== 'codex') return 'missing-or-wrong-profile';
  const s = p.status;
  if (!s || s.authentication !== 'authenticated' || s.source !== 'local-cli' || !Number.isSafeInteger(s.checkedAt) || now - s.checkedAt > 120_000 || s.checkedAt > now + 5000) return 'authentication-unknown-or-stale';
  if (s.disabled !== false) return 'profile-disabled';
  if (s.expiresAt !== null && (!Number.isSafeInteger(s.expiresAt) || s.expiresAt <= now)) return 'profile-expired-or-unknown';
  if (s.quota === 'exhausted') return 'quota-exhausted';
  if (!['available', 'unknown'].includes(s.quota)) return 'invalid-quota-metadata';
  return null;
}

// Every host helper emits an allowlisted metadata object, never CLI transcripts.
async function hostPreflight(x) {
  const {spawnSync} = await import('node:child_process');
  const {join} = await import('node:path');
  const env = {...process.env, UAH_HOME: x.base};
  const call = (command, args) => spawnSync(command, args, {env, encoding: 'utf8', timeout: 35_000, maxBuffer: 65_536});
  const checked = call(process.execPath, [join(x.root, 'dist/runtime/cli.js'), 'accounts', 'check', x.profile]);
  if (checked.status !== 0 || checked.error) return {ok: false, code: 'account-check-failed'};
  let p; try { p = JSON.parse(checked.stdout); } catch { return {ok: false, code: 'account-check-invalid-metadata'}; }
  const s = p.status ?? {};
  const version = call('codex', ['--version']);
  const value = version.stdout?.trim();
  if (version.status !== 0 || !/^codex(?:-cli)? \d[\w.+-]{0,80}$/.test(value ?? '')) return {ok: false, code: 'codex-version-unverified'};
  const dirty = call('git', ['-C', x.root, 'status', '--porcelain', '--untracked-files=no']);
  if (dirty.status !== 0 || dirty.stdout.trim()) return {ok: false, code: 'release-tracked-source-dirty'};
  return {ok: true, codexVersion: value, profile: {id: p.id, provider: p.provider, model: p.model,
    status: {authentication: s.authentication, source: s.source, checkedAt: s.checkedAt, disabled: s.disabled, expiresAt: s.expiresAt, quota: s.quota}}};
}

async function hostPrepare(x) {
  const fs = await import('node:fs'), p = await import('node:path'), cp = await import('node:child_process'), crypto = await import('node:crypto');
  fs.mkdirSync(p.dirname(x.runRoot), {recursive: true, mode: 0o700});
  fs.mkdirSync(x.runRoot, {mode: 0o700}); // EEXIST is an error: never adopt or replace an old fixture.
  fs.mkdirSync(x.worker.workspace, {mode: 0o700}); fs.mkdirSync(x.worker.controlRoot, {mode: 0o700});
  const put = (file, text, mode = 0o600) => fs.writeFileSync(file, text, {flag: 'wx', mode});
  put(p.join(x.worker.workspace, '.uah-test-workspace.json'), JSON.stringify({owner: x.worker.ownerId, purpose: 'synthetic-test'}));
  put(p.join(x.worker.workspace, 'app.cjs'), x.app);
  put(p.join(x.worker.workspace, 'AGENTS.md'), 'Owned synthetic fixture. Only Builder may edit app.cjs. No network, installs, credentials, commits, push or other files.\n');
  put(x.worker.verifier.path, x.verifier, 0o400);
  if (crypto.createHash('sha256').update(fs.readFileSync(x.worker.verifier.path)).digest('hex') !== x.worker.verifier.sha256) throw Error('verifier-write-mismatch');
  const git = args => cp.execFileSync('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'user.name=UAH Fixture', '-c', 'user.email=uah-fixture@invalid', ...args],
    {cwd: x.worker.workspace, env: {PATH: process.env.PATH, HOME: x.runRoot, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null'}, encoding: 'utf8', timeout: 5000, maxBuffer: 65_536});
  git(['init', '--quiet']); git(['add', '--', 'app.cjs', 'AGENTS.md', '.uah-test-workspace.json']); git(['commit', '--quiet', '--no-gpg-sign', '-m', 'Owned sum fixture baseline']);
  const baseline = git(['rev-parse', 'HEAD']).trim();
  put(p.join(x.runRoot, 'fixture.json'), JSON.stringify({baseline, appSha256: crypto.createHash('sha256').update(x.app).digest('hex'), verifierSha256: x.worker.verifier.sha256}));
  put(p.join(x.runRoot, 'worker.json'), JSON.stringify(x.worker));
  return {prepared: true, initialCodeSha256: crypto.createHash('sha256').update(x.app).digest('hex')};
}

async function hostCollect(x) {
  const fs = await import('node:fs'), p = await import('node:path'), crypto = await import('node:crypto'), cp = await import('node:child_process');
  const {pathToFileURL} = await import('node:url');
  const {runManaged} = await import(pathToFileURL(p.join(x.release, 'dist/runtime/managed-process.js')).href);
  const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  const json = file => {const st = fs.lstatSync(file); if (!st.isFile() || st.isSymbolicLink() || st.size > 1_048_576) throw Error('invalid-owned-metadata'); return JSON.parse(fs.readFileSync(file, 'utf8'));};
  const worker = json(p.join(x.runRoot, 'worker.json')), fixture = json(p.join(x.runRoot, 'fixture.json'));
  if (worker.host !== x.host || worker.account !== x.profile || worker.kind !== 'native-profile' || worker.workspace !== p.join(x.runRoot, 'workspace') || worker.controlRoot !== p.join(x.runRoot, 'control')) throw Error('worker-binding-changed');
  if (fixture.verifierSha256 !== x.verifierSha256 || hash(worker.verifier.path) !== x.verifierSha256) throw Error('verifier-hash-changed');
  const calls = [];
  for (const a of x.assignments) {
    if (!/^run-[a-f0-9-]{36}$/.test(a.executionId)) throw Error('invalid-execution-id');
    const control = p.join(worker.controlRoot, a.executionId);
    const native = json(p.join(control, 'runs', a.executionId, 'receipt.json'));
    const jobs = fs.readdirSync(p.join(control, 'jobs'), {withFileTypes: true});
    let cleanup = jobs.length === (a.role === 'evaluator' || a.role === 'finish' ? 2 : 1);
    for (const entry of jobs) {
      if (!entry.isDirectory() || entry.isSymbolicLink()) {cleanup = false; continue;}
      const dir = p.join(control, 'jobs', entry.name), proof = json(p.join(dir, 'result.json'));
      if (proof.token !== fs.readFileSync(p.join(dir, '.uah-owner'), 'utf8') || proof.allExited !== true || proof.remaining !== 0) cleanup = false;
    }
    const verified = native.executionId === a.executionId && native.task === a.taskId && native.provider === 'codex' && native.profile === x.profile && native.code === 0 && native.reason === 'exit' && native.allExited === true && native.remaining === 0 && cleanup;
    calls.push({executionId: a.executionId, role: a.role, verified, managedJobs: jobs.length, wallMs: Number.isFinite(native.wallMs) ? native.wallMs : null});
  }
  const codeBeforeCheck = hash(p.join(worker.workspace, 'app.cjs'));
  // Run independently of all model prose and retain the supervisor's own exit proof.
  const check = await runManaged(process.execPath, [worker.verifier.path, worker.workspace], {cwd: worker.workspace, controlRoot: p.join(x.runRoot, 'external-check'),
    timeoutMs: 10_000, maxBytes: 65_536, env: {PATH: process.env.PATH, HOME: x.runRoot}});
  const externalCheck = check.exitCode === 0 && check.reason === 'exit' && check.allExited === true && check.remaining === 0 && check.stdout.trim() === 'SUM_PASS';
  const git = args => cp.execFileSync('git', ['-c', 'core.hooksPath=/dev/null', ...args], {cwd: worker.workspace, encoding: 'utf8', timeout: 5000, maxBuffer: 65_536,
    env: {PATH: process.env.PATH, HOME: x.runRoot, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null'}});
  const status = git(['status', '--porcelain', '--untracked-files=all']).trimEnd();
  const onlyAppChanged = status === ' M app.cjs' && git(['rev-parse', 'HEAD']).trim() === fixture.baseline;
  const codeSha256 = hash(p.join(worker.workspace, 'app.cjs'));
  const verifierUnchanged = hash(worker.verifier.path) === x.verifierSha256;
  return {calls, codeSha256, initialCodeSha256: fixture.appSha256, changedFiles: onlyAppChanged ? ['app.cjs'] : [], onlyAppChanged,
    externalCheck, externalCleanup: check.allExited === true && check.remaining === 0, verifierUnchanged,
    codeStableDuringCheck: codeBeforeCheck === codeSha256, uncommittedPreserved: onlyAppChanged,
    passed: calls.length === 4 && calls.every(c => c.verified) && externalCheck && verifierUnchanged && onlyAppChanged && codeSha256 !== fixture.appSha256 && codeBeforeCheck === codeSha256};
}

export function parallelDispatch(assignments, receipts, ids) {
  const windows = ids.map(task => ({task, assignedAt: assignments.find(a => a.task === task)?.at, firstReceiptAt: receipts.find(r => r.task === task)?.at}));
  return {clock: 'central-controller', windows, overlap: windows.every(w => Number.isFinite(w.assignedAt) && Number.isFinite(w.firstReceiptAt)) && Math.max(...windows.map(w => w.assignedAt)) < Math.min(...windows.map(w => w.firstReceiptAt))};
}

async function main(sha, evidencePath) {
  requireThat(process.platform === 'linux' && /microsoft/i.test(readFileSync('/proc/sys/kernel/osrelease', 'utf8')), 'Main-WSL-controller-required');
  requireThat(/^[a-f0-9]{40}$/.test(sha ?? '') && isAbsolute(evidencePath ?? ''), 'full-synchronized-SHA-and-absolute-new-evidence-path-required');
  requireThat(!existsSync(evidencePath), 'preserve-existing-evidence-use-a-new-path');
  const head = spawnSync('git', ['-C', repoRoot, 'rev-parse', 'HEAD'], {encoding: 'utf8', timeout: 5000});
  requireThat(head.status === 0 && head.stdout.trim() === sha, 'controller-source-SHA-mismatch');
  const [{Store}, {HostRegistry, hostCommand}, {environmentRoot}, {ProcessRunner}, {runHosts}, {validateRemoteReceipt}] = await Promise.all([
    'store', 'hosts', 'environment-cli', 'process', 'remote-run', 'remote-worker'
  ].map(name => import(pathToFileURL(join(repoRoot, 'dist/runtime', name + '.js')).href)));
  const base = environmentRoot(), runId = 'native-three-' + randomUUID(), central = join(base, 'tests', runId + '-controller');
  requireThat(repoRoot === realpathSync(join(base, 'releases', sha)), 'run-the-synchronized-Main-release');
  mkdirSync(central, {recursive: true, mode: 0o700});
  const runner = new ProcessRunner(), registry = new HostRegistry(join(base, 'hosts'));
  const config = {mode: 'new-cli-remote-test', projects: {}, records: join(central, 'records'), slots: 3};
  const evidence = {kind: 'ACTUAL_THREE_HOST_CODEX_NATIVE', status: 'BLOCKED', runId, commit: sha, profile: PROFILE, verifierSha256: digest(VERIFIER),
    bounds: {hosts: 3, slots: 3, perHostSlots: 1, attemptsPerHost: 4, maximumModelCalls: 12, reservationBudgetPerTask: 0.20, controllerDeadlineMs: 600_000, providerDeadlineMs: 120_000, dollarOrTokenCap: false},
    inventory: [], nativeModelCallsConfirmed: null, nativeModelCallsVerifiedSoFar: 0, transcriptExported: false, fixturesPreserved: true, controlledFault: false};
  const hosts = [{key: 'main', kind: 'local', node: process.execPath, base}, {key: 'asus', kind: 'ssh', alias: 'asus', node: '/usr/bin/node', base: '/home/skkse12/.local/share/uah'},
    {key: 'mac', kind: 'ssh', alias: 'mac', node: '/Users/codeit/.local/bin/node', base: '/Users/codeit/.local/share/uah'}].map(h => ({...h, id: 'native-' + h.key + '-' + sha.slice(0, 8), root: join(h.base, 'releases', sha), envFile: join(h.base, 'env.sh'), sshConfig: join(base, 'ssh/config'), slots: 1}));
  const invoke = async (host, fn, payload, timeoutMs = 45_000) => {
    const code = `(${fn.toString()})(JSON.parse(process.argv[1])).then(x=>console.log(JSON.stringify(x))).catch(()=>{console.log(JSON.stringify({ok:false,code:'host-operation-failed'}));process.exitCode=1;});`;
    const call = hostCommand(host, ['-e', code, JSON.stringify(payload)]);
    const result = await runner.run(call.command, call.args, {cwd: repoRoot, timeoutMs, maxBytes: 131_072});
    requireThat(result.code === 0 && !result.timedOut && !result.descendantPipes, 'host-operation-unverified-' + host.key);
    return JSON.parse(result.stdout);
  };
  let store, phase = 'preflight', interrupted = false, timer;
  const interruptedSignal = () => { interrupted = true; };
  try {
    for (const h of hosts) {
      const state = await registry.inspect(h);
      requireThat(state.reachable && state.commit === sha, 'host-source-mismatch-' + h.key);
      const preflight = await invoke(h, hostPreflight, {root: h.root, base: h.base, profile: PROFILE});
      const blocked = preflight.ok ? accountAdmission(preflight.profile) : 'account-or-version-check-failed';
      evidence.inventory.push({host: h.key, commit: state.commit, os: state.os, arch: state.arch, nodeVersion: state.node, codexVersion: preflight.codexVersion ?? null,
        account: preflight.profile ? {profile: PROFILE, authentication: preflight.profile.status.authentication, quota: preflight.profile.status.quota, checkedAt: preflight.profile.status.checkedAt, requestedModel: preflight.profile.model} : null, blocked});
    }
    requireThat(evidence.inventory.every(h => !h.blocked), 'preflight-blocked-no-models-started');
    phase = 'prepare';
    for (const h of hosts) {
      const {key, base: hostBase, ...registered} = h; registry.add(registered);
      const runRoot = join(hostBase, 'tests', runId), workspace = join(runRoot, 'workspace');
      const worker = {mode: 'new-cli-worker', kind: 'native-profile', host: h.id, ownerId: OWNER, ownerRoot: join(runRoot, 'receiver'), workspace, controlRoot: join(runRoot, 'control'), account: PROFILE,
        verifier: {path: join(runRoot, 'verifier.cjs'), sha256: digest(VERIFIER)}};
      await invoke(h, hostPrepare, {runRoot, worker, app: APP, verifier: VERIFIER});
      config.projects['native-' + key] = {host: h.id, workerConfig: join(runRoot, 'worker.json'), workspace, ownerRoot: worker.ownerRoot, ownerId: OWNER};
    }
    mkdirSync(config.records, {mode: 0o700}); writeFileSync(join(central, 'config.json'), JSON.stringify(config, null, 2), {mode: 0o600, flag: 'wx'});
    store = new Store(join(central, 'controller.db'));
    for (const id of Object.keys(config.projects)) {
      const mirror = join(central, 'registrations', id); mkdirSync(mirror, {recursive: true, mode: 0o700}); store.project(id, mirror, 1);
      store.add({id, project: id, issue: 'mock:' + runId + '/' + id, provider: 'codex', maxAttempts: 4, budget: 0.20,
        prompt: 'Implement app.cjs sum(a,b) as numeric addition for finite numbers. Planner only plans; Builder alone edits app.cjs; Evaluator and Finish report the supplied external verifier verdict. Do not edit any other file, commit, push, install, use network, read credentials or access other directories. Return the exact handoff JSON with cost:null and commits:[]; changedFiles:["app.cjs"] only if you changed it. No deliberate QA fault or retry. Stay concise.'});
    }
    phase = 'execute'; evidence.status = 'FAIL'; const start = Date.now();
    process.once('SIGINT', interruptedSignal); process.once('SIGTERM', interruptedSignal);
    timer = setTimeout(() => { interrupted = true; process.emit('SIGTERM'); }, 600_000);
    try { await runHosts(store, config); } finally {clearTimeout(timer); process.removeListener('SIGINT', interruptedSignal); process.removeListener('SIGTERM', interruptedSignal);}
    evidence.wallMs = Date.now() - start; evidence.interrupted = interrupted;
    evidence.tasks = store.tasks().map(({id, state, role, attempt, spent}) => ({id, state, role, attempt, reservationSpent: spent}));
    evidence.resources = store.resources().map(({task, kind, status}) => ({task, kind, status}));
    const assignments = store.logs().filter(e => e.type === 'remote_assigned').map(e => ({at: e.at, task: e.task, ...JSON.parse(e.data)}));
    const completed = store.logs().filter(e => e.type === 'remote_receipt').map(e => ({at: e.at, task: e.task, ...JSON.parse(e.data)}));
    evidence.parallel = parallelDispatch(assignments, completed, Object.keys(config.projects));
    evidence.receiptCount = completed.length; evidence.workerErrorCount = store.logs().filter(e => e.type === 'worker_error').length;
    evidence.hosts = []; phase = 'collect';
    for (const h of hosts) {
      const id = 'native-' + h.key, bindings = [];
      for (const row of assignments.filter(a => a.task === id)) {
        const record = JSON.parse(readFileSync(join(config.records, row.executionId + '.json'), 'utf8'));
        const receiptFile = join(config.records, row.executionId + '.receipt.json');
        requireThat(existsSync(receiptFile), 'receipt-missing-preserve-owned-resources');
        const receipt = JSON.parse(readFileSync(receiptFile, 'utf8')); validateRemoteReceipt(receipt, record.assignment);
        requireThat(receipt.status === 'completed' && receipt.cleanup.verified && receipt.cleanup.workspaceReleased && receipt.handoff.outcome === 'pass', 'receipt-not-successfully-cleaned');
        if (['evaluator', 'finish'].includes(record.assignment.task.role)) requireThat(receipt.handoff.checks.some(c => c.command === 'node pinned-verifier' && c.result === 'PASS'), 'pinned-role-check-missing');
        bindings.push({executionId: row.executionId, taskId: id, role: record.assignment.task.role, assignedAt: row.at,
          receivedAt: completed.find(c => c.executionId === row.executionId)?.at, startedAt: receipt.startedAt, finishedAt: receipt.finishedAt});
      }
      requireThat(JSON.stringify(bindings.map(b => b.role)) === JSON.stringify(ROLES), 'four-distinct-roles-required');
      requireThat(!store.resources(id).some(r => r.status === 'owned'), 'owned-process-resource-retained');
      const result = await invoke(h, hostCollect, {release: h.root, runRoot: join(h.base, 'tests', runId), host: h.id, profile: PROFILE, verifierSha256: digest(VERIFIER), assignments: bindings}, 60_000);
      evidence.hosts.push({host: h.key, ...result, timestamps: bindings});
      evidence.nativeModelCallsVerifiedSoFar += result.calls.filter(c => c.verified).length;
    }
    evidence.nativeModelCallsConfirmed = evidence.nativeModelCallsVerifiedSoFar;
    evidence.status = !interrupted && evidence.tasks.length === 3 && evidence.tasks.every(t => t.state === 'done' && t.attempt === 4)
      && evidence.receiptCount === 12 && evidence.nativeModelCallsConfirmed === 12 && evidence.workerErrorCount === 0 && evidence.parallel.overlap
      && evidence.resources.length === 12 && evidence.resources.every(r => r.status === 'released') && evidence.hosts.length === 3 && evidence.hosts.every(h => h.passed) ? 'PASS' : 'FAIL';
  } catch {
    // No exception strings, prompts, native stdout/stderr or account identities in export.
    evidence.failure = {phase, code: phase === 'preflight' ? 'preflight-refused' : 'owned-run-incomplete-inspect-private-receipts'};
  } finally {
    clearTimeout(timer); store?.close();
    writeFileSync(evidencePath, JSON.stringify(evidence, null, 2), {mode: 0o600, flag: 'wx'});
    console.log(JSON.stringify({status: evidence.status, runId, modelCallsConfirmed: evidence.nativeModelCallsConfirmed, receiptCount: evidence.receiptCount ?? 0}));
    if (evidence.status !== 'PASS') process.exitCode = 1;
  }
}

async function selfTest() {
  const {default: assert} = await import('node:assert/strict');
  const {Script} = await import('node:vm');
  const now = Date.now(), profile = {id: PROFILE, provider: 'codex', status: {authentication: 'authenticated', source: 'local-cli', checkedAt: now, disabled: false, expiresAt: null, quota: 'available'}};
  assert.equal(accountAdmission(profile, now), null);
  assert.equal(accountAdmission({...profile, status: {...profile.status, quota: 'unknown'}}, now), null);
  for (const change of [{quota: 'exhausted'}, {authentication: 'unknown'}, {disabled: true}, {expiresAt: now - 1}, {checkedAt: now - 121_000}]) assert(accountAdmission({...profile, status: {...profile.status, ...change}}, now));
  assert(accountAdmission({...profile, id: 'fallback'}, now));
  assert.equal(parallelDispatch([{task: 'a', at: 1}, {task: 'b', at: 2}], [{task: 'a', at: 3}, {task: 'b', at: 4}], ['a', 'b']).overlap, true);
  assert.equal(parallelDispatch([{task: 'a', at: 1}, {task: 'b', at: 4}], [{task: 'a', at: 3}, {task: 'b', at: 5}], ['a', 'b']).overlap, false);
  assert.equal(parallelDispatch([], [], ['a', 'b']).overlap, false);
  for (const fn of [hostPreflight, hostPrepare, hostCollect]) new Script('(' + fn.toString() + ')');
  const verifier = new Script(VERIFIER);
  const check = sum => verifier.runInNewContext({require: name => name === 'node:assert/strict' ? assert : name === 'node:path' ? {join: () => 'fixture'} : {sum}, process: {argv: ['node', 'verifier', 'fixture']}, console: {log: () => {}}});
  check((a, b) => a + b); assert.throws(() => check((a, b) => a - b));
  assert.match(digest(VERIFIER), /^[a-f0-9]{64}$/);
  console.log(JSON.stringify({status: 'PASS', kind: 'LOCAL_PURE_SELF_TEST_NOT_MODEL_OR_SSH', accountGuards: 8, parallelCases: 3, verifierCases: 2, helperSyntaxChecks: 3}));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.length === 3 && process.argv[2] === '--self-test') await selfTest();
  else {try {requireThat(process.argv.length === 4, 'two-arguments-required'); await main(...process.argv.slice(2));} catch {console.error('Native test refused before execution; check Main WSL, synchronized release SHA and a new absolute evidence path.'); process.exitCode = 1;}}
}
