import { mkdirSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { Controller } from './controller.js';
import { HostRegistry, hostCommand } from './hosts.js';
import { environmentRoot } from './environment-cli.js';
import { ProcessRunner } from './process.js';
import { runRemoteAssignment, validateRemoteReceipt } from './remote-worker.js';
import { invariant } from './types.js';
import { GitHubOutbox, statusSync } from './github.js';
import { withGitHubProfile } from './profile-github.js';
export async function runHosts(store, config, transport) {
    invariant(process.platform !== 'win32' && config.mode === 'new-cli-remote-test', 'MainPC POSIX Controller required');
    if (config.github && !transport)
        return withGitHubProfile(config.github.account, config.github.policy, client => runHosts(store, config, client));
    const box = config.github && transport ? new GitHubOutbox(store, config.github.policy, transport) : undefined, sync = box ? statusSync(box, config.github.bindings) : undefined;
    let flushing = Promise.resolve();
    const hosts = new HostRegistry(join(environmentRoot(), 'hosts')), active = new Map();
    mkdirSync(config.records, { recursive: true, mode: 0o700 });
    const controller = new Controller(store, async (task, signal) => {
        const binding = config.projects[task.project];
        invariant(binding, 'project has no remote worker');
        const host = hosts.get(binding.host);
        while ((active.get(host.id) ?? 0) >= host.slots)
            await delay(50, undefined, { signal });
        invariant(!signal.aborted, 'cancelled before host assignment');
        active.set(host.id, (active.get(host.id) ?? 0) + 1);
        try {
            const assignment = { version: 1, executionId: 'run-' + task.lease, host: host.id, workspace: binding.workspace, ownerRoot: binding.ownerRoot, ownerId: binding.ownerId, task };
            const resourceId = 'remote-' + task.lease, record = { assignment, hostId: host.id, resourceId };
            writeFileSync(join(config.records, assignment.executionId + '.json'), JSON.stringify(record), { flag: 'wx', mode: 0o600 });
            store.own({ id: resourceId, task: task.id, lease: task.lease, kind: 'process', path: binding.ownerRoot, identity: assignment.executionId });
            store.event(task.id, 'remote_assigned', { executionId: assignment.executionId, host: host.id, profile: 'host-local', model: null });
            const call = hostCommand(host, [join(host.root, 'dist/runtime/remote-entry.js'), binding.workerConfig]);
            const receipt = await runRemoteAssignment(assignment, { ...call, cwd: resolve('.'), timeoutMs: 185000 }, signal);
            writeFileSync(join(config.records, assignment.executionId + '.receipt.json'), JSON.stringify(receipt), { mode: 0o600 });
            if (receipt.cleanup.verified && receipt.cleanup.workspaceReleased)
                store.releaseResource(resourceId, assignment.executionId, 'released');
            store.event(task.id, 'remote_receipt', { executionId: assignment.executionId, host: host.id, status: receipt.status, cleanup: receipt.cleanup.verified });
            invariant(receipt.status === 'completed' && receipt.cleanup.verified && !signal.aborted, 'remote task did not complete; inspect owned receipt');
            return receipt.handoff;
        }
        finally {
            active.set(host.id, (active.get(host.id) ?? 1) - 1);
        }
    }, config.slots ?? 3, { isolatedProviders: ['codex', 'claude', 'opencode'], waitForDecisionsMs: config.waitForDecisionsMs, contextRoot: fileURLToPath(new URL('../../', import.meta.url)), contextItems: [{ scope: 'global', path: 'rules/common.md' }, ...['planner', 'builder', 'evaluator', 'finish', 'pm'].map(role => ({ scope: 'role', role, path: `agents/${role}.md` }))], onState: task => { sync?.(task); if (box)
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
/** Read an existing receipt only. This path never starts or replays a remote assignment. */
export async function reconcileRemote(store, config) {
    invariant(config.mode === 'new-cli-remote-test', 'explicit remote test configuration required');
    const hosts = new HostRegistry(join(environmentRoot(), 'hosts')), results = [];
    for (const name of readdirSync(config.records).filter(x => /^run-[a-f0-9-]+\.json$/.test(x))) {
        const record = JSON.parse(readFileSync(join(config.records, name), 'utf8')), a = record.assignment;
        const resource = store.resources().find(r => r.id === record.resourceId && r.identity === a.executionId && r.status === 'owned');
        if (!resource)
            continue;
        const host = hosts.get(record.hostId), path = join(a.ownerRoot, 'executions', a.executionId, 'receipt.json');
        const call = hostCommand(host, ['-e', "process.stdout.write(require('fs').readFileSync(process.argv[1],'utf8'))", path]);
        try {
            const read = await new ProcessRunner().run(call.command, call.args, { cwd: resolve('.'), timeoutMs: 15000, maxBytes: 1048576 });
            invariant(read.code === 0 && !read.timedOut, 'remote receipt unavailable');
            const receipt = JSON.parse(read.stdout);
            validateRemoteReceipt(receipt, a);
            invariant(receipt.cleanup.verified && receipt.cleanup.workspaceReleased, 'remote cleanup not verified');
            store.releaseResource(record.resourceId, a.executionId, 'released');
            store.event(a.task.id, 'remote_cleanup_reconciled', { executionId: a.executionId, lateHandoffApplied: false });
            const task = store.task(a.task.id);
            if (['cleanup', 'recovering'].includes(task.state))
                store.finishCleanup(task.id);
            results.push({ executionId: a.executionId, cleanup: 'released', lateHandoffApplied: false });
        }
        catch {
            results.push({ executionId: a.executionId, cleanup: 'unverified-preserved' });
        }
    }
    return results;
}
export async function remoteLogs(config, execution) {
    invariant(config.mode === 'new-cli-remote-test' && /^(run-)?[a-f0-9-]{36}$/.test(execution), 'explicit remote execution required');
    const id = execution.startsWith('run-') ? execution : 'run-' + execution;
    const record = JSON.parse(readFileSync(join(config.records, id + '.json'), 'utf8'));
    const project = config.projects[record.assignment.task.project];
    invariant(project, 'missing project worker');
    const host = new HostRegistry(join(environmentRoot(), 'hosts')).get(record.hostId);
    const script = "const fs=require('fs'),p=require('path'),c=JSON.parse(fs.readFileSync(process.argv[1],'utf8')),id=process.argv[2],root=p.join(c.controlRoot,id,'jobs');const out=[];if(fs.existsSync(root))for(const d of fs.readdirSync(root,{withFileTypes:true})){if(!d.isDirectory()||d.isSymbolicLink())continue;const dir=p.join(root,d.name);if(!fs.existsSync(p.join(dir,'.uah-owner')))continue;const row={job:d.name};for(const name of ['stdout.txt','stderr.txt']){const file=p.join(dir,name);if(fs.existsSync(file)&&fs.lstatSync(file).isFile()&&!fs.lstatSync(file).isSymbolicLink()&&fs.statSync(file).size<=1048576)row[name]=fs.readFileSync(file,'utf8').split('\\n').slice(-20).join('\\n').replace(/[\\x00-\\x08\\x0b-\\x1f\\x7f]/g,'');}out.push(row);}console.log(JSON.stringify(out));";
    const call = hostCommand(host, ['-e', script, project.workerConfig, id]), r = await new ProcessRunner().run(call.command, call.args, { cwd: resolve('.'), timeoutMs: 15000, maxBytes: 262144 });
    invariant(r.code === 0 && !r.timedOut, 'remote log query failed');
    return JSON.parse(r.stdout);
}
