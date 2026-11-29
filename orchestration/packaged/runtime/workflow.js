// One executable transition definition, shared by Store and the read-only inspector.
export const successRole = Object.freeze({ planner: 'builder', builder: 'evaluator', evaluator: 'finish', pm: 'planner', finish: 'finish' });
export const failureRoles = Object.freeze(['builder', 'planner', 'pm']);
