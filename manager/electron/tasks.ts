// Tasks linked to Workspace projects. Task metadata is stored in the SAME
// Registry root (`<root>/Registry/tasks.json`) and every change is appended to
// the existing `<root>/Registry/journal.jsonl`. This is not a second project
// registry; it is task/ownership metadata that W4 Maintenance can consume.

export type TaskStatus = 'registered' | 'started' | 'running' | 'completed' | 'failed' | 'unknown';
export const TASK_STATUSES: readonly TaskStatus[] = ['registered', 'started', 'running', 'completed', 'failed', 'unknown'];
export const TASK_STATUS_LABEL: Record<string, string> = {
  registered: '등록됨(요청)', started: '시작됨(미검증)', running: '실행 중(검증)', completed: '완료', failed: '실패', unknown: '확인 불가',
};

export interface OwnedProcess { pid: number; startedAt?: string; command?: string; executable?: string; verified?: boolean }
export interface TaskOwnership {
  processes: OwnedProcess[];
  worktreePath: string | null;
  tempAssets: string[];
  tmuxSession: string | null;
  tmuxPane: string | null;
}

export interface Task {
  id: string;
  title: string;
  role: string;
  status: TaskStatus;
  projectId: string;
  workspacePath: string;
  worktreePath: string | null;
  host: string;
  provider: string;
  accountId: string | null;
  nativeSession: string | null;
  tmuxSession: string | null;
  tmuxPane: string | null;
  startedAt: string | null;
  endedAt: string | null;
  lastCheckedAt: string | null;
  liveState: 'alive' | 'not-found' | 'unknown' | null;
  orchestrationTaskId: string | null;
  ownership: TaskOwnership;
  result: string | null;
  handoff: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TasksData { schema_version: number; tasks: Task[]; raw: Record<string, unknown> }

const MAX_TASKS = 500;

function asString(v: unknown, d = ''): string { return typeof v === 'string' ? v : d; }
function asNullableString(v: unknown): string | null { return typeof v === 'string' ? v : null; }

function normOwnership(raw: unknown): TaskOwnership {
  const o = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  const procs = Array.isArray(o.processes) ? o.processes.filter((p) => p && typeof p === 'object').map((p) => {
    const r = p as Record<string, unknown>;
    return { pid: typeof r.pid === 'number' ? r.pid : Number(r.pid) || 0, startedAt: asNullableString(r.startedAt) ?? undefined, command: asNullableString(r.command) ?? undefined, executable: asNullableString(r.executable) ?? undefined, verified: r.verified === true };
  }).filter((p) => p.pid > 0) : [];
  return {
    processes: procs,
    worktreePath: asNullableString(o.worktreePath),
    tempAssets: Array.isArray(o.tempAssets) ? (o.tempAssets as unknown[]).filter((x): x is string => typeof x === 'string').slice(0, 50) : [],
    tmuxSession: asNullableString(o.tmuxSession),
    tmuxPane: asNullableString(o.tmuxPane),
  };
}

export function normalizeTask(raw: unknown): Task | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const id = asString(r.id).trim();
  if (!id) return null;
  const status = TASK_STATUSES.includes(asString(r.status) as TaskStatus) ? asString(r.status) as TaskStatus : 'unknown';
  return {
    id,
    title: asString(r.title, id),
    role: asString(r.role),
    status,
    projectId: asString(r.projectId),
    workspacePath: asString(r.workspacePath),
    worktreePath: asNullableString(r.worktreePath),
    host: asString(r.host),
    provider: asString(r.provider, 'manual'),
    accountId: asNullableString(r.accountId),
    nativeSession: asNullableString(r.nativeSession),
    tmuxSession: asNullableString(r.tmuxSession),
    tmuxPane: asNullableString(r.tmuxPane),
    startedAt: asNullableString(r.startedAt),
    endedAt: asNullableString(r.endedAt),
    lastCheckedAt: asNullableString(r.lastCheckedAt),
    liveState: r.liveState === 'alive' || r.liveState === 'not-found' || r.liveState === 'unknown' ? r.liveState : null,
    orchestrationTaskId: asNullableString(r.orchestrationTaskId),
    ownership: normOwnership(r.ownership),
    result: asNullableString(r.result),
    handoff: asNullableString(r.handoff),
    createdAt: asString(r.createdAt),
    updatedAt: asString(r.updatedAt),
  };
}

export function parseTasks(raw: unknown): { ok: true; data: TasksData } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: 'tasks-not-an-object' };
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.tasks)) return { ok: false, error: 'tasks-missing-array' };
  const tasks = (obj.tasks as unknown[]).map(normalizeTask).filter((t): t is Task => t !== null);
  return { ok: true, data: { schema_version: typeof obj.schema_version === 'number' ? obj.schema_version : 1, tasks, raw: obj } };
}

export interface CreateTaskInput {
  id?: string;
  title: string;
  role?: string;
  projectId: string;
  workspacePath: string;
  worktreePath?: string | null;
  host?: string;
  provider?: string;
  accountId?: string | null;
  status?: TaskStatus;
  nativeSession?: string | null;
  tmuxSession?: string | null;
  tmuxPane?: string | null;
  orchestrationTaskId?: string | null;
  ownership?: Partial<TaskOwnership>;
}

export function createTask(input: CreateTaskInput, now = new Date().toISOString()): { ok: true; task: Task } | { ok: false; error: string } {
  if (!input.title || !input.title.trim()) return { ok: false, error: 'title-required' };
  if (!input.projectId || !input.projectId.trim()) return { ok: false, error: 'project-required' };
  if (!input.workspacePath || !input.workspacePath.trim()) return { ok: false, error: 'workspace-required' };
  const id = (input.id?.trim()) || `task-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const status = input.status && TASK_STATUSES.includes(input.status) ? input.status : 'registered';
  return {
    ok: true,
    task: {
      id, title: input.title.trim().slice(0, 200), role: (input.role ?? '').slice(0, 60), status,
      projectId: input.projectId.trim().slice(0, 120), workspacePath: input.workspacePath.trim().slice(0, 2048),
      worktreePath: input.worktreePath ? input.worktreePath.trim().slice(0, 2048) : null,
      host: (input.host ?? '').slice(0, 80), provider: (input.provider ?? 'manual').slice(0, 40),
      accountId: input.accountId ? input.accountId.slice(0, 2048) : null,
      nativeSession: input.nativeSession ?? null, tmuxSession: input.tmuxSession ?? null, tmuxPane: input.tmuxPane ?? null,
      startedAt: status === 'registered' ? null : now, endedAt: status === 'completed' ? now : null, lastCheckedAt: null, liveState: null, orchestrationTaskId: input.orchestrationTaskId ?? null,
      ownership: {
        processes: input.ownership?.processes ?? [], worktreePath: input.ownership?.worktreePath ?? input.worktreePath ?? null,
        tempAssets: input.ownership?.tempAssets ?? [], tmuxSession: input.ownership?.tmuxSession ?? input.tmuxSession ?? null,
        tmuxPane: input.ownership?.tmuxPane ?? input.tmuxPane ?? null,
      },
      result: null, handoff: null, createdAt: now, updatedAt: now,
    },
  };
}

export function applyCreate(raw: Record<string, unknown>, task: Task): { ok: true; data: Record<string, unknown> } | { ok: false; error: string } {
  const list = Array.isArray(raw.tasks) ? raw.tasks as unknown[] : [];
  if (list.some((t) => t && typeof t === 'object' && asString((t as Record<string, unknown>).id) === task.id)) return { ok: false, error: 'already-exists' };
  if (list.length >= MAX_TASKS) return { ok: false, error: 'too-many-tasks' };
  return { ok: true, data: { ...raw, schema_version: typeof raw.schema_version === 'number' ? raw.schema_version : 1, tasks: [...list, task] } };
}

const PATCHABLE: (keyof Task)[] = ['title', 'role', 'status', 'projectId', 'workspacePath', 'worktreePath', 'host', 'provider', 'accountId', 'nativeSession', 'tmuxSession', 'tmuxPane', 'startedAt', 'endedAt', 'lastCheckedAt', 'liveState', 'orchestrationTaskId', 'ownership', 'result', 'handoff'];

export function applyUpdate(raw: Record<string, unknown>, id: string, patch: Partial<Task>, now = new Date().toISOString()): { ok: true; data: Record<string, unknown>; task: Task } | { ok: false; error: string } {
  const list = Array.isArray(raw.tasks) ? raw.tasks as unknown[] : [];
  const idx = list.findIndex((t) => t && typeof t === 'object' && asString((t as Record<string, unknown>).id) === id);
  if (idx < 0) return { ok: false, error: 'not-found' };
  const current = normalizeTask(list[idx]);
  if (!current) return { ok: false, error: 'task-corrupt' };
  const next: Task = { ...current, updatedAt: now };
  for (const key of PATCHABLE) {
    if (patch[key] === undefined) continue;
    if (key === 'ownership') next.ownership = normOwnership(patch.ownership);
    else if (key === 'status') {
      if (!TASK_STATUSES.includes(patch.status as TaskStatus)) return { ok: false, error: 'status-invalid' };
      next.status = patch.status as TaskStatus;
      if (next.status === 'completed') next.endedAt = next.endedAt ?? now;
      if (next.status === 'running' || next.status === 'started') next.startedAt = next.startedAt ?? now;
    } else (next as unknown as Record<string, unknown>)[key] = patch[key];
  }
  const copy = list.slice(); copy[idx] = next;
  return { ok: true, data: { ...raw, tasks: copy }, task: next };
}

export function applyComplete(raw: Record<string, unknown>, id: string, input: { result?: string | null; handoff?: string | null }, now = new Date().toISOString()): { ok: true; data: Record<string, unknown>; task: Task } | { ok: false; error: string } {
  const patch: Partial<Task> = { status: 'completed', endedAt: now, result: input.result ?? null, handoff: input.handoff ?? null };
  return applyUpdate(raw, id, patch, now);
}

export function filterTasks(tasks: Task[], opts: { query?: string; projectId?: string; host?: string; provider?: string; status?: string }): Task[] {
  const q = (opts.query ?? '').trim().toLowerCase();
  return tasks.filter((t) => {
    if (opts.projectId && t.projectId !== opts.projectId) return false;
    if (opts.host && t.host !== opts.host) return false;
    if (opts.provider && t.provider !== opts.provider) return false;
    if (opts.status && t.status !== opts.status) return false;
    if (q) { const hay = `${t.id} ${t.title} ${t.projectId} ${t.provider} ${t.host} ${t.role}`.toLowerCase(); if (!hay.includes(q)) return false; }
    return true;
  });
}

export function summarizeTasks(tasks: Task[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const s of TASK_STATUSES) out[s] = 0;
  for (const t of tasks) out[t.status] = (out[t.status] ?? 0) + 1;
  return out;
}

/** W4 data contract: the resources this task claims ownership of (no deletion). */
export function ownedResources(task: Task): { processes: OwnedProcess[]; worktreePaths: string[]; tempAssets: string[]; tmux: { session: string | null; pane: string | null } } {
  return {
    processes: task.ownership.processes.filter((p) => p.verified === true),
    worktreePaths: [task.ownership.worktreePath ?? task.worktreePath].filter((p): p is string => !!p),
    tempAssets: task.ownership.tempAssets.slice(),
    tmux: { session: task.ownership.tmuxSession ?? task.tmuxSession, pane: task.ownership.tmuxPane ?? task.tmuxPane },
  };
}
