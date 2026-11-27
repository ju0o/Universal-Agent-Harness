import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Store} from '../runtime/store.js';
import {Controller,mockExecutor} from '../runtime/controller.js';
import {codexTestAuth,isolatedCodex} from '../runtime/codex-isolated.js';
import {isolatedClaude} from '../runtime/claude-isolated.js';
import {deliveryStatus} from '../runtime/delivery.js';
import {runManaged} from '../runtime/managed-process.js';
import {performance} from 'node:perf_hooks';
function fixture(t:test.TestContext){const root=mkdtempSync(join(tmpdir(),'uah-stabilize-'));const store=new Store(join(root,'state.db'));store.project('p',root);t.after(()=>{store.close();rmSync(root,{recursive:true});});return {root,store};}
test('human answer reaches resumed role automatically in the same bounded Controller run',async t=>{
 const {store}=fixture(t);store.add({id:'a',project:'p',issue:'mock:decision',prompt:'pick a color',maxAttempts:6});let answered=false,received=false;
 const mock=mockExecutor();const c=new Controller(store,async(task,signal)=>{
  if(task.role==='planner'&&!answered)return {...await mock(task,signal),outcome:'human',decision:{problem:'색상',impact:'이 작업만 대기',options:['파랑','초록'],recommendation:'파랑',reason:'fixture'}};
  if(task.role==='planner'){received=task.prompt.includes('초록')&&task.prompt.includes('synthetic test actor');assert(received);}
  return mock(task,signal);
 },1,{waitForDecisionsMs:2000,onState:task=>{if(task.state==='waiting_human'&&!answered)setTimeout(()=>{answered=true;store.decide(String(store.decisions()[0].id),'초록','synthetic test actor');},25);}});
 await c.run();assert.equal(store.task('a').state,'done');assert(received);assert.equal(store.task('a').max_attempts,6);assert.equal(store.decisions().length,0);
});
test('decision waiting has a finite deadline and never changes budgets',async t=>{
 const {store}=fixture(t);store.add({id:'a',project:'p',issue:'mock:wait',prompt:'fixture',budget:.2});await assert.rejects(new Controller(store,undefined,1,{waitForDecisionsMs:300001}).run(),/bounded/);
 const started=Date.now();await new Controller(store,mockExecutor({human:true}),1,{waitForDecisionsMs:20}).run();assert(Date.now()-started<1000);assert.equal(store.task('a').state,'waiting_human');assert.equal(store.task('a').budget,.2);
});
test('decision idle polling uses only the remaining wait budget despite a wall-clock rollback',async()=>{
 // This isolated clock test complements the unchanged real SQLite <1s test.
 // No database writes are timed here: only the Controller's idle wait policy.
 let released=false, polls=0;
 const store={acquireController:()=>true,recover:()=>0,claim:()=>null,
  decisions:()=>{polls++;return [{id:'pending'}];},tasks:()=>[],
  releaseController:()=>{released=true;}} as unknown as Store;
 const original=Date.now;let calls=0;
 Date.now=()=>original()-(++calls===2?60_000:0);
 const started=performance.now();
 try{await new Controller(store,undefined,1,{waitForDecisionsMs:20}).run();}
 finally{Date.now=original;}
 assert(performance.now()-started<90,'20ms idle budget must not sleep a full 100ms poll interval');
 assert(released);assert(polls>0);
});
test('resumption is explicit and isolated; untrusted session arguments are rejected',()=>{
 const id='aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';const c=isolatedCodex('home','prompt','planner',{persist:true,session:id});assert(c.args.indexOf('--sandbox')<c.args.indexOf('resume'));assert(c.args.includes('--ignore-user-config'));assert(!c.args.includes('--ephemeral'));assert(!c.args.includes('--dangerously-bypass-approvals-and-sandbox'));
 assert.throws(()=>isolatedCodex('home','prompt','builder',{session:'--last'}));assert.throws(()=>isolatedCodex('home','prompt','builder',{session:id}));assert.throws(()=>isolatedCodex('home','prompt','builder',{persist:true,session:'------------------------------------'}));assert.throws(()=>isolatedClaude('home','prompt','planner','synthetic',{session:id}));
});
test('Codex auth cache excludes refresh tokens, rejects expiry/overwrite, and is removed',t=>{
 const {root}=fixture(t),source=join(root,'source.json'),home=join(root,'home');
 writeFileSync(source,JSON.stringify({tokens:{access_token:'invalid',refresh_token:'synthetic-refresh'}}));assert.throws(()=>codexTestAuth(source,home),/expiring/);assert(!existsSync(join(home,'auth.json')));
 const payload=Buffer.from(JSON.stringify({exp:Math.floor(Date.now()/1000)+600})).toString('base64url');writeFileSync(source,JSON.stringify({tokens:{access_token:'synthetic.'+payload+'.signature',refresh_token:'synthetic-refresh',id_token:'synthetic-id'}}));
 const auth=codexTestAuth(source,home);assert.equal(JSON.parse(readFileSync(join(home,'auth.json'),'utf8')).tokens.refresh_token,'');assert.throws(()=>codexTestAuth(source,home),/EEXIST/);assert.deepEqual(auth.dispose(),{ownedAuthRemoved:true,originalUnchanged:true});
});
test('implementation and latest verification do not imply merge or deployment',async t=>{
 const {store}=fixture(t);store.add({id:'a',project:'p',issue:'mock:delivery',prompt:'fixture'});await new Controller(store).run();const done=deliveryStatus(store,'a');assert.equal(done.implementation,'complete');assert.equal(done.verification,'complete');assert.equal(done.merge,'unknown');assert.equal(done.deployment,'unknown');
 store.db.prepare('INSERT INTO results(task,lease,payload) VALUES(?,?,?)').run('a','later-builder',JSON.stringify({role:'builder',outcome:'pass'}));assert.equal(deliveryStatus(store,'a').verification,'pending');
 const observed=deliveryStatus(store,'a',{merged:false,deployed:false,evidenceUrl:'https://github.com/test/repo/pull/1'});assert.equal(observed.merge,'not_merged');assert.equal(observed.deployment,'not_deployed');
});
test('actual Windows job metrics include owned child CPU and committed memory',{skip:process.platform!=='win32'},async t=>{
 const {root}=fixture(t);const child="const a=Buffer.alloc(32*1024*1024,1);const end=Date.now()+150;while(Date.now()<end){Math.sqrt(Math.random());}console.log(a.length)";
 const r=await runManaged(process.execPath,['-e',`require('child_process').spawnSync(process.execPath,['-e',${JSON.stringify(child)}],{stdio:'inherit'})`],{cwd:root,controlRoot:root});assert(r.allExited);assert.equal(r.exitCode,0);assert((r.totalProcesses??0)>=2);assert((r.cpuMs??0)>0);assert((r.peakJobCommittedBytes??0)>16*1024*1024);assert((r.wallMs??0)>=150);
});
