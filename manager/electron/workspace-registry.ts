// Workspace Registry (pure logic). The single source of truth is the existing
// ws CLI Registry file `<root>/Registry/projects.json` and its append-only
// `<root>/Registry/journal.jsonl`. This module never owns a separate database;
// it only parses/validates/transforms the existing JSON so the GUI and CLI read
// the same data. No Electron/node IO here so it is unit-testable.

export type ProjectStatus = 'PROTECTED' | 'RECOVER' | 'REVIEW' | 'ACTIVE' | 'UNKNOWN' | string;

export interface WorkspaceWorktree {
  path: string;
  branch?: string;
  dirty?: number;
  ahead?: number;
  upstream?: string | null;
  ok?: boolean;
  removed_at?: string;
}

export interface WorkspaceCheckout {
  path: string;
  branch?: string | null;
  dirty?: number;
  origin?: string;
}

export interface WorkspaceProject {
  id: string;
  name: string;
  status: ProjectStatus;
  protected: boolean;
  reason: string;
  origin: string | null;
  planned_path: string | null;
  primary: { path: string; branch?: string } | null;
  counts: { checkouts: number; worktrees: number; dirty_paths: number; unpushed_paths: number };
  checkouts: WorkspaceCheckout[];
  worktrees: WorkspaceWorktree[];
  path_migrated: boolean;
  archived: boolean;
  live_session: string | null;
  last_verified_at: string | null;
}

export interface RegistryData {
  projectList: WorkspaceProject[];
  summary: { projects: number; protected: number; byStatus: Record<string, number>; checkouts: number; worktrees: number };
  generatedAt: string | null;
  host: string | null;
  standardRoot: string | null;
  raw: Record<string, unknown>;
}

export const STATUS_LABEL: Record<string, string> = {
  PROTECTED: '보호', RECOVER: '복구 필요', REVIEW: '검토 필요', ACTIVE: '정상', UNKNOWN: '확인 불가',
};

function asString(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback;
}
function asBool(v: unknown): boolean { return v === true; }
function asNum(v: unknown, fallback = 0): number { return typeof v === 'number' && Number.isFinite(v) ? v : fallback; }

function normalizeProject(raw: unknown): WorkspaceProject | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const id = asString(r.id).trim();
  const name = asString(r.name).trim();
  if (!id && !name) return null;
  const primaryRaw = r.primary && typeof r.primary === 'object' ? r.primary as Record<string, unknown> : null;
  const primary = primaryRaw && typeof primaryRaw.path === 'string'
    ? { path: primaryRaw.path, ...(typeof primaryRaw.branch === 'string' ? { branch: primaryRaw.branch } : {}) }
    : null;
  const countsRaw = r.counts && typeof r.counts === 'object' ? r.counts as Record<string, unknown> : {};
  const checkouts = Array.isArray(r.checkouts)
    ? r.checkouts.filter((c): c is Record<string, unknown> => !!c && typeof c === 'object').map((c) => ({
      path: asString(c.path), branch: typeof c.branch === 'string' ? c.branch : null,
      dirty: typeof c.dirty === 'number' ? c.dirty : undefined, origin: typeof c.origin === 'string' ? c.origin : undefined,
    })).filter((c) => c.path)
    : [];
  const worktrees = Array.isArray(r.worktrees)
    ? r.worktrees.filter((w): w is Record<string, unknown> => !!w && typeof w === 'object').map((w) => ({
      path: asString(w.path), branch: typeof w.branch === 'string' ? w.branch : undefined,
      dirty: typeof w.dirty === 'number' ? w.dirty : undefined, ahead: typeof w.ahead === 'number' ? w.ahead : undefined,
      upstream: typeof w.upstream === 'string' ? w.upstream : null, ok: typeof w.ok === 'boolean' ? w.ok : undefined,
      removed_at: typeof w.removed_at === 'string' ? w.removed_at : undefined,
    })).filter((w) => w.path)
    : [];
  return {
    id: id || name,
    name: name || id,
    status: asString(r.status, 'UNKNOWN').toUpperCase(),
    protected: asBool(r.protected),
    reason: asString(r.reason),
    origin: typeof r.origin === 'string' ? r.origin : null,
    planned_path: typeof r.planned_path === 'string' ? r.planned_path : null,
    primary,
    counts: {
      checkouts: asNum(countsRaw.checkouts, checkouts.length),
      worktrees: asNum(countsRaw.worktrees, worktrees.length),
      dirty_paths: asNum(countsRaw.dirty_paths),
      unpushed_paths: asNum(countsRaw.unpushed_paths),
    },
    checkouts,
    worktrees,
    path_migrated: asBool(r.path_migrated),
    archived: asBool(r.archived),
    live_session: typeof r.live_session === 'string' ? r.live_session : null,
    last_verified_at: typeof r.last_verified_at === 'string' ? r.last_verified_at : null,
  };
}

/** Parse the existing Registry JSON defensively. Never throws on bad input. */
export function parseRegistry(raw: unknown): { ok: true; data: RegistryData } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: 'registry-not-an-object' };
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.projects)) return { ok: false, error: 'registry-missing-projects' };
  const projectList = (obj.projects as unknown[]).map(normalizeProject).filter((p): p is WorkspaceProject => p !== null);
  const byStatus: Record<string, number> = {};
  let protectedCount = 0;
  let checkouts = 0;
  let worktrees = 0;
  for (const p of projectList) {
    byStatus[p.status] = (byStatus[p.status] ?? 0) + 1;
    if (p.protected) protectedCount++;
    checkouts += p.counts.checkouts;
    worktrees += p.counts.worktrees;
  }
  return {
    ok: true,
    data: {
      projectList,
      summary: { projects: projectList.length, protected: protectedCount, byStatus, checkouts, worktrees },
      generatedAt: typeof obj.generated_at === 'string' ? obj.generated_at : null,
      host: typeof obj.host === 'string' ? obj.host : null,
      standardRoot: typeof obj.standard_root === 'string' ? obj.standard_root : null,
      raw: obj,
    },
  };
}

/** Convert between Windows and WSL/POSIX path styles, matching ws.py `to_native`. */
export function toNativePath(p: string | null, isWin: boolean): string {
  if (!p) return '';
  const s = p.replace(/\\/g, '/');
  if (isWin) {
    const m = /^\/mnt\/([A-Za-z])\/(.*)$/.exec(s);
    if (m) return `${m[1].toUpperCase()}:\\${m[2].replace(/\//g, '\\')}`;
    if (s.startsWith('//')) return s.replace(/\//g, '\\');
    if (s.startsWith('/')) return s;
    return s.replace(/\//g, '\\');
  }
  const m = /^([A-Za-z]):\/(.*)$/.exec(s);
  if (m) return `/mnt/${m[1].toLowerCase()}/${m[2]}`;
  return p;
}

export function isPosixInternalPath(p: string): boolean {
  const s = p.replace(/\\/g, '/');
  if (s.startsWith('//')) return false;
  return s.startsWith('/home/') || s.startsWith('/mnt/wsl/') || (s.startsWith('/') && !s.startsWith('/mnt/'));
}

/**
 * Recompute the Registry summary from projects, matching the keys the ws CLI
 * `status` prints (it echoes `data.summary` verbatim). Other summary keys are
 * preserved. Numeric totals derive from counts so GUI writes stay equal to what
 * the CLI reports after a register/edit.
 */
export function computeSummary(rawProjects: unknown[], existing: unknown): Record<string, unknown> {
  const base = existing && typeof existing === 'object' && !Array.isArray(existing) ? { ...(existing as Record<string, unknown>) } : {};
  let checkouts = 0, worktrees = 0, dirty = 0, unpushed = 0, protectedCount = 0;
  const byStatus: Record<string, number> = {};
  for (const raw of rawProjects) {
    if (!raw || typeof raw !== 'object') continue;
    const p = raw as Record<string, unknown>;
    const counts = p.counts && typeof p.counts === 'object' ? p.counts as Record<string, unknown> : {};
    checkouts += asNum(counts.checkouts);
    worktrees += asNum(counts.worktrees);
    dirty += asNum(counts.dirty_paths);
    unpushed += asNum(counts.unpushed_paths);
    if (p.protected === true) protectedCount++;
    const st = asString(p.status, 'UNKNOWN').toUpperCase();
    byStatus[st] = (byStatus[st] ?? 0) + 1;
  }
  return {
    ...base,
    projects: rawProjects.length,
    protected: protectedCount,
    protected_projects: protectedCount,
    by_status: byStatus,
    checkouts, worktrees, dirty_paths: dirty, unpushed_paths: unpushed,
  };
}

export function filterProjects(projects: WorkspaceProject[], opts: { status?: string; protectedOnly?: boolean; query?: string }): WorkspaceProject[] {
  const q = (opts.query ?? '').trim().toLowerCase();
  return projects.filter((p) => {
    if (opts.protectedOnly && !p.protected) return false;
    if (opts.status && p.status !== opts.status.toUpperCase()) return false;
    if (q) {
      const hay = `${p.id} ${p.name} ${p.origin ?? ''} ${p.primary?.path ?? ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export interface RegisterInput {
  id: string;
  name?: string;
  origin?: string;
  path: string;
  plannedPath?: string;
  protected?: boolean;
}

/** Validate and build a Registry project entry (does not mutate input data). */
export function buildRegisterEntry(input: RegisterInput): { ok: true; entry: WorkspaceProject & { registered_at: string } } | { ok: false; error: string } {
  const id = (input.id ?? '').trim();
  const path = (input.path ?? '').trim();
  if (!id) return { ok: false, error: 'id-required' };
  if (!path) return { ok: false, error: 'path-required' };
  if (id.length > 120) return { ok: false, error: 'id-too-long' };
  return {
    ok: true,
    entry: {
      id, name: (input.name ?? id).trim() || id,
      status: input.protected ? 'PROTECTED' : 'REVIEW',
      protected: input.protected === true,
      reason: 'GUI에서 등록 — 상태 재검토 필요',
      origin: input.origin?.trim() || null,
      planned_path: input.plannedPath?.trim() || path,
      primary: { path },
      counts: { checkouts: 1, worktrees: 0, dirty_paths: 0, unpushed_paths: 0 },
      checkouts: [{ path }],
      worktrees: [],
      path_migrated: input.plannedPath ? (input.plannedPath.trim() === path) : false,
      archived: false,
      live_session: null,
      last_verified_at: null,
      registered_at: new Date().toISOString(),
    },
  };
}

function rawProjects(obj: Record<string, unknown>): unknown[] {
  return Array.isArray(obj.projects) ? obj.projects as unknown[] : [];
}

/** Return a NEW raw Registry object with the entry appended (id/name unique). */
export function applyRegister(raw: Record<string, unknown>, entry: WorkspaceProject & { registered_at: string }): { ok: true; data: Record<string, unknown> } | { ok: false; error: string } {
  const list = rawProjects(raw);
  const exists = list.some((r) => {
    if (!r || typeof r !== 'object') return false;
    const o = r as Record<string, unknown>;
    return asString(o.id).toLowerCase() === entry.id.toLowerCase() || asString(o.name).toLowerCase() === entry.name.toLowerCase();
  });
  if (exists) return { ok: false, error: 'already-registered' };
  const data: Record<string, unknown> = { ...raw, projects: [...list, entry] };
  return { ok: true, data };
}

/** Metadata-only baseline path change; the actual project move is a separate action. */
export function applyPlannedPath(raw: Record<string, unknown>, id: string, plannedPath: string): { ok: true; data: Record<string, unknown> } | { ok: false; error: string } {
  const value = plannedPath.trim();
  if (!value) return { ok: false, error: 'path-required' };
  const list = rawProjects(raw);
  const idx = list.findIndex((r) => r && typeof r === 'object' && asString((r as Record<string, unknown>).id).toLowerCase() === id.toLowerCase());
  if (idx < 0) return { ok: false, error: 'not-found' };
  const next = list.slice();
  const prev = next[idx] as Record<string, unknown>;
  next[idx] = { ...prev, planned_path: value, path_migrated: false, move_notes: 'GUI에서 기준 경로 메타데이터만 변경(실제 이동 없음)' };
  return { ok: true, data: { ...raw, projects: next } };
}
