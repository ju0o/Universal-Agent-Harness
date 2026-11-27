import type {Role} from './types.js';
// One executable transition definition, shared by Store and the read-only inspector.
export const successRole:Readonly<Record<Role,Role>>=Object.freeze({planner:'builder',builder:'evaluator',evaluator:'finish',pm:'planner',finish:'finish'});
export const failureRoles=Object.freeze(['builder','planner','pm'] as const);
