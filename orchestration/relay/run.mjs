import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const args = process.argv.slice(2);
const get = (name, def = null) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : def;
};
const dir = resolve(get('--dir', './.orchestration'));
const task = get('--task', 'demo-001');
const outbox = join(dir, 'outbox', `${task}.json`);
const inbox = (who) => join(dir, 'inbox', `${task}.${who}.json`);
const ackPath = (who) => join(dir, 'ack', `${task}.${who}.json`);

for (const d of ['outbox', 'inbox', 'ack', 'runs']) mkdirSync(join(dir, d), { recursive: true });

function cliVersion(command) {
  // Windows npm shims (.cmd/.ps1/extensionless) cannot be exec'd directly;
  // route through cmd.exe so PATH resolution applies. No model call involved.
  const spawn = (cmd, cmdArgs) => spawnSync(cmd, cmdArgs, { encoding: 'utf8', timeout: 15000, windowsHide: true });
  if (command === 'opencode' && process.platform === 'win32') {
    const probe = spawn('cmd.exe', ['/d', '/s', '/c', 'opencode --version']);
    if (probe.status === 0) return { command: 'opencode (via cmd.exe)', requested: command, status: 0, stdout: (probe.stdout ?? '').slice(0, 500), stderr: '' };
    return { command: 'opencode', requested: command, status: probe.status, stdout: (probe.stdout ?? '').slice(0, 500), stderr: (probe.error ? String(probe.error) : (probe.stderr ?? '')).slice(0, 500) };
  }
  const probe = spawn(command, ['--version']);
  return { command, requested: command, status: probe.status, stdout: (probe.stdout ?? '').slice(0, 500), stderr: (probe.error ? String(probe.error) : (probe.stderr ?? '')).slice(0, 500) };
}

if (args.includes('--spawn')) {
  const provider = get('--provider', 'codex');
  const prompt = get('--prompt', 'repo status only, no writes');
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const out = join(dir, 'runs', `${task}.${provider}.${stamp}.json`);
  // 승인된 명시 호출에서만 실제 CLI를 스폰한다. 자동 폴백·한도 우회는 하지 않는다.
  // codex exec는 읽기 전용·JSON 모드로 제한한다.
  let command = provider, cmdArgs = [];
  if (provider === 'codex') cmdArgs = ['exec', '--sandbox', 'read-only', '--skip-git-repo-check', '-'];
  else if (provider === 'claude') cmdArgs = ['-p', '--output-format', 'json'];
  else cmdArgs = ['--version'];
  const r = spawnSync(command, cmdArgs, { input: prompt, encoding: 'utf8', timeout: 120000, maxBuffer: 4 * 1024 * 1024, windowsHide: true });
  writeFileSync(out, JSON.stringify({ task, provider, prompt: prompt.slice(0, 2000), status: r.status, stdout: (r.stdout ?? '').slice(0, 8000), stderr: (r.stderr ?? '').slice(0, 4000) }, null, 2));
  console.log(JSON.stringify({ spawned: true, provider, status: r.status, artifact: out }, null, 2));
  process.exit(r.status === 0 ? 0 : 1);
}

if (args.includes('--ack')) {
  const by = get('--by', 'evaluator');
  const payload = { task, by, at: new Date().toISOString(), received: true, nextAllowed: true };
  writeFileSync(ackPath(by), JSON.stringify(payload, null, 2));
  console.log(JSON.stringify({ acked: true, path: ackPath(by), payload }, null, 2));
  process.exit(0);
}

if (args.includes('--verify')) {
  const from = get('--from', 'builder');
  const to = get('--to', 'evaluator');
  const hasOutbox = existsSync(outbox);
  const hasInbox = existsSync(inbox(to));
  const hasAck = existsSync(ackPath(to));
  let ackValid = false, outboxPayload = null, ackPayload = null;
  try { outboxPayload = hasOutbox ? JSON.parse(readFileSync(outbox, 'utf8')) : null; } catch {}
  try { ackPayload = hasAck ? JSON.parse(readFileSync(ackPath(to), 'utf8')) : null; } catch {}
  ackValid = !!(ackPayload && ackPayload.task === task && ackPayload.received === true);
  const pass = hasOutbox && hasInbox && hasAck && ackValid;
  console.log(JSON.stringify({ task, from, to, hasOutbox, hasInbox, hasAck, ackValid, outboxPayload, ackPayload, pass }, null, 2));
  process.exit(pass ? 0 : 1);
}

if (args.includes('--probe-clis')) {
  const result = [cliVersion('claude'), cliVersion('codex'), cliVersion('opencode')];
  console.log(JSON.stringify({ realProcessProbes: result }, null, 2));
  process.exit(result.every((r) => r.status === 0) ? 0 : 1);
}

// default: send message
const from = get('--from', 'builder');
const to = get('--to', 'evaluator');
const message = get('--message', 'handoff ready');
const payload = { version: 1, task, from, to, message, at: new Date().toISOString(), leaseMs: 300000 };
writeFileSync(outbox, JSON.stringify(payload, null, 2));
writeFileSync(inbox(to), JSON.stringify({ ...payload, deliveredAt: new Date().toISOString() }, null, 2));
console.log(JSON.stringify({ sent: true, outbox, inbox: inbox(to), payload }, null, 2));
