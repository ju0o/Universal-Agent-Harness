import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync,mkdirSync,writeFileSync,rmSync,existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { execFileSync } from 'node:child_process';
import { Store } from '../runtime/store.js';
import { Controller,mockExecutor } from '../runtime/controller.js';
import { collectHandoff,agentExecutor,AgentExecutionError } from '../runtime/agent-executor.js';
import { parseEvents } from '../runtime/providers.js';
import { GitHubOutbox,creationIdentity,type Operation,type Transport } from '../runtime/github.js';
import type { Handoff,Task } from '../runtime/types.js';
import type { ManagedResult } from '../runtime/managed-process.js';
import { cleanupWorktree } from '../runtime/cleanup.js';

function fixture(t:test.TestContext) {
  const root=mkdtempSync(join(tmpdir(),'uah-followup-')),store=new Store(join(root,'state.db'));store.project('p',root,1);
  t.after(()=>{store.close();rmSync(root,{recursive:true});});
  const add=(id='a',project='p',provider:Task['provider']='mock')=>store.add({id,project,provider,issue:'mock:'+id,prompt:'fixture'});
  const claim=()=>{store.acquireController('test');return store.claim('test')!;};
  return {root,store,add,claim};
}
const h=(task:Task):Handoff=>({taskId:task.id,lease:task.lease!,role:task.role,outcome:'pass',changedFiles:[],commits:[],checks:[{command:'fixture',result:'PASS',artifact:'mock://fixture'}],failure:null,nextAction:'next',cost:999,session:null});
const output=(provider:'codex'|'claude'|'opencode',result:Handoff)=>{
  if(provider==='codex')return [{type:'item.completed',item:{type:'agent_message',text:JSON.stringify(result)}},{type:'turn.completed',usage:{input_tokens:5}}].map(JSON.stringify as any).join('\n');
  if(provider==='claude')return JSON.stringify({type:'result',structured_output:result,total_cost_usd:.01,is_error:false});
  return [{type:'text',part:{messageID:'m',text:JSON.stringify(result)}},{type:'step_finish',part:{reason:'stop',cost:0}}].map(JSON.stringify as any).join('\n');
};
test('all provider handoffs enforce assignment and use actual telemetry, not model cost',t=>{
  const {add,claim}=fixture(t);add();const task=claim();
  for(const provider of ['codex','claude','opencode'] as const) {
    assert.equal(collectHandoff(provider,task,output(provider,h(task))).cost,provider==='codex'?null:provider==='claude'?.01:0);
    assert.throws(()=>collectHandoff(provider,task,output(provider,{...h(task),lease:'old'})),/mismatch/);
  }
});
test('tool-only OpenCode output and malformed or failed completion cannot pass',t=>{
  const {add,claim}=fixture(t);add();const task=claim();
  assert.throws(()=>collectHandoff('opencode',task,output('opencode',h(task)).replace('"stop"','"tool-calls"')),/succeed/);
  assert.throws(()=>collectHandoff('claude',task,output('claude',h(task)).replace('"is_error":false','"is_error":true')),/succeed/);
  assert.throws(()=>collectHandoff('codex',task,'not JSON'));
  assert.equal(parseEvents('opencode','{"type":"step_finish","part":{"reason":"stop"}}').cost,null);
  assert.equal(parseEvents('opencode','{"type":"step_finish","part":{"reason":"tool-calls"}}\n{"type":"step_finish","part":{"reason":"stop","cost":0}}').cost,null);
});
test('OpenCode preceding commentary does not corrupt final message handoff',t=>{
  const {add,claim}=fixture(t);add();const task=claim();
  const text=JSON.stringify({type:'text',part:{messageID:'old',text:'Inspecting file.'}})+'\n'+output('opencode',h(task));
  assert.equal(collectHandoff('opencode',task,text).taskId,task.id);
});
test('real worker classifies authentication, timeout, cleanup and protocol failures',async t=>{
  const {root,store,add,claim}=fixture(t);add('a','p','claude');const task=claim();
  const base:ManagedResult={token:'x',pid:0,exitCode:0,reason:'exit',allExited:true,remaining:0,stdout:'',stderr:'',directory:root};
  for(const [category,change] of Object.entries({auth:{stdout:'authentication_failed'},timeout:{reason:'timeout'},cleanup:{allExited:false},protocol:{stdout:'{}'},process:{reason:'output_limit'}})) {
    const execute=agentExecutor({store,controlRoot:root,workspaces:{p:root},build:()=>({command:'fixture',args:[],env:{},stdin:'',supported:true}),execute:async()=>({...base,...change})});
    await assert.rejects(execute(task,new AbortController().signal),e=>e instanceof AgentExecutionError&&e.category===category);
  }
});
test('setting provider opt-in alone never turns default mock into a real pass',async t=>{
  const {store,add}=fixture(t);add('a','p','opencode');await new Controller(store,undefined,1,{isolatedProviders:['opencode']}).run();assert.equal(store.task('a').state,'waiting_human');
});
test('two projects run in parallel, slots respected, contexts isolated, human wait local',async t=>{
  const {root,store,add}=fixture(t);mkdirSync(join(root,'q'));store.project('q',join(root,'q'),1,10);
  writeFileSync(join(root,'p.md'),'CONTEXT_P');writeFileSync(join(root,'q.md'),'CONTEXT_Q');
  add('p1');add('p2');add('q1','q');add('q2','q');
  const active=new Set<string>(),order:string[]=[];let peak=0;const human=mockExecutor({human:true}),normal=mockExecutor();
  await new Controller(store,async(task,signal)=>{
    assert(!active.has(task.project));active.add(task.project);peak=Math.max(peak,active.size);order.push(task.id);
    assert(task.prompt.includes(task.project==='p'?'CONTEXT_P':'CONTEXT_Q'));assert(!task.prompt.includes(task.project==='p'?'CONTEXT_Q':'CONTEXT_P'));
    await delay(15);const result=await(task.id==='q1'?human:normal)(task,signal);active.delete(task.project);return result;
  },2,{contextRoot:root,contextItems:[{scope:'project',project:'p',path:'p.md'},{scope:'project',project:'q',path:'q.md'}]}).run();
  assert.equal(peak,2);assert.equal(order[0],'q1');assert.equal(store.task('q1').state,'waiting_human');assert.equal(store.task('p2').state,'done');assert.equal(store.task('q2').state,'done');
});
test('old controller heartbeat cannot extend a replacement worker lease',async t=>{
  const {store,add}=fixture(t);add();let replacementExpiry=0;
  await new Controller(store,async(task)=>{
    replacementExpiry=Date.now()+60_000;store.db.prepare('UPDATE tasks SET lease=?,expires=? WHERE id=?').run('replacement',replacementExpiry,task.id);
    await delay(1100);assert.equal(store.task(task.id).expires,replacementExpiry);return h(task);
  }).run();
  assert.equal(store.task('a').lease,'replacement');assert.equal(store.task('a').state,'running');
});
test('actual Git clean reviewed worktree returns its slot and keeps branch commit',t=>{
  const {root,store,add,claim}=fixture(t),repo=join(root,'repo'),worktree=join(root,'worktree');mkdirSync(repo);
  const git=(...args:string[])=>execFileSync('git',args,{cwd:repo,encoding:'utf8',windowsHide:true,stdio:['ignore','pipe','pipe']}).trim();
  git('init');git('config','user.name','UAH Fixture');git('config','user.email','fixture@example.invalid');writeFileSync(join(repo,'source'),'fixture');git('add','source');git('commit','-m','fixture');
  const commit=git('rev-parse','HEAD');git('commit','--allow-empty','-m','integrated');git('update-ref','refs/remotes/origin/main',git('rev-parse','HEAD'));git('symbolic-ref','refs/remotes/origin/HEAD','refs/remotes/origin/main'); // local synthetic integration ref; no remote push
  git('worktree','add','-b','owned-test',worktree,commit);add();const task=claim();
  const resource={id:'owned-worktree',task:task.id,lease:task.lease!,kind:'worktree' as const,path:worktree,identity:commit,status:'owned'};store.own(resource);store.result({...h(task),cost:0});
  assert.throws(()=>store.finishCleanup(task.id),/remain/);assert.equal(cleanupWorktree(store,resource,repo,true,'refs/remotes/origin/main'),'released');assert(!existsSync(worktree));assert.equal(git('rev-parse','owned-test'),commit);
  store.finishCleanup(task.id);assert.equal(store.task(task.id).state,'ready');assert.equal(claim().role,'builder');
});

const policy={write:true,testRepositories:['test/harness'],testProjects:['PVT_test']};
const issue:Operation={kind:'issue',repo:'test/harness',title:'테스트',body:'목적',taskKey:'task-a'};
const card:Operation={kind:'card',repo:'test/harness',project:'PVT_test',content:'I_a',field:'F_status',option:'O_done'};
test('logical issue and PR identities prevent new-key duplicate creation',t=>{
  const {store}=fixture(t);const box=new GitHubOutbox(store,policy,{find:async()=>false,apply:async()=>{}});
  assert.equal(box.enqueue('key1',issue),'key1');assert.equal(box.enqueue('key2',issue),'key1');
  assert.throws(()=>box.enqueue('key3',{...issue,title:'changed'}),/logical creation/);
  const pr:Operation={kind:'pr',repo:'test/harness',head:'fix',base:'main',issue:1,title:'수정',body:'검증'};
  assert.equal(box.enqueue('pr1',pr),'pr1');assert.equal(box.enqueue('pr2',pr),'pr1');assert.equal(store.db.prepare('SELECT count(*) n FROM outbox').get()!.n,2);
  assert.equal(creationIdentity(issue),creationIdentity({...issue,repo:'TEST/HARNESS'}));
});
test('card lost response with no remote effect retries and repairs state',async t=>{
  const {store}=fixture(t);let calls=0,remote='';
  const transport:Transport={find:async()=>remote==='O_done',apply:async()=>{calls++;if(calls===1)throw Error('offline');remote='O_done';}};
  const box=new GitHubOutbox(store,policy,transport);box.enqueue('card',card);await box.flush();await box.flush();assert.equal(remote,'O_done');assert.equal(calls,2);
  remote='O_wrong';await box.flush();assert.equal(remote,'O_done');
});
test('uncertain Issue creation never blindly retries without remote proof',async t=>{
  const {store}=fixture(t);let writes=0;const box=new GitHubOutbox(store,policy,{find:async()=>false,apply:async()=>{writes++;throw Error('lost response');}});
  box.enqueue('issue',issue);await box.flush();await box.flush();assert.equal(writes,1);assert.equal(store.db.prepare('SELECT state FROM outbox').get()!.state,'uncertain');
});
test('late error cannot resurrect superseded card state',async t=>{
  const {store}=fixture(t);let box:GitHubOutbox;
  box=new GitHubOutbox(store,policy,{find:async()=>false,apply:async()=>{box.enqueue('new',{...card,option:'O_new'});throw Error('late error');}});
  box.enqueue('old',card);await box.flush();assert.equal(store.db.prepare("SELECT state FROM outbox WHERE id='old'").get()!.state,'superseded');
});
test('sync lease stolen during network read prevents stale writer mutation',async t=>{
  const {store}=fixture(t);let writes=0;
  const box=new GitHubOutbox(store,policy,{find:async()=>{store.db.prepare("UPDATE sync_lock SET owner='replacement'").run();return false;},apply:async()=>{writes++;}});
  box.enqueue('issue',issue);await box.flush();assert.equal(writes,0);assert.equal(store.db.prepare('SELECT state FROM outbox').get()!.state,'pending');assert.equal(store.db.prepare('SELECT owner FROM sync_lock').get()!.owner,'replacement');
});
