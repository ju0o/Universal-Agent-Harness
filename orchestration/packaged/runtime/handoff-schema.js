export function handoffSchema(task) {
    const text = { type: 'string' };
    const object = (properties) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
    return object({ taskId: { type: 'string', enum: [task.id] }, lease: { type: 'string', enum: [task.lease] }, role: { type: 'string', enum: [task.role] }, outcome: { type: 'string', enum: ['pass', 'fail', 'human'] },
        changedFiles: { type: 'array', items: text }, commits: { type: 'array', items: { type: 'string', pattern: '^[0-9a-f]{40}$' } },
        checks: { type: 'array', items: object({ command: text, result: { type: 'string', enum: ['PASS', 'FAIL', 'NOT_TESTED'] }, artifact: text }) },
        failure: { anyOf: [{ type: 'null' }, object({ code: text, reason: text, route: { type: 'string', enum: ['builder', 'planner', 'pm'] } })] },
        nextAction: text, cost: { type: ['number', 'null'] }, session: { type: ['string', 'null'] },
        decision: { anyOf: [{ type: 'null' }, object({ problem: text, impact: text, options: { type: 'array', items: text }, recommendation: text, reason: text })] } });
}
