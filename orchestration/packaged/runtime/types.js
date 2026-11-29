export function invariant(condition, message) {
    if (!condition)
        throw new Error(message);
}
export function validateHandoff(h) {
    invariant(h && typeof h === 'object', 'handoff must be an object');
    invariant(['pass', 'fail', 'human'].includes(h.outcome), 'invalid outcome');
    invariant(['planner', 'builder', 'evaluator', 'finish', 'pm'].includes(h.role), 'invalid role');
    invariant(typeof h.taskId === 'string' && typeof h.lease === 'string', 'missing task/lease');
    invariant(Array.isArray(h.changedFiles) && h.changedFiles.every(x => typeof x === 'string'), 'invalid changedFiles');
    invariant(Array.isArray(h.commits) && h.commits.every(x => /^[0-9a-f]{40}$/.test(x)), 'invalid commits');
    invariant(Array.isArray(h.checks) && h.checks.every(x => x && typeof x.command === 'string' && ['PASS', 'FAIL', 'NOT_TESTED'].includes(x.result) && typeof x.artifact === 'string'), 'invalid checks');
    invariant(h.cost === null || (Number.isFinite(h.cost) && h.cost >= 0), 'invalid cost');
    invariant(h.session === null || typeof h.session === 'string', 'invalid session');
    invariant(typeof h.nextAction === 'string' && h.nextAction.length > 0, 'missing next action');
    if (h.outcome === 'fail')
        invariant(h.failure && ['builder', 'planner', 'pm'].includes(h.failure.route) && h.failure.code && h.failure.reason, 'missing failure cause/route');
    if (h.outcome === 'human')
        invariant(h.decision && h.decision.problem && h.decision.impact && h.decision.options.length >= 2 && h.decision.options.includes(h.decision.recommendation) && h.decision.reason, 'incomplete human decision');
    if (h.outcome === 'pass' && h.role === 'evaluator')
        invariant(h.checks.length > 0 && h.checks.every(x => x.result === 'PASS' && x.artifact), 'evaluator needs passing evidence');
}
