// Extend the existing real two-project probe with one dependent real issue.
// Test-only: refuses an already-started, unmarked or external fixture.
import assert from 'node:assert/strict';
import {readFileSync,realpathSync,existsSync} from 'node:fs';
import {join,relative,resolve,isAbsolute} from 'node:path';
import {Store} from '../dist/runtime/store.js';
import {environmentRoot} from '../dist/runtime/environment-cli.js';

const request=JSON.parse(readFileSync(resolve(process.argv[2]),'utf8'));
const tests=realpathSync(join(environmentRoot(),'tests')),root=realpathSync(request.root);
const inside=relative(tests,root);
assert(inside&&!inside.startsWith('..')&&!isAbsolute(inside));
assert.equal(request.config.mode,'new-cli-test');
assert.equal(request.db,join(root,'control','state.db'));
assert(existsSync(request.db));
const workspace=realpathSync(request.config.workspaces['panel-alpha']);
assert.equal(workspace,join(root,'panel-alpha'));
const owner=JSON.parse(readFileSync(join(workspace,'.uah-test-workspace.json'),'utf8'));
assert.equal(owner.owner,'UAH-CLI-ENV-20261127');
assert.equal(owner.purpose,'synthetic-test');
const store=new Store(request.db);
try{
 assert.deepEqual(store.tasks().map(t=>t.id).sort(),['alpha','beta']);
 assert(store.tasks().every(t=>t.attempt===0&&t.state==='ready'));
 assert.equal(store.resources().length,0);
 assert.equal(store.db.prepare('SELECT count(*) AS n FROM controller').get().n,0);
 store.add({id:'next',project:'panel-alpha',issue:'mock:panels/next',provider:'codex',dependencies:['alpha','beta'],maxAttempts:4,budget:1,
  prompt:"Project ALPHA follow-up. Verify app.cjs numeric addition and context 'ALPHA'. Planner plans; Builder only changes app.cjs if needed. Evaluator and Finish report the supplied external verifier. No network/install/other files. Return the exact handoff JSON."});
 console.log(JSON.stringify({kind:'SYNTHETIC_FIXTURE_PREPARED_FOR_ACTUAL_CODEX',addedTask:'next',dependsOn:['alpha','beta'],maxAdditionalModelCalls:4,modelsStarted:0}));
}finally{store.close();}
