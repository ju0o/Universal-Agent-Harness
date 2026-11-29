import { mkdirSync, readFileSync, writeFileSync, realpathSync } from 'node:fs';
import { join, relative, isAbsolute, sep } from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { providerAccountArguments } from './accounts.js';
import { accounts, withAccountLock } from './environment-cli.js';
import { runManaged } from './managed-process.js';
import { collectHandoff } from './agent-executor.js';
import { handoffSchema } from './handoff-schema.js';
import { Controller } from './controller.js';
import { invariant } from './types.js';
import { UnverifiedAccountCleanup } from './auth-process.js';
import { GitHubOutbox, statusSync } from './github.js';
import { withGitHubProfile } from './profile-github.js';
import { checkGo, goCredential } from './opencode-go.js';
import { importGitHubDecisions } from './github-decisions.js';
export function providerAccountFailure(raw) {
    for (const line of raw.split(/\r?\n/)) {
        let event;
        try {
            event = JSON.parse(line);
        }
        catch {
            continue;
        }
        const failed = event.type === 'error' || event.type === 'turn.failed' || (event.type === 'result' && event.is_error === true);
        if (!failed)
            continue;
        const error = event.error;
        // Only machine error codes can persistently change account availability.
        // Unclassified provider text stops the task, but cannot lock out the account.
        const code = error && typeof error === 'object' ? (error.code ?? error.type) : null;
        if (['usage_limit_reached', 'rate_limit_exceeded', 'insufficient_quota', 'quota_exceeded'].includes(code))
            return 'quota';
        if (['invalid_api_key', 'authentication_error', 'authentication_failed'].includes(code))
            return 'auth';
    }
    return null;
}
/** Establish exclusion safety before any fallible diagnostic write. */
export async function accountProcess(operation, persist) {
    let result;
    try {
        result = await operation();
    }
    catch {
        throw new UnverifiedAccountCleanup('provider cleanup proof missing; account lock retained');
    }
    if (!result.allExited || result.remaining !== 0)
        throw new UnverifiedAccountCleanup('provider cleanup not proven; account lock retained');
    persist?.(result);
    return result;
}
export function nativeProfileCall(task, binding, prompt, schema, workspace) {
    invariant(task.provider === binding.provider, 'profile/provider mismatch');
    const resume = binding.resumeSessionId;
    if (task.provider === 'codex')
        return { command: 'codex', args: [...providerAccountArguments('codex'), 'exec', '--sandbox', task.role === 'builder' ? 'workspace-write' : 'read-only', '-c', 'approval_policy="never"', ...(resume ? ['resume', resume] : []), '--ignore-user-config', '--ignore-rules', '--json', '--skip-git-repo-check', ...(binding.model ? ['--model', binding.model] : []), '--output-schema', schema, '-'], stdin: prompt };
    if (task.provider === 'claude')
        return { command: 'claude', args: ['--safe-mode', '--restricted', '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}', '--settings', '{"disableAllHooks":true}', '--setting-sources', '', '--tools', task.role === 'builder' ? 'Read,Edit,Write' : 'Read', '--allowedTools', task.role === 'builder' ? 'Read,Edit,Write' : 'Read', '--permission-mode', 'dontAsk', '--permission-prompts', 'none', '--model', binding.model ?? 'haiku', '--max-budget-usd', '0.05', ...(resume ? ['--resume', resume] : []), '-p', '--output-format', 'stream-json', '--verbose', '--json-schema', readFileSync(schema, 'utf8')], stdin: prompt };
    // OpenCode v2 requires a separate standalone/server contract; no v1 fallback on v2.
    invariant(task.provider === 'opencode' && binding.model, 'explicit authenticated OpenCode model required');
    return { command: 'opencode', args: ['run', '--pure', '--format', 'json', '--dir', workspace, '--model', binding.model, ...(resume ? ['--session', resume] : []), prompt], stdin: '' };
}
function outside(root, path) { const r = relative(root, path); return r === '..' || r.startsWith('..' + sep) || isAbsolute(r); }
export function validateProfileWorkspace(workspace, control, authRoot) {
    const root = realpathSync(workspace), jobRoot = realpathSync(control);
    invariant(outside(root, jobRoot) && outside(jobRoot, root) && outside(root, authRoot) && outside(authRoot, root), 'workspace overlaps credentials/control');
    const marker = JSON.parse(readFileSync(join(root, '.uah-test-workspace.json'), 'utf8'));
    invariant(marker.owner === 'UAH-CLI-ENV-20261127' && marker.purpose === 'synthetic-test', 'explicit synthetic workspace ownership required');
    return root;
}
export async function executeProfileTask(task, config, signal, store, manager) {
    invariant(process.platform !== 'win32' && config.mode === 'new-cli-test' && task.provider !== 'mock', 'native POSIX test executor only');
    const auth = manager ?? await accounts(), selectedProfile = config.accounts?.[task.project];
    mkdirSync(config.controlRoot, { recursive: true, mode: 0o700 });
    const root = validateProfileWorkspace(config.workspaces[task.project], config.controlRoot, auth.managedHomeRoot);
    const executionId = 'run-' + task.lease;
    const binding = await auth.bindExecution({ executionId, provider: task.provider, ...(selectedProfile ? { profileId: selectedProfile } : {}), project: task.project, role: task.role, ...(config.resumeSessions?.[task.id] ? { sessionId: config.resumeSessions[task.id] } : {}) });
    const profile = binding.profileId;
    return withAccountLock(profile, async () => {
        const env = await auth.executionEnvironment(executionId);
        const dir = join(config.controlRoot, 'runs', executionId);
        mkdirSync(dir, { recursive: true, mode: 0o700 });
        const schema = join(dir, 'handoff.schema.json');
        writeFileSync(schema, JSON.stringify(handoffSchema(task)), { mode: 0o600 });
        store?.event(task.id, 'profile_bound', { executionId, profile: binding.profileId, model: binding.model, host: process.platform });
        let verifier;
        if (task.role === 'evaluator' || task.role === 'finish') {
            const spec = config.verifiers[task.project];
            invariant(spec, 'owned verifier required');
            const path = realpathSync(spec.path);
            invariant(Object.values(config.workspaces).every(w => outside(realpathSync(w), path)), 'verifier inside editable workspace');
            invariant(createHash('sha256').update(readFileSync(path)).digest('hex') === spec.sha256, 'verifier hash changed');
            verifier = await runManaged(process.execPath, [path, root], { cwd: root, controlRoot: join(config.controlRoot, 'jobs'), env: { PATH: process.env.PATH, HOME: dir }, signal, store, taskId: task.id });
            invariant(verifier.allExited && verifier.remaining === 0 && verifier.reason === 'exit', 'verifier cleanup/exit unconfirmed');
        }
        const contract = { taskId: task.id, lease: task.lease, role: task.role, outcome: 'pass', changedFiles: [], commits: [], checks: [], failure: null, nextAction: 'continue', cost: null, session: null };
        const prompt = task.prompt + '\nUse only this synthetic workspace. Return JSON with exact task/lease/role: ' + JSON.stringify(contract) + (verifier ? `\nController verifier exit=${verifier.exitCode}, output=${verifier.stdout.slice(0, 1500)}. Use outcome ${verifier.exitCode === 0 ? 'pass' : 'fail'}; for fail use failure {code:"VERIFIER_FAILED",reason:"owned verifier failed",route:"builder"}.` : '');
        if (task.provider === 'opencode') {
            const version = await accountProcess(() => runManaged('opencode', ['--version'], { cwd: root, controlRoot: join(config.controlRoot, 'jobs'), env, timeoutMs: 10000, signal, store, taskId: task.id }));
            invariant(version.allExited && version.exitCode === 0 && /^1\.19\.6\s*$/.test(version.stdout), 'OpenCode adapter verified only for 1.19.6; shared v2 server not started');
        }
        const call = nativeProfileCall(task, binding, prompt, schema, root);
        const callEnv = { ...env };
        if (task.provider === 'opencode') {
            const permission = { '*': 'deny', read: 'allow', edit: task.role === 'builder' ? 'allow' : 'deny', external_directory: 'deny' };
            callEnv.OPENCODE_PERMISSION = JSON.stringify(permission);
            callEnv.OPENCODE_CONFIG_CONTENT = JSON.stringify({ plugin: [], mcp: {}, instructions: [], permission });
            if (binding.model?.startsWith('opencode-go/')) {
                const status = await checkGo(binding.home);
                invariant(status.authentication === 'authenticated' && status.quota === 'available', 'OpenCode Go allowance unavailable; no paid fallback');
                // The official provider reads this host-local credential from memory only.
                // Managed job config never serializes environment values.
                callEnv.OPENCODE_API_KEY = goCredential(binding.home);
                callEnv.OPENCODE_CONFIG_CONTENT = JSON.stringify({ plugin: [], mcp: {}, instructions: [], permission, enabled_providers: ['opencode-go'], small_model: binding.model });
            }
        }
        const run = await accountProcess(() => runManaged(call.command, call.args, { cwd: root, controlRoot: join(config.controlRoot, 'jobs'), env: callEnv, stdin: call.stdin, timeoutMs: 120000, maxBytes: 1048576, signal, store, taskId: task.id }), result => {
            const receipt = { executionId, task: task.id, provider: task.provider, profile: profile, model: binding.model, code: result.exitCode, reason: result.reason, allExited: result.allExited, remaining: result.remaining, wallMs: result.wallMs };
            writeFileSync(join(dir, 'receipt.json'), JSON.stringify(receipt, null, 2), { mode: 0o600 });
            store?.event(task.id, 'agent_process', receipt);
        });
        const accountFailure = providerAccountFailure(run.stdout);
        if (accountFailure === 'quota') {
            await auth.setAvailability(profile, { quota: 'exhausted' });
            throw new Error('provider usage limit reached; profile blocked without automatic retry');
        }
        if (accountFailure === 'auth') {
            await auth.recordCheck(profile, { authentication: 'unauthenticated', source: 'local-cli' });
            throw new Error('profile authentication failed; explicit login required');
        }
        invariant(run.reason === 'exit' && run.exitCode === 0, 'provider execution failed; inspect private scoped receipt');
        const verification = verifier ? { outcome: verifier.exitCode === 0 ? 'pass' : 'fail', checks: [{ command: 'node pinned-verifier', result: verifier.exitCode === 0 ? 'PASS' : 'FAIL', artifact: join(verifier.directory, 'result.json') }] } : undefined;
        const handoff = collectHandoff(task.provider, task, run.stdout, verification);
        if (handoff.session)
            await auth.bindSession(executionId, handoff.session);
        return handoff;
    });
}
export async function runProfiles(store, config, transport) {
    invariant(config.mode === 'new-cli-test', 'explicit new CLI test mode required');
    if (config.github && !transport)
        return withGitHubProfile(config.github.account, config.github.policy, client => runProfiles(store, config, client));
    invariant(config.slots === undefined || (Number.isInteger(config.slots) && config.slots > 0 && config.slots <= 4), 'slots must be 1..4');
    for (const [id, root] of Object.entries(config.workspaces))
        invariant(store.projects().some(p => p.id === id && realpathSync(p.root) === realpathSync(root)), 'project root mismatch');
    const box = config.github && transport ? new GitHubOutbox(store, config.github.policy, transport) : undefined, sync = box ? statusSync(box, config.github.bindings) : undefined;
    let flushing = Promise.resolve();
    const controller = new Controller(store, (task, signal) => executeProfileTask(task, config, signal, store), config.slots ?? 2, { isolatedProviders: ['codex', 'claude', 'opencode'], waitForDecisionsMs: config.waitForDecisionsMs, pollDecisions: config.github?.decisions && transport ? () => importGitHubDecisions(store, transport, config.github.decisions) : undefined, contextRoot: fileURLToPath(new URL('../../', import.meta.url)), contextItems: [{ scope: 'global', path: 'rules/common.md' }, ...['planner', 'builder', 'evaluator', 'finish', 'pm'].map(role => ({ scope: 'role', role, path: `agents/${role}.md` }))], onState: task => { sync?.(task); if (box)
            flushing = flushing.then(() => box.flush()).catch(() => { store.event(task.id, 'sync_error', { message: 'GitHub profile synchronization failed; outbox preserved' }); }); } });
    const stop = () => controller.stop(true);
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
    try {
        return await controller.run();
    }
    finally {
        await flushing;
        process.removeListener('SIGINT', stop);
        process.removeListener('SIGTERM', stop);
    }
}
