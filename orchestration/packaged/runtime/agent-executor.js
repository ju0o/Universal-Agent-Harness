import { mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { invariant, validateHandoff } from './types.js';
import { parseEvents } from './providers.js';
import { runManaged } from './managed-process.js';
import { isolatedEnv } from './process.js';
import { ownedTemp } from './cleanup.js';
import { handoffSchema } from './handoff-schema.js';
export class AgentExecutionError extends Error {
    category;
    constructor(category, message) {
        super(message);
        this.category = category;
    }
}
export function collectHandoff(provider, task, stdout, verification) {
    const usage = parseEvents(provider, stdout);
    invariant(usage.completed && !usage.failed, 'provider turn did not succeed');
    let final = '', message = '';
    for (const line of stdout.split(/\r?\n/).filter(Boolean)) {
        const event = JSON.parse(line);
        if (provider === 'codex' && event.type === 'item.completed' && event.item?.type === 'agent_message')
            final = event.item.text;
        if (provider === 'claude' && event.type === 'result')
            final = event.structured_output ? JSON.stringify(event.structured_output) : event.result;
        if (provider === 'opencode' && event.type === 'text') {
            const id = event.part?.messageID ?? '';
            if (id !== message) {
                final = '';
                message = id;
            }
            final += event.part?.text ?? '';
        }
    }
    const cleaned = final.trim().replace(/^```(?:json)?\s*/, '').replace(/\s*```$/, '');
    let result;
    try {
        result = JSON.parse(cleaned);
    }
    catch (error) {
        // OpenCode's JSON option structures events, not the model's final text.
        // Accept exactly one fenced JSON object; every handoff invariant below
        // still applies. Never infer fields from prose or choose among candidates.
        if (provider !== 'opencode')
            throw error;
        const fences = [...final.matchAll(/^```json[ \t]*\r?\n([\s\S]*?)\r?\n```[ \t]*$/gm)];
        invariant(fences.length === 1, 'ambiguous or missing OpenCode JSON handoff');
        result = JSON.parse(fences[0][1]);
    }
    // Trusted external verifier evidence must be attached before strict evaluator
    // validation. Never ask the model to invent an artifact it cannot access.
    if (verification) {
        invariant(result.outcome === verification.outcome, 'model verdict contradicts verifier');
        result.checks = verification.checks;
    }
    validateHandoff(result);
    invariant(result.taskId === task.id && result.lease === task.lease && result.role === task.role, 'agent result assignment mismatch');
    return { ...result, cost: usage.cost, session: usage.session }; // usage comes from provider telemetry, never model claims
}
export function agentExecutor(options) {
    return async (task, signal) => {
        invariant(task.provider !== 'mock', 'real executor needs a provider');
        invariant(options.workspaces[task.project], 'project is not explicitly isolated');
        const workspace = realpathSync(options.workspaces[task.project]);
        const homeParent = join(options.controlRoot, 'homes', task.id, task.lease);
        mkdirSync(homeParent, { recursive: true });
        const homeResource = ownedTemp(options.store, task.id, homeParent), home = homeResource.path;
        try {
            const contract = { taskId: task.id, lease: task.lease, role: task.role, outcome: 'pass', changedFiles: [], commits: [], checks: [], failure: null, nextAction: 'next', cost: null, session: null };
            const prompt = `${task.prompt}\nReturn ONLY a JSON handoff with this shape and exact taskId/lease/role: ${JSON.stringify(contract)}. Evaluator must provide actual check evidence; use fail with failure={code,reason,route} when a check fails.`;
            const call = options.build(task, workspace, home, prompt);
            invariant(call.supported, call.reason ?? 'provider capability not verified');
            if (task.provider === 'claude')
                call.args.push('--json-schema', JSON.stringify(handoffSchema(task)));
            if (task.provider === 'codex') {
                const schema = join(home, 'handoff.schema.json');
                writeFileSync(schema, JSON.stringify(handoffSchema(task)));
                call.args.splice(call.args.length - 1, 0, '--output-schema', schema);
            }
            const run = options.execute ?? ((call, task, workspace, home, signal) => runManaged(call.command, call.args, { cwd: workspace, controlRoot: join(options.controlRoot, 'jobs'), env: { ...isolatedEnv(home), ...call.env }, stdin: call.stdin, timeoutMs: 90_000, signal, store: options.store, taskId: task.id }));
            const result = await run(call, task, workspace, home, signal);
            options.store.event(task.id, 'agent_process', { provider: task.provider, code: result.exitCode, reason: result.reason, allExited: result.allExited, cpuMs: result.cpuMs ?? null, peakJobCommittedBytes: result.peakJobCommittedBytes ?? null, wallMs: result.wallMs ?? null, totalProcesses: result.totalProcesses ?? null });
            if (!result.allExited)
                throw new AgentExecutionError('cleanup', 'process tree cleanup is not proven');
            if (['timeout', 'cancelled'].includes(result.reason))
                throw new AgentExecutionError(result.reason, `agent ${result.reason}`);
            if (result.reason !== 'exit')
                throw new AgentExecutionError('process', `provider stopped: ${result.reason}`);
            if (/authentication_failed|not logged in|401 Unauthorized|missing.*(api.key|authentication)/i.test(result.stdout + '\n' + result.stderr))
                throw new AgentExecutionError('auth', 'isolated provider credentials unavailable');
            if (result.exitCode !== 0)
                throw new AgentExecutionError('process', `provider exit ${result.exitCode}`);
            try {
                return collectHandoff(task.provider, task, result.stdout);
            }
            catch {
                throw new AgentExecutionError('protocol', 'missing, malformed, failed, or mismatched provider handoff');
            }
        }
        finally {
            options.store.releaseResource(homeResource.id, homeResource.identity, 'preserved');
            options.store.event(task.id, 'isolated_home_preserved', { resource: homeResource.id, reason: 'retain scoped execution evidence; never reuse as global settings' });
        }
    };
}
