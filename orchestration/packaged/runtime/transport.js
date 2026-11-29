import { isolatedEnv } from './process.js';
import { invariant, validateHandoff } from './types.js';
export function sshCommand(endpoint, allowlist) {
    invariant(allowlist.includes(endpoint.host) && /^[a-zA-Z0-9_.-]+@[a-zA-Z0-9_.-]+$/.test(endpoint.host), 'SSH host not explicitly allowlisted');
    invariant(/^\/[a-zA-Z0-9_./-]+\.js$/.test(endpoint.workerPath) && !endpoint.workerPath.includes('..'), 'remote worker path must be absolute and shell-safe');
    return { command: 'ssh', args: ['-T', '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes', '-o', 'ConnectTimeout=10', endpoint.host, 'node', endpoint.workerPath] };
}
export function processExecutor(runner, command, args, cwd, isolatedHome) {
    return async (task, signal) => {
        const response = await runner.run(command, args, { cwd, env: isolatedEnv(isolatedHome), stdin: JSON.stringify({ version: 1, task }), signal, timeoutMs: 30_000, maxBytes: 262_144 });
        invariant(response.code === 0 && !response.timedOut && !response.descendantPipes, 'worker transport interrupted; reconcile before retry');
        const message = JSON.parse(response.stdout);
        invariant(message.version === 1, 'unknown worker protocol');
        validateHandoff(message.result);
        invariant(message.result.taskId === task.id && message.result.lease === task.lease, 'worker response identity mismatch');
        return message.result;
    };
}
