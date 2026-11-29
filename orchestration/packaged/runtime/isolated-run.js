import { readFileSync, mkdirSync, realpathSync } from 'node:fs';
import { join, relative, isAbsolute, resolve, sep } from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Controller } from './controller.js';
import { agentExecutor } from './agent-executor.js';
import { isolatedClaude } from './claude-isolated.js';
import { runManaged } from './managed-process.js';
import { isolatedEnv } from './process.js';
import { invariant } from './types.js';
import { GitHubOutbox, GhTransport, statusSync } from './github.js';
export async function runIsolated(store, config) {
    invariant(config.mode === 'isolated-test' && process.platform === 'win32', 'only explicitly isolated Windows tests supported');
    invariant(config.slots === undefined || (Number.isInteger(config.slots) && config.slots > 0 && config.slots <= 4), 'test slots must be 1..4');
    const hash = (data) => createHash('sha256').update(data).digest('hex');
    const original = readFileSync(config.credentialFile), auth = JSON.parse(original.toString()).claudeAiOauth;
    invariant(typeof auth?.accessToken === 'string' && auth.expiresAt > Date.now() + 120000, 'existing subscription credential missing/expiring; no automatic login or refresh');
    mkdirSync(config.controlRoot, { recursive: true });
    const control = realpathSync(config.controlRoot);
    const outside = (root, path) => { const rel = relative(root, path); return rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel); };
    const roots = Object.values(config.workspaces).map(path => realpathSync(path));
    invariant(roots.every((root, i) => roots.every((other, j) => i === j || (outside(root, other) && outside(other, root)))), 'test workspaces must not overlap');
    const verifiers = new Map();
    for (const [project, path] of Object.entries(config.workspaces)) {
        const root = realpathSync(path), registered = store.projects().find(p => p.id === project);
        invariant(registered && realpathSync(registered.root) === root, 'workspace does not match registered test project');
        invariant(outside(root, control), 'control files must stay outside editable workspace');
        invariant(outside(root, realpathSync(config.credentialFile)), 'credentials must stay outside editable workspace');
        if (config.verifiers?.[project]) {
            const file = realpathSync(config.verifiers[project]);
            invariant(roots.every(workspace => outside(workspace, file)), 'verifier must be outside every editable workspace');
            verifiers.set(project, { path: file, hash: hash(readFileSync(file)) });
        }
    }
    for (const task of store.tasks().filter(t => t.state === 'ready' && t.control === 'run'))
        invariant(task.provider === 'claude' && config.workspaces[task.project], 'pending task not covered by explicit Claude test profile');
    const executor = agentExecutor({ store, controlRoot: control, workspaces: config.workspaces, build: (task, _root, home, prompt) => isolatedClaude(home, prompt, task.role, auth.accessToken) });
    const box = config.github ? new GitHubOutbox(store, config.github.policy, new GhTransport(config.github.policy)) : undefined;
    const sync = box ? statusSync(box, config.github.bindings) : undefined;
    let flushing;
    const flush = () => { if (box && !flushing)
        flushing = box.flush().catch(() => store.event(null, 'sync_error', { message: 'GitHub synchronization failed; see outbox' })).finally(() => { flushing = undefined; }); };
    const c = new Controller(store, async (task, signal) => {
        const verifier = verifiers.get(task.project);
        let verification;
        if (task.role === 'evaluator' || task.role === 'finish') {
            invariant(verifier, 'actual verifier is required for evaluator/finish');
            invariant(hash(readFileSync(verifier.path)) === verifier.hash, 'verifier changed');
            verification = await runManaged(process.execPath, [verifier.path, config.workspaces[task.project]], { cwd: config.workspaces[task.project], controlRoot: join(control, 'jobs'), env: isolatedEnv(control), signal, store, taskId: task.id });
            invariant(verification.allExited && verification.reason === 'exit', 'verifier did not finish safely');
            task = { ...task, prompt: task.prompt + `\nActual verifier exit=${verification.exitCode}; stdout=${verification.stdout.slice(0, 2000)}; stderr=${verification.stderr.slice(0, 1000)}. Report outcome=${verification.exitCode === 0 ? 'pass' : 'fail'} and an object check with command='node approved-verifier', result='${verification.exitCode === 0 ? 'PASS' : 'FAIL'}', artifact='fixture://${task.id}'. If fail use failure={code:'VERIFIER_FAILED',reason:'actual verifier failed',route:'builder'}.` };
        }
        const result = await executor(task, signal);
        if (verification) {
            invariant(result.outcome === (verification.exitCode === 0 ? 'pass' : 'fail'), 'agent verdict contradicts actual verification');
            result.checks = [{ command: 'node approved-verifier', result: verification.exitCode === 0 ? 'PASS' : 'FAIL', artifact: `fixture://${task.id}` }];
        }
        return result;
    }, config.slots ?? 2, { isolatedProviders: ['claude'], waitForDecisionsMs: config.waitForDecisionsMs, contextRoot: config.contextRoot ? resolve(config.contextRoot) : fileURLToPath(new URL('../../', import.meta.url)), contextItems: config.contextItems ?? [{ scope: 'global', path: 'rules/common.md' }, ...['planner', 'builder', 'evaluator', 'finish', 'pm'].map(role => ({ scope: 'role', role, path: `agents/${role}.md` }))], onState: task => { sync?.(task); flush(); } });
    const stop = () => c.stop();
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
    const timer = setInterval(flush, 2000);
    try {
        const tasks = await c.run();
        if (flushing)
            await flushing;
        if (box)
            await box.flush();
        return { tasks, workersReleased: !store.resources().some(r => r.kind === 'process' && r.status === 'owned'), credentialUnchanged: hash(original) === hash(readFileSync(config.credentialFile)) };
    }
    finally {
        clearInterval(timer);
        process.removeListener('SIGINT', stop);
        process.removeListener('SIGTERM', stop);
        if (flushing)
            await flushing;
    }
}
