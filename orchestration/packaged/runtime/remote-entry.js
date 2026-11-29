/** Host-local entry point. stdin contains assignments/heartbeats, never credentials. */
import { readFileSync, readdirSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { startWorkerProtocol } from './remote-worker.js';
import { executeProfileTask } from './profile-executor.js';
import { runManaged } from './managed-process.js';
import { invariant } from './types.js';
const config = JSON.parse(readFileSync(process.argv[2], 'utf8'));
invariant(config.mode === 'new-cli-worker' && process.platform !== 'win32', 'explicit POSIX worker configuration required');
invariant(['native-profile', 'synthetic-process'].includes(config.kind), 'unknown worker execution kind');
invariant(JSON.parse(readFileSync(join(config.workspace, '.uah-test-workspace.json'), 'utf8')).owner === 'UAH-CLI-ENV-20261127', 'owned synthetic workspace required');
const abort = new AbortController();
process.once('SIGINT', () => abort.abort());
process.once('SIGTERM', () => abort.abort());
await startWorkerProtocol(async (assignment, signal) => {
    const control = join(resolve(config.controlRoot), assignment.executionId);
    mkdirSync(control, { recursive: true, mode: 0o700 });
    let handoff;
    try {
        if (config.kind === 'native-profile') {
            invariant(config.account && config.verifier, 'host-local account/verifier required');
            const local = { mode: 'new-cli-test', workspaces: { [assignment.task.project]: config.workspace }, accounts: { [assignment.task.project]: config.account }, controlRoot: control, verifiers: { [assignment.task.project]: config.verifier } };
            handoff = await executeProfileTask(assignment.task, local, signal);
        }
        else {
            invariant(assignment.task.provider === 'mock', 'synthetic worker cannot claim real provider');
            const ms = config.delayMs ?? 50;
            invariant(Number.isInteger(ms) && ms >= 0 && ms <= 30000, 'invalid synthetic delay');
            const script = "setTimeout(()=>{require('node:fs').writeFileSync('synthetic-result.txt','remote process executed; not AI');console.log('SYNTHETIC_PASS');},Number(process.argv[1]));";
            const result = await runManaged(process.execPath, ['-e', script, String(ms)], { cwd: config.workspace, controlRoot: join(control, 'jobs'), timeoutMs: 35000, signal, env: { PATH: process.env.PATH, HOME: control } });
            invariant(result.exitCode === 0 && result.reason === 'exit' && result.allExited, 'synthetic process did not finish');
            handoff = { taskId: assignment.task.id, lease: assignment.task.lease, role: assignment.task.role, outcome: 'pass', changedFiles: ['synthetic-result.txt'], commits: [], checks: [{ command: 'synthetic Node worker (NO MODEL)', result: 'PASS', artifact: join(result.directory, 'result.json') }], failure: null, nextAction: 'continue', cost: 0, session: null };
        }
    }
    catch {
        writeFileSync(join(control, 'failure.json'), JSON.stringify({ executionId: assignment.executionId, failed: true, diagnostic: 'inspect host-local receipts; no raw credential output exported' }), { mode: 0o600 });
    }
    const jobs = join(control, 'jobs'), evidence = [];
    let verified = true;
    if (existsSync(jobs))
        for (const entry of readdirSync(jobs, { withFileTypes: true })) {
            if (!entry.isDirectory() || entry.isSymbolicLink()) {
                verified = false;
                continue;
            }
            const dir = join(jobs, entry.name), file = join(dir, 'result.json');
            if (!existsSync(file)) {
                verified = false;
                continue;
            }
            const proof = JSON.parse(readFileSync(file, 'utf8'));
            if (proof.token !== readFileSync(join(dir, '.uah-owner'), 'utf8') || proof.allExited !== true || proof.remaining !== 0)
                verified = false;
            evidence.push(file);
        }
    if (!evidence.length)
        evidence.push('preflight-no-managed-process-created');
    const result = { ...(handoff ? { handoff } : {}), cleanup: { executionId: assignment.executionId, lease: assignment.task.lease, allExited: verified, remaining: verified ? 0 : -1, evidence } };
    return result;
}, { ownerRoot: config.ownerRoot, ownerId: config.ownerId, host: config.host, workspace: config.workspace, signal: abort.signal, executionTimeoutMs: 180000, heartbeatTimeoutMs: 5000, abortGraceMs: 10000 });
