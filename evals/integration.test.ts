import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
import {Store} from '../runtime/store.js';
import {Controller} from '../runtime/controller.js';
import {workers,projectTree,projectOverview,workerLogs} from '../runtime/inspection.js';
import {GitHubOutbox,authorize,type Operation} from '../runtime/github.js';
import {runIsolated,type IsolatedConfig} from '../runtime/isolated-run.js';
function fixture(t:test.TestContext){const root=mkdtempSync(join(tmpdir(),'uah-integration-')),store=new Store(join(root,'state.db'));store.project('p',root,1,0,'https://github.com/users/test/projects/1');t.after(()=>{store.close();rmSync(root,{recursive:true});});return{root,store};}
const policy={write:true,testRepositories:['test/harness'],testProjects:['PVT_test']};
test('custom fields are independently superseded and reconciled alongside Status',async t=>{
  const {store}=fixture(t),remote=new Map();const box=new GitHubOutbox(store,policy,{find:async(_key,op)=>'field'in op&&remote.get(op.field)===JSON.stringify(op.kind==='card'?op.option:op.kind==='field'?op.value:null),apply:async(_key,op)=>{if('field'in op)remote.set(op.field,JSON.stringify(op.kind==='card'?op.option:op.kind==='field'?op.value:null));}});
  const card:Operation={kind:'card',repo:'test/harness',project:'PVT_test',content:'I_a',field:'status',option:'running'};
  const field:Operation={kind:'field',repo:card.repo,project:card.project,content:card.content,field:'role',value:{text:'builder'}};
  box.enqueue('status',card);box.enqueue('role',field);box.enqueue('role-new',{...field,value:{text:'evaluator'}});await box.flush();
  assert.equal(store.db.prepare("SELECT state FROM outbox WHERE id='status'").get()!.state,'done');assert.equal(store.db.prepare("SELECT state FROM outbox WHERE id='role'").get()!.state,'superseded');assert.equal(remote.size,2);
  remote.set('role','drift');await box.flush();assert.equal(remote.get('role'),JSON.stringify({text:'evaluator'}));
});
test('custom field authorization never expands beyond approved repo and board',()=>{
  const field:Operation={kind:'field',repo:'test/harness',project:'PVT_test',content:'I_a',field:'role',value:{text:'builder'}};
  assert.throws(()=>authorize({...policy,write:false},field));assert.throws(()=>authorize(policy,{...field,project:'production'}));assert.throws(()=>authorize(policy,{...field,value:{number:5} as any}));assert.throws(()=>authorize(policy,{...field,value:{text:'x',singleSelectOptionId:'x'} as any}));
});
test('inspection shows task ownership, sequential predecessors, project scope and decisions',async t=>{
  const {root,store}=fixture(t);mkdirSync(join(root,'q'));store.project('q',join(root,'q'));store.add({id:'a',project:'p',issue:'mock:a',prompt:'fixture'});store.add({id:'b',project:'q',issue:'mock:b',prompt:'fixture'});
  await new Controller(store).run();const p=workers(store,'p');assert.equal(p.length,4);assert(p.every(x=>x.parentId==='a'&&x.task==='a'));assert.equal(p[0].previousId,null);assert.equal(p[1].previousId,p[0].id);assert.equal(workers(store,undefined,p[0].id).length,1);assert.equal(projectTree(store,'p').tasks.length,1);assert.equal(projectOverview(store)[0].counts.done,1);assert.equal(p[0].access.resumeSupported,false);
});
test('running provider session and log access use owned markers; foreign log rejected',t=>{
  const {root,store}=fixture(t);store.add({id:'a',project:'p',issue:'mock:a',prompt:'fixture'});store.acquireController('controller');const task=store.claim('controller')!;
  const job=join(root,'job');mkdirSync(job);writeFileSync(join(job,'.uah-owner'),'token');writeFileSync(join(job,'started.txt'),'token\n1234');writeFileSync(join(job,'config.json'),JSON.stringify({executable:'claude.exe',args:['--no-session-persistence']}));writeFileSync(join(job,'stdout.txt'),'{}\n{"session_id":"synthetic-current-session","type":"system"}');
  store.own({id:'resource',task:task.id,lease:task.lease!,kind:'process',path:job,identity:'token'});
  const active=workers(store,undefined,'synthetic-current-session');assert.equal(active.length,1);assert.equal(active[0].state,'running');assert.equal(active[0].processes[0]!.pid,1234);assert(workerLogs(store,task.lease!,1)[0].stdout.includes('synthetic-current-session'));
  writeFileSync(join(job,'.uah-owner'),'foreign');assert.throws(()=>workerLogs(store,task.lease!),/ownership/);assert.throws(()=>workerLogs(store,task.lease!,201),/lines/);
});
test('CLI project/tree/worker/session/board entry points work on isolated state',async t=>{
  const {root,store}=fixture(t);store.add({id:'cli-task',project:'p',issue:'mock:cli',prompt:'fixture'});await new Controller(store).run();
  const cli=(...args:string[])=>JSON.parse(execFileSync(process.execPath,[resolve('dist/runtime/cli.js'),...args],{encoding:'utf8',windowsHide:true,env:{...process.env,UAH_STATE:root},stdio:['ignore','pipe','pipe']}));
  assert.equal(cli('projects')[0].counts.done,1);assert.equal(cli('tree','p').tasks[0].id,'cli-task');const list=cli('workers','p');assert.equal(list.length,4);assert.equal(cli('session',list[0].id)[0].task,'cli-task');assert.deepEqual(cli('worker-logs',list[0].id),[]);assert.equal(cli('board','p').url,'https://github.com/users/test/projects/1');assert.deepEqual(cli('decisions'),[]);
});
test('isolated runner rejects production mode, expired credentials and workspace mismatch without launch',async t=>{
  const {root,store}=fixture(t),credential=join(root,'synthetic-credentials.json');
  const config={mode:'isolated-test',credentialFile:credential,controlRoot:join(root,'control'),workspaces:{p:root}} as IsolatedConfig;
  await assert.rejects(runIsolated(store,{...config,mode:'production' as any}),/isolated/);
  if(process.platform!=='win32')return;
  writeFileSync(credential,JSON.stringify({claudeAiOauth:{accessToken:'synthetic-not-a-token',expiresAt:0}}));await assert.rejects(runIsolated(store,config),/expiring/);
  writeFileSync(credential,JSON.stringify({claudeAiOauth:{accessToken:'synthetic-not-a-token',expiresAt:Date.now()+300000}}));mkdirSync(join(root,'other'));await assert.rejects(runIsolated(store,{...config,workspaces:{p:join(root,'other')}}),/workspace/);assert.equal(store.resources().length,0);
});

test('isolated runner rejects dot-prefixed child control paths, overlapping projects and cross-project verifiers',async t=>{
  if(process.platform!=='win32'){t.skip('Windows isolated runner');return;}
  const {root,store}=fixture(t),credential=join(root,'synthetic-credentials.json'),workspace=join(root,'workspace'),other=join(root,'other');
  mkdirSync(workspace);mkdirSync(other);store.project('r',workspace);store.project('q',other);
  writeFileSync(credential,JSON.stringify({claudeAiOauth:{accessToken:'synthetic-not-a-token',expiresAt:Date.now()+300000}}));
  const config:IsolatedConfig={mode:'isolated-test',credentialFile:credential,controlRoot:join(root,'control'),workspaces:{r:workspace,q:other}};
  await assert.rejects(runIsolated(store,{...config,controlRoot:join(workspace,'..control')}),/control files/);
  await assert.rejects(runIsolated(store,{...config,workspaces:{r:workspace,q:workspace}}),/overlap/);
  const verifier=join(other,'verify.cjs');writeFileSync(verifier,'process.exit(0)');await assert.rejects(runIsolated(store,{...config,verifiers:{r:verifier}}),/every editable workspace/);
  const exposed=join(workspace,'credentials.json');writeFileSync(exposed,JSON.stringify({claudeAiOauth:{accessToken:'synthetic-not-a-token',expiresAt:Date.now()+300000}}));
  await assert.rejects(runIsolated(store,{...config,credentialFile:exposed}),/credentials must/);assert.equal(store.resources().length,0);
});
