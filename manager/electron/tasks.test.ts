import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseTasks, createTask, applyCreate, applyUpdate, applyComplete, filterTasks, summarizeTasks, ownedResources, TASK_STATUSES } from './tasks.js';

describe('task model', () => {
  it('creates a registered task with defaults and validates required fields', () => {
    const r = createTask({ title: 'Fix bug', projectId: 'alpha', workspacePath: 'F:\\p\\alpha' });
    assert.ok(r.ok);
    if (!r.ok) return;
    assert.equal(r.task.status, 'registered');
    assert.equal(r.task.startedAt, null);
    assert.equal(r.task.provider, 'manual');
    assert.equal(createTask({ title: '', projectId: 'a', workspacePath: 'x' }).ok, false);
    assert.equal(createTask({ title: 't', projectId: '', workspacePath: 'x' }).ok, false);
    assert.equal(createTask({ title: 't', projectId: 'a', workspacePath: '' }).ok, false);
  });

  it('appends, rejects duplicates, updates status and completes with result/handoff', () => {
    const created = createTask({ title: 'T', projectId: 'alpha', workspacePath: 'F:\\p\\alpha' });
    assert.ok(created.ok);
    if (!created.ok) return;
    const raw = { schema_version: 1, tasks: [] as unknown[] };
    const a = applyCreate(raw, created.task);
    assert.ok(a.ok);
    if (!a.ok) return;
    assert.equal(applyCreate(a.data, created.task).ok, false);

    const up = applyUpdate(a.data, created.task.id, { status: 'running', provider: 'claude' });
    assert.ok(up.ok);
    if (up.ok) { assert.equal(up.task.status, 'running'); assert.ok(up.task.startedAt); }

    const done = applyComplete(up.ok ? up.data : a.data, created.task.id, { result: 'ok', handoff: 'handoff notes' });
    assert.ok(done.ok);
    if (done.ok) { assert.equal(done.task.status, 'completed'); assert.ok(done.task.endedAt); assert.equal(done.task.result, 'ok'); assert.equal(done.task.handoff, 'handoff notes'); }
  });

  it('rejects invalid status and unknown id', () => {
    const created = createTask({ title: 'T', projectId: 'a', workspacePath: 'F:\\p' });
    assert.ok(created.ok);
    if (!created.ok) return;
    const a = applyCreate({ tasks: [] }, created.task);
    if (!a.ok) throw new Error('setup');
    assert.equal(applyUpdate(a.data, created.task.id, { status: 'bogus' as never }).ok, false);
    assert.equal(applyUpdate(a.data, 'missing', { status: 'running' }).ok, false);
  });

  it('parses defensively and filters/summarizes multiple tasks for one project', () => {
    const t1 = createTask({ id: 't1', title: 'A', projectId: 'alpha', workspacePath: 'F:\\a' });
    const t2 = createTask({ id: 't2', title: 'B', projectId: 'alpha', workspacePath: 'F:\\a', provider: 'claude', host: 'windows-native' });
    const t3 = createTask({ id: 't3', title: 'C', projectId: 'beta', workspacePath: 'F:\\b' });
    if (!t1.ok || !t2.ok || !t3.ok) throw new Error('setup');
    const parsed = parseTasks({ schema_version: 1, tasks: [t1.task, t2.task, t3.task, null, 42] });
    assert.ok(parsed.ok);
    if (!parsed.ok) return;
    assert.equal(parsed.data.tasks.length, 3);
    assert.equal(filterTasks(parsed.data.tasks, { projectId: 'alpha' }).length, 2);
    assert.equal(filterTasks(parsed.data.tasks, { provider: 'claude' }).length, 1);
    assert.equal(filterTasks(parsed.data.tasks, { query: 'beta' }).length, 1);
    const sum = summarizeTasks(parsed.data.tasks);
    assert.equal(sum.registered, 3);
    for (const s of TASK_STATUSES) assert.equal(typeof sum[s], 'number');
  });

  it('exposes owned resources for W4 without deleting anything', () => {
    const r = createTask({ title: 'T', projectId: 'a', workspacePath: 'F:\\p', worktreePath: 'F:\\p\\wt', ownership: { processes: [{ pid: 123, verified: true }, { pid: 456, verified: false }], tempAssets: ['C:\\tmp\\x'] } });
    assert.ok(r.ok);
    if (!r.ok) return;
    const owned = ownedResources(r.task);
    assert.deepEqual(owned.processes.map((p) => p.pid), [123]);
    assert.deepEqual(owned.worktreePaths, ['F:\\p\\wt']);
    assert.deepEqual(owned.tempAssets, ['C:\\tmp\\x']);
  });
});
