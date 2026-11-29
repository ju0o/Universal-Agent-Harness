import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { accounts, environmentRoot, withAccountLock } from './environment-cli.js';
import { runAuthProcess, UnverifiedAccountCleanup } from './auth-process.js';
import { GhTransport } from './github.js';
/** One immutable profile per sync batch. Neither global GH login nor tokens are copied. */
export async function withGitHubProfile(profile, policy, action) {
    const manager = await accounts();
    return withAccountLock(profile, async () => {
        const binding = await manager.bindExecution({ executionId: 'github-' + randomUUID(), provider: 'github', profileId: profile });
        const env = await manager.executionEnvironment(binding.executionId);
        let unsafe = false;
        const transport = new GhTransport(policy, env, { async run(command, args, options) { if (unsafe)
                throw new UnverifiedAccountCleanup('GitHub profile cleanup unresolved'); try {
                const r = await runAuthProcess(command, args, { cwd: options.cwd, env, stdin: options.stdin, proofRoot: join(environmentRoot(), 'auth-proofs'), timeoutMs: options.timeoutMs ?? 30000, maxBytes: options.maxBytes ?? 1048576 });
                return { code: r.exitCode, stdout: r.stdout, timedOut: r.reason !== 'exit', descendantPipes: !r.allExited };
            }
            catch (error) {
                unsafe = error instanceof UnverifiedAccountCleanup;
                throw error;
            } } });
        try {
            return await action(transport);
        }
        finally {
            if (unsafe)
                throw new UnverifiedAccountCleanup('GitHub profile cleanup unresolved; account lock retained');
        }
    });
}
