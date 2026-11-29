import { emitKeypressEvents } from 'node:readline';
import { existsSync, openSync, closeSync, readSync, fstatSync, readFileSync, lstatSync } from 'node:fs';
import { join } from 'node:path';
import { inspectDatabase, graphView, safeText } from './inspector.js';
import { cleanupSnapshot, hostMetrics } from './cleanup-inspector.js';
import { TmuxSessionManager } from './tmux.js';
import { invariant } from './types.js';
import { inspectHost, registeredHosts } from './host-inspector.js';
export const PANEL_REFRESH_MS = 1000;
export function initialPanelState() { return { view: 'agents', project: 0, selected: 0, expanded: new Set(), graphKind: 'workflow', graphMode: 'live', note: 'Read-only; Controller keeps running when this pane closes', host: 'all', page: 0 }; }
function taskStatus(s, t) { const deps = s.dependencies.filter(d => d.task === t.id).map(d => d.dependency); return t.control === 'pause' ? 'paused' : s.runs.some(r => r.id === t.lease && r.state === 'connection_unknown') ? 'connection_unknown' : t.state === 'ready' && deps.some(d => s.tasks.find(x => x.id === d)?.state !== 'done') ? 'dependency-wait' : t.state; }
export function panelRows(s, state) {
    const project = s.projects[state.project % s.projects.length], tasks = s.tasks.filter(t => !project || t.project === project.id);
    const rows = [];
    for (const t of tasks) {
        const status = taskStatus(s, t);
        rows.push({ id: t.id, kind: 'task', text: `${state.expanded.has(t.id) ? 'v' : '>'} ${t.id} [${status}] ${t.role}` });
        if (state.expanded.has(t.id))
            for (const r of s.runs.filter(r => r.task === t.id && (state.host === 'all' || r.host === state.host)))
                rows.push({ id: r.id, kind: 'run', text: `  ${r.role} ${r.id.slice(0, 8)} [${r.state}] ${r.provider}` });
    }
    return rows;
}
export function selectedPanel(s, state) { const rows = panelRows(s, state); state.selected = Math.min(Math.max(0, state.selected), Math.max(0, rows.length - 1)); const selected = rows[state.selected], run = s.runs.find(r => r.id === selected?.id), task = s.tasks.find(t => t.id === (run?.task ?? selected?.id)); return { rows, selected, run, task }; }
export function panelKey(state, key, s) {
    if (key === 'P') {
        state.view = state.view === 'projects' ? 'agents' : 'projects';
        state.page = 0;
        return;
    }
    if (state.view === 'projects' && ['j', 'down', 'k', 'up', 'return'].includes(key)) {
        if (key === 'return') {
            state.view = 'agents';
            state.selected = 0;
        }
        else
            state.project = (state.project + (['j', 'down'].includes(key) ? 1 : -1) + Math.max(1, s.projects.length)) % Math.max(1, s.projects.length);
        return;
    }
    const selected = selectedPanel(s, state);
    if (key === 'tab') {
        state.project = (state.project + 1) % Math.max(1, s.projects.length);
        state.selected = 0;
        state.page = 0;
    }
    else if (key === 'n')
        state.page++;
    else if (key === 'b')
        state.page = Math.max(0, state.page - 1);
    else if (key === 'j' || key === 'down') {
        state.selected = Math.min(selected.rows.length - 1, state.selected + 1);
        state.page = 0;
    }
    else if (key === 'k' || key === 'up') {
        state.selected = Math.max(0, state.selected - 1);
        state.page = 0;
    }
    else if (key === 'return' || key === 'space') {
        const id = selected.task?.id;
        if (id) {
            if (state.expanded.has(id))
                state.expanded.delete(id);
            else
                state.expanded.add(id);
            state.page = 0;
        }
    }
    else if (key === 'a')
        state.view = 'agents';
    else if (key === 'g')
        state.view = 'graph';
    else if (key === 'r')
        state.view = 'relay';
    else if (key === 'c')
        state.view = 'cleanup';
    else if (key === 'i')
        state.view = 'inbox';
    else if (key === 'l')
        state.view = 'logs';
    else if (key === 'o')
        state.view = 'access';
    else if (key === 'H')
        state.view = 'hosts';
    else if (key === '1')
        state.graphKind = 'hierarchy';
    else if (key === '2')
        state.graphKind = 'dependency';
    else if (key === '3')
        state.graphKind = 'workflow';
    else if (key === 'p')
        state.graphMode = 'planned';
    else if (key === 'v')
        state.graphMode = 'live';
    else if (key === 'h')
        state.graphMode = 'history';
    else if (key === 'x') {
        const hosts = ['all', ...new Set(s.runs.map(r => r.host))];
        state.host = hosts[(hosts.indexOf(state.host) + 1) % hosts.length];
    }
}
const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
function cellWidth(cluster) { const chars = [...cluster].filter(ch => !/[\p{Mark}\p{Format}]/u.test(ch)); if (!chars.length)
    return 0; const cp = chars[0].codePointAt(0); return /[\p{Extended_Pictographic}\p{Regional_Indicator}]/u.test(cluster) || cp >= 0x1100 && (cp <= 0x115f || cp === 0x2329 || cp === 0x232a || cp >= 0x2e80 && cp <= 0xa4cf || cp >= 0xac00 && cp <= 0xd7a3 || cp >= 0xf900 && cp <= 0xfaff || cp >= 0xfe10 && cp <= 0xfe19 || cp >= 0xfe30 && cp <= 0xfe6f || cp >= 0xff00 && cp <= 0xff60 || cp >= 0xffe0 && cp <= 0xffe6 || cp >= 0x20000 && cp <= 0x3fffd) ? 2 : 1; }
export function terminalLines(value, width) { let line = '', used = 0; const lines = []; for (const { segment } of segmenter.segment(safeText(value, 4096))) {
    const w = cellWidth(segment);
    if (w > width)
        continue;
    if (used + w > width) {
        lines.push(line);
        line = '';
        used = 0;
    }
    line += segment;
    used += w;
} lines.push(line); return lines; }
function clipped(value, width) { return terminalLines(value, width)[0]; }
export function renderPanel(s, state, columns = 80, rows = 30, extra = []) {
    const { rows: tree, run, task } = selectedPanel(s, state), project = s.projects[state.project % s.projects.length];
    const lines = [`UAH / ${state.view.toUpperCase()}   READ ONLY`, `Project: ${project?.id ?? '(none)'} (${state.project + 1}/${s.projects.length}) Host: ${state.host}`, `DB events <= ${s.events.at(-1)?.id ?? 0}  query ${s.queryMs.toFixed(1)}ms${s.truncated ? ' [TRUNCATED]' : ''}`, 'a Agents  g Graph  r Relay  c Cleanup  i Inbox', 'P projects | Tab switch | j/k select | Enter expand', '1/2/3 graph | p/v/h plan/live/history', 'l logs | o access | H hosts | x | f refresh | q close', '-'.repeat(Math.max(1, columns - 1))];
    if (state.view === 'projects')
        lines.push('j/k choose project; Enter opens agents', ...s.projects.map((p, i) => `${i === state.project ? '*' : ' '} ${p.id} slots=${p.slots} priority=${p.priority} ${p.paused ? 'PAUSED' : ''} tasks=${s.tasks.filter(t => t.project === p.id).length}`));
    else if (state.view === 'agents') {
        const offset = Math.max(0, state.selected - Math.floor((rows - 15) / 2));
        lines.push(...tree.slice(offset, offset + Math.max(3, rows - 16)).map((r, i) => (offset + i === state.selected ? '* ' : '  ') + r.text));
        if (run)
            lines.push(`Run: ${run.id}`, `${run.provider} / ${run.model} / ${run.account}`, `Host: ${run.host} | last: ${run.lastEvent}`, `Parent Task: ${run.task}; relay prev: ${run.previousId?.slice(0, 8) ?? 'none'}`);
        if (task)
            lines.push(`Issue: ${task.issue}`, `Task ${task.id}: ${task.role} / ${taskStatus(s, task)}`, `Requires: ${s.dependencies.filter(d => d.task === task.id).map(d => d.dependency).join(', ') || 'none'}`, `Next: ${s.relays.filter(r => r.task === task.id).at(-1)?.toRole ?? 'not recorded'}; failures route per handoff`, `Attempts ${task.attempt}/${task.max_attempts}; failure ${task.last_failure ?? 'none'}`);
    }
    else if (state.view === 'graph') {
        const graph = graphView(s, state.graphKind, state.graphMode, project?.id);
        lines.push(`${graph.kind} / ${graph.mode}`, `Source: ${graph.source}`, ...graph.nodes.map(n => `${n.label} [${n.state}]`), '-- edges --', ...graph.edges.map(e => `${e.from.slice(0, 14)} -> ${e.to.slice(0, 14)} (${e.relation})`));
    }
    else if (state.view === 'relay') {
        const relays = s.relays.filter(r => r.task === task?.id);
        lines.push(`Task ${task?.id ?? 'select one'} / actual handoffs`, ...relays.flatMap(r => [`#${r.attempt} ${r.from} -> ${r.toRole} [${r.route}]`, `${r.runId.slice(0, 8)} -> ${r.toRun?.slice(0, 8) ?? 'not assigned'}  ${r.outcome}`, `ACK=${r.controllerAck ? 'stored' : 'NO'} next=${r.nextStarted ? 'entered' : 'NOT OBSERVED'}`, `At ${r.sentAt ? new Date(r.sentAt).toISOString() : 'unknown'}`, r.failure ?? r.summary]));
    }
    else if (state.view === 'inbox') {
        const waiting = s.decisions.filter(d => s.tasks.find(t => t.id === d.task)?.project === project?.id);
        lines.push(...(waiting.length ? waiting.flatMap(d => [`${d.task}: ${d.problem}`, `Decision ${d.id}`, d.options.join(' | '), 'Use harness decide, or an exact choice comment on a bound Issue']) : ['No pending human decisions in this project.']));
    }
    else
        lines.push(...extra);
    const width = Math.max(1, columns - 1), capacity = Math.max(1, rows - 10), content = state.view === 'agents' ? lines.slice(8) : lines.slice(8).flatMap(line => terminalLines(line, width)), pages = Math.max(1, Math.ceil(content.length / capacity));
    state.page = Math.min(state.page, pages - 1);
    const body = [...lines.slice(0, 8), ...content.slice(state.page * capacity, (state.page + 1) * capacity)];
    body.push('-'.repeat(width), `n/b ${state.page + 1}/${pages} | ${state.note.startsWith('Observation failed') ? state.note : 'Read-only; q closes panel'}`);
    return body.map(line => clipped(line, Math.max(1, columns - 1))).join('\n');
}
export function scopedLogLines(s, runId) {
    const run = s.runs.find(r => r.id === runId);
    if (!run)
        return ['Select a recorded execution (Enter expands Task).'];
    const out = [];
    for (const r of s.resources.filter(r => r.lease === run.id && r.kind === 'process')) {
        if (r.id.startsWith('remote-')) {
            out.push(`Remote ${run.host}: harness remote-logs CONFIG run-${run.id}`);
            continue;
        }
        try {
            invariant(readFileSync(join(r.path, '.uah-owner'), 'utf8') === r.identity, 'log owner mismatch');
            for (const name of ['stdout.txt', 'stderr.txt']) {
                const file = join(r.path, name);
                if (!existsSync(file))
                    continue;
                invariant(lstatSync(file).isFile() && !lstatSync(file).isSymbolicLink(), 'regular log required');
                const fd = openSync(file, 'r');
                try {
                    const size = fstatSync(fd).size, b = Buffer.alloc(Math.min(size, 8192));
                    readSync(fd, b, 0, b.length, Math.max(0, size - b.length));
                    out.push(name, ...b.toString('utf8').split(/\r?\n/).slice(-8).map(x => safeText(x, 500)));
                }
                finally {
                    closeSync(fd);
                }
            }
        }
        catch {
            out.push('Log ownership/read failed; no unsafe fallback');
        }
    }
    return out.length ? out : ['No local process log recorded.'];
}
export async function runPanel(file, stateRoot) {
    invariant(process.stdin.isTTY && process.stdout.isTTY, 'panel-view requires a terminal; use inspect --json or panel-snapshot');
    const state = initialPanelState(), abort = new AbortController();
    let snapshot = inspectDatabase(file), closed = false, timer, extra = [], busy = false, hostLines = [];
    let cleanupCache, accessCache;
    const refresh = async (explicit = false) => {
        if (closed || busy)
            return;
        busy = true;
        try {
            snapshot = inspectDatabase(file);
            const selected = selectedPanel(snapshot, state);
            if (state.view === 'logs')
                extra = scopedLogLines(snapshot, selected.run?.id ?? '');
            if (state.view === 'cleanup') {
                const project = snapshot.projects[state.project % snapshot.projects.length]?.id;
                if (explicit || !cleanupCache || cleanupCache.project !== project || Date.now() - cleanupCache.at >= 30000) {
                    const x = cleanupSnapshot(snapshot, project), metrics = await hostMetrics();
                    cleanupCache = { at: Date.now(), project, lines: [`${x.hostScope}: CPU ${metrics.cpuPercent?.toFixed(1) ?? '?'}%`, `RAM free ${Math.round(metrics.ramFree / 1048576)} MiB / ${Math.round(metrics.ramTotal / 1048576)} MiB`, ...x.items.flatMap(i => [`${i.kind} ${i.id.slice(0, 8)} [${i.observed}]`, i.reason]), ...x.locks.map(l => `${l.task}: lease ${l.expired ? 'EXPIRED' : 'held'} (${l.state})`), 'Cleanup: harness cleanup-inspect apply RESOURCE_ID', 'No PID/name/idle based kill. Dirty worktrees stay.'] };
                }
                extra = cleanupCache.lines;
            }
            if (state.view === 'hosts') {
                const registered = registeredHosts(process.env.UAH_HOME ?? join(stateRoot, '..'));
                const latest = [...new Map(registered.map(h => [h.alias ?? 'local', h])).values()].slice(-4);
                if (explicit) {
                    hostLines = ['Host probe in progress (q cancels only observation)...'];
                    process.stdout.write('\x1b[H\x1b[2J' + renderPanel(snapshot, state, process.stdout.columns || 80, process.stdout.rows || 30, hostLines));
                    const probes = await Promise.all(latest.map(h => inspectHost(h, abort.signal)));
                    hostLines = probes.flatMap(p => [`${p.host}: ${p.connection}`, `CPU ${p.metrics?.cpuPercent?.toFixed(1) ?? '?'}% RAM free ${p.metrics ? Math.round(p.metrics.ramFree / 1048576) : '?'} MiB`, `Jobs ${p.jobs?.length ?? '?'} / worktrees ${p.worktrees?.length ?? '?'} / locks ${p.locks?.length ?? '?'}`, `Observed ${new Date(p.at).toISOString()}`]);
                }
                extra = ['f: one explicit probe of newest registered local/SSH hosts', ...latest.map(h => `${h.id} (${h.kind})`), ...hostLines, 'Network unknown is never interpreted as process exit.'];
            }
            if (state.view === 'access') {
                const run = selected.run;
                extra = run ? [`Run ${run.id}`, `Native session ${run.session ?? 'not observed'}`, 'Noninteractive execution: l shows scoped logs.', 'Provider resume needs the original profile and', 'explicit resumeSessions in the start config.', 'Task resume changes scheduling only.', 'This panel does not start a model.'] : ['Select an execution for access.'];
                if (run) {
                    if (explicit || !accessCache || accessCache.run !== run.id || Date.now() - accessCache.at >= 5000) {
                        const ui = new TmuxSessionManager({ stateRoot });
                        const tmux = (await ui.list()).sessions.filter(x => x.executionId === 'run-' + run.id || x.executionId === run.id);
                        accessCache = { at: Date.now(), run: run.id, lines: tmux.flatMap(x => [`tmux ${x.mode}: ${x.id} [${x.status}]`, `harness attach ${x.id}`]) };
                    }
                    extra.push(...accessCache.lines);
                }
            }
            if (!closed)
                process.stdout.write('\x1b[H\x1b[2J' + renderPanel(snapshot, state, process.stdout.columns || 80, process.stdout.rows || 30, extra));
        }
        catch (e) {
            state.note = 'Observation failed: ' + safeText(e);
            if (!closed)
                process.stdout.write('\x1b[H\x1b[2J' + state.note);
        }
        finally {
            busy = false;
        }
    };
    const schedule = () => { timer = setTimeout(async () => { await refresh(); if (!closed)
        schedule(); }, PANEL_REFRESH_MS); };
    await new Promise(done => {
        const close = () => { if (closed)
            return; closed = true; abort.abort(); clearTimeout(timer); process.stdin.removeListener('keypress', onKey); process.removeListener('SIGINT', close); process.removeListener('SIGTERM', close); process.removeListener('SIGHUP', close); process.stdout.removeListener('resize', resize); process.stdin.setRawMode(false); process.stdin.pause(); process.stdout.write('\x1b[?25h\x1b[?1049l'); done(); };
        const onKey = (_str, key) => { if (key.name === 'q' || key.ctrl && key.name === 'c') {
            close();
            return;
        } panelKey(state, ['H', 'P'].includes(key.sequence ?? '') ? key.sequence : key.name ?? '', snapshot); void refresh(key.name === 'f'); };
        const resize = () => { void refresh(); };
        emitKeypressEvents(process.stdin);
        process.stdin.setRawMode(true);
        process.stdin.resume();
        process.stdout.write('\x1b[?1049h\x1b[?25l');
        process.stdin.on('keypress', onKey);
        process.once('SIGINT', close);
        process.once('SIGTERM', close);
        process.once('SIGHUP', close);
        process.stdout.on('resize', resize);
        void refresh();
        schedule();
    });
}
