import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { AccountManager } from './accounts.js';
import { HostRegistry } from './hosts.js';
import { TmuxSessionManager } from './tmux.js';
import { invariant } from './types.js';
import { runAuthProcess, UnverifiedAccountCleanup } from './auth-process.js';
export const environmentRoot = () => resolve(process.env.UAH_HOME ?? join(homedir(), '.local/share/uah'));
export const tmuxStateRoot = () => resolve(process.env.UAH_PANEL_STATE ?? process.env.UAH_STATE ?? join(environmentRoot(), 'state'));
export async function accounts() { const root = environmentRoot(); return AccountManager.open({ registryPath: join(root, 'accounts/registry.json'), managedHomeRoot: join(root, 'accounts/profiles'), repositoryRoot: fileURLToPath(new URL('../../', import.meta.url)) }); }
/** Login and executions share this per-profile lock; changing defaults never changes a live profile. */
export async function withAccountLock(id, action) {
    invariant(/^[a-zA-Z0-9_-]+$/.test(id), 'invalid account ID');
    const root = join(environmentRoot(), 'account-locks');
    mkdirSync(root, { recursive: true, mode: 0o700 });
    const path = join(root, id + '.lock'), token = randomUUID();
    writeFileSync(path, JSON.stringify({ token, pid: process.pid, at: Date.now() }), { flag: 'wx', mode: 0o600 });
    let preserve = false;
    try {
        return await action();
    }
    catch (error) {
        preserve = error instanceof UnverifiedAccountCleanup;
        throw error;
    }
    finally {
        if (!preserve) {
            invariant(JSON.parse(readFileSync(path, 'utf8')).token === token, 'account lock owner changed');
            unlinkSync(path);
        }
    }
}
export async function foreground(command, args, cwd, env, timeoutMs) {
    return new Promise((done, reject) => {
        const child = spawn(command, args, { cwd, env, stdio: 'inherit', shell: false });
        const timer = timeoutMs ? setTimeout(() => child.kill('SIGTERM'), timeoutMs) : undefined;
        child.once('error', e => { clearTimeout(timer); reject(e); });
        child.once('exit', code => { clearTimeout(timer); done(code ?? 1); });
    });
}
export async function environmentCommand(command, args, print) {
    if (!['accounts', 'hosts', 'tmux', 'attach'].includes(command))
        return false;
    invariant(process.platform !== 'win32', 'new CLI environment commands run inside the dedicated Linux environment');
    if (command === 'accounts') {
        const manager = await accounts(), [action = 'list', id, extra, role] = args;
        if (action === 'list') {
            print({ profiles: await manager.list(), defaults: await manager.selections() });
            return true;
        }
        invariant(id, 'account ID required');
        if (action === 'add')
            print(await manager.register({ id, provider: extra }));
        else if (action === 'select')
            print(await manager.select(id));
        else if (action === 'model')
            print(await manager.setModel(id, extra === 'default' ? null : extra));
        else if (action === 'default')
            print(await manager.setDefault({ profileId: id, ...(extra ? { project: extra } : {}), ...(role ? { role: role } : {}) }));
        else if (action === 'check' || action === 'login')
            await withAccountLock(id, async () => {
                if (action === 'login') {
                    invariant(process.stdin.isTTY && process.stdout.isTTY, 'login requires your interactive terminal; no credential capture');
                    const plan = await manager.authPlan(id, 'login');
                    const result = await runAuthProcess(plan.command, plan.args, { cwd: plan.cwd, env: plan.env, proofRoot: join(environmentRoot(), 'auth-proofs'), interactive: true, timeoutMs: plan.timeoutMs, maxBytes: plan.maxOutputBytes });
                    invariant(result.exitCode === 0 && result.reason === 'exit', 'native login did not complete; no automatic retry');
                }
                let unsafe = false;
                try {
                    print(await manager.check(id, async (plan) => { try {
                        const r = await runAuthProcess(plan.command, plan.args, { cwd: plan.cwd, env: plan.env, proofRoot: join(environmentRoot(), 'auth-proofs'), timeoutMs: plan.timeoutMs, maxBytes: plan.maxOutputBytes });
                        return { exitCode: r.reason === 'exit' ? r.exitCode : null, stdout: r.stdout, stderr: r.stderr };
                    }
                    catch (error) {
                        unsafe = error instanceof UnverifiedAccountCleanup;
                        throw error;
                    } }));
                }
                catch (error) {
                    if (unsafe)
                        throw new UnverifiedAccountCleanup('auth cleanup not proven; account lock retained');
                    throw error;
                }
            });
        else
            throw new Error('accounts: list | add ID PROVIDER | select ID | model ID MODEL | default ID [PROJECT] [ROLE] | login ID | check ID');
    }
    else if (command === 'hosts') {
        const registry = new HostRegistry(join(environmentRoot(), 'hosts'));
        if (args[0] === 'add') {
            invariant(args[1], 'host JSON path required');
            registry.add(JSON.parse(readFileSync(args[1], 'utf8')));
            print({ registered: true });
        }
        else if (args[0] === 'check')
            print(await Promise.all(registry.list().map(h => registry.inspect(h))));
        else
            print(registry.list());
    }
    else {
        const ui = new TmuxSessionManager({ stateRoot: tmuxStateRoot() });
        if (command === 'attach') {
            invariant(args[0], 'tmux session ID required');
            const plan = await ui.attachCommand(args[0]);
            console.error(plan.notice);
            const env = { ...process.env };
            for (const key of plan.unsetEnv)
                delete env[key];
            process.exitCode = await foreground(plan.command, plan.args, plan.cwd, env);
        }
        else if (args[0] === 'create') {
            invariant(args[1], 'owned tmux session JSON required');
            print(await ui.create(JSON.parse(readFileSync(args[1], 'utf8'))));
        }
        else if (args[0] === 'close') {
            invariant(args[1], 'session ID required');
            print(await ui.close(args[1]));
        }
        else
            print(await ui.list());
    }
    return true;
}
