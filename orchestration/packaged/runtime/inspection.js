import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { invariant } from './types.js';
export function workers(store, project, query = '') {
    const tasks = new Map(store.tasks(project).map(t => [t.id, t]));
    const results = new Map(store.db.prepare('SELECT lease,payload FROM results').all().map(r => [String(r.lease), JSON.parse(String(r.payload))]));
    const previous = new Map();
    const metadata = new Map(store.logs().filter(e => e.type === 'profile_bound' || e.type === 'remote_assigned').map(e => { const value = JSON.parse(String(e.data)); return [String(value.executionId), value]; }));
    const rows = [];
    for (const event of store.logs().filter(x => x.type === 'assigned')) {
        const task = tasks.get(String(event.task));
        if (!task)
            continue;
        const assignment = JSON.parse(String(event.data)), result = results.get(assignment.lease);
        const resources = store.resources(task.id).filter(r => r.lease === assignment.lease && r.kind === 'process');
        const processes = resources.map(r => {
            try {
                if (readFileSync(join(r.path, '.uah-owner'), 'utf8') !== r.identity)
                    return null;
                const config = JSON.parse(readFileSync(join(r.path, 'config.json'), 'utf8'));
                const started = existsSync(join(r.path, 'started.txt')) ? readFileSync(join(r.path, 'started.txt'), 'utf8').trim().split(/\r?\n/) : [];
                let session = null;
                const output = join(r.path, 'stdout.txt');
                if (existsSync(output)) {
                    const raw = readFileSync(output);
                    if (raw.length <= 8 * 1024 * 1024)
                        for (const line of raw.toString('utf8').split(/\r?\n/)) {
                            try {
                                const event = JSON.parse(line);
                                const value = event.session_id ?? event.sessionID ?? event.thread_id;
                                if (typeof value === 'string')
                                    session = value;
                            }
                            catch { }
                        }
                }
                return { resource: r.id, pid: started[0] === r.identity ? Number(started[1]) : null, state: r.status, command: String(config.executable ?? config.command).split(/[\\/]/).at(-1), session, sessionPersistent: !config.args.includes('--no-session-persistence') && !config.args.includes('--ephemeral') };
            }
            catch {
                return null;
            }
        }).filter(x => x !== null);
        const profile = metadata.get('run-' + assignment.lease);
        const row = { id: assignment.lease, parentId: task.id, previousId: previous.get(task.id) ?? null, controller: assignment.owner, project: task.project, task: task.id, provider: task.provider, role: assignment.role, account: profile?.profile ?? null, host: profile?.host ?? 'local', model: profile?.model ?? null,
            state: task.lease === assignment.lease ? task.state : result ? 'finished' : 'lost', outcome: result?.outcome ?? null, session: result?.session ?? processes.find(x => x.session)?.session ?? null, startedAt: event.at, processes,
            access: { logs: ['node', 'dist/runtime/cli.js', 'worker-logs', assignment.lease], resumeSupported: false, resumeNote: 'Task resume is supported separately. Provider session resume is not verified for this isolated profile.' } };
        previous.set(task.id, assignment.lease);
        rows.push(row);
    }
    const needle = query.toLowerCase();
    return rows.filter(r => !needle || [r.id, r.task, r.project, r.provider, r.role, r.session ?? '', r.account ?? '', r.host].some(v => v.toLowerCase().includes(needle)));
}
export function projectOverview(store) {
    return store.projects().map(project => { const tasks = store.tasks(project.id); return { ...project, counts: Object.fromEntries(['ready', 'running', 'waiting_human', 'recovering', 'cleanup', 'done', 'cancelled'].map(state => [state, tasks.filter(t => t.state === state).length])), workers: workers(store, project.id).length }; });
}
export function projectTree(store, project) {
    invariant(store.projects().some(p => p.id === project), 'unknown project');
    const runs = workers(store, project);
    return { project, relationship: 'Controller -> task -> execution; previousId is a relay predecessor, not a provider-spawned subagent', tasks: store.tasks(project).map(({ id, role, state, control, issue }) => ({ id, role, state, control, issue, dependencies: store.db.prepare('SELECT dependency FROM dependencies WHERE task=?').all(id).map(x => x.dependency), workers: runs.filter(r => r.task === id) })) };
}
export function workerLogs(store, id, lines = 20) {
    invariant(Number.isInteger(lines) && lines > 0 && lines <= 200, 'lines must be 1..200');
    const worker = workers(store).find(r => r.id === id);
    invariant(worker, 'unknown execution id');
    return store.resources(worker.task).filter(r => r.lease === id && r.kind === 'process').map(r => {
        if (r.id.startsWith('remote-'))
            return { resource: r.id, state: r.status, stdout: '', stderr: '', remote: true, host: worker.host, hint: 'Use remote-logs <remote-config.json> <execution-id> to read scoped host logs' };
        invariant(readFileSync(join(r.path, '.uah-owner'), 'utf8') === r.identity, 'log ownership mismatch');
        const tail = (name) => { const path = join(r.path, name); if (!existsSync(path))
            return ''; const raw = readFileSync(path); invariant(raw.length <= 8 * 1024 * 1024, 'log exceeds inspection limit'); return raw.toString('utf8').split(/\r?\n/).slice(-lines).join('\n'); };
        return { resource: r.id, state: r.status, stdout: tail('stdout.txt'), stderr: tail('stderr.txt') };
    });
}
