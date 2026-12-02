export type Role = 'planner' | 'builder' | 'evaluator' | 'finish' | 'pm';
export type State = 'ready' | 'running' | 'waiting_human' | 'recovering' | 'cleanup' | 'done' | 'cancelled';
export type Provider = 'mock' | 'codex' | 'claude' | 'opencode';
export interface Project { id: string; root: string; priority: number; slots: number; paused: number; board: string | null }
export interface RoleSelection { provider: Provider; account?: string | null; model?: string | null }
export interface ExecutionPlan {
  roles?: Partial<Record<Role, RoleSelection>>;
  allowUnattended?: boolean;
  timeoutMs?: number;
}
export interface Task {
  id: string; project: string; issue: string; prompt: string; role: Role; state: State;
  provider: Provider; attempt: number; max_attempts: number; failures: number; last_failure: string | null;
  budget: number; spent: number; reserve: number; lease: string | null; owner: string | null;
  expires: number | null; control: string; session: string | null; plan: string | null;
}
export interface Evidence { command: string; result: 'PASS' | 'FAIL' | 'NOT_TESTED'; artifact: string }
export interface Handoff {
  taskId: string; lease: string; role: Role; outcome: 'pass' | 'fail' | 'human';
  changedFiles: string[]; commits: string[]; checks: Evidence[];
  failure: null | { code: string; reason: string; route: 'builder' | 'planner' | 'pm' };
  nextAction: string; cost: number | null; session: string | null;
  decision?: { problem: string; impact: string; options: string[]; recommendation: string; reason: string };
}
export interface Resource { id: string; task: string; lease: string; kind: 'process' | 'worktree' | 'temp'; path: string; identity: string; status: string }
export function invariant(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}
export function validateHandoff(h: Handoff): void {
  invariant(h && typeof h === 'object', 'handoff must be an object');
  invariant(['pass', 'fail', 'human'].includes(h.outcome), 'invalid outcome');
  invariant(['planner', 'builder', 'evaluator', 'finish', 'pm'].includes(h.role), 'invalid role');
  invariant(typeof h.taskId === 'string' && typeof h.lease === 'string', 'missing task/lease');
  invariant(Array.isArray(h.changedFiles) && h.changedFiles.every(x => typeof x === 'string'), 'invalid changedFiles');
  invariant(Array.isArray(h.commits) && h.commits.every(x => /^[0-9a-f]{40}$/.test(x)), 'invalid commits');
  invariant(Array.isArray(h.checks) && h.checks.every(x => x && typeof x.command === 'string' && ['PASS','FAIL','NOT_TESTED'].includes(x.result) && typeof x.artifact === 'string'), 'invalid checks');
  invariant(h.cost === null || (Number.isFinite(h.cost) && h.cost >= 0), 'invalid cost');
  invariant(h.session === null || typeof h.session === 'string', 'invalid session');
  invariant(typeof h.nextAction === 'string' && h.nextAction.length > 0, 'missing next action');
  if (h.outcome === 'fail') invariant(h.failure && ['builder','planner','pm'].includes(h.failure.route) && h.failure.code && h.failure.reason, 'missing failure cause/route');
  if (h.outcome === 'human') invariant(h.decision && h.decision.problem && h.decision.impact && h.decision.options.length >= 2 && h.decision.options.includes(h.decision.recommendation) && h.decision.reason, 'incomplete human decision');
  if (h.outcome === 'pass' && h.role === 'evaluator') invariant(h.checks.length > 0 && h.checks.every(x => x.result === 'PASS' && x.artifact), 'evaluator needs passing evidence');
}
