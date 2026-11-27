import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { runManaged, reconcileJobs } from '../runtime/managed-process.js';
import { Store } from '../runtime/store.js';
import { Controller } from '../runtime/controller.js';
import { agentExecutor } from '../runtime/agent-executor.js';
import { isolatedEnv } from '../runtime/process.js';
const windows=process.platform==='win32';
function fixture(t:test.TestContext){const root=mkdtempSync(join(tmpdir(),'uah-managed-'));t.after(()=>{if(!existsSync(join(root,'.diagnostic-preserve')))rmSync(root,{recursive:true});});return root;}
async function until(check:()=>boolean,ms=20_000){const end=Date.now()+ms;while(!check()){assert(Date.now()<end,'bounded condition timeout');await delay(50);}}
function absent(pid:number){try{process.kill(pid,0);return false;}catch{return true;}}
test('Windows suspended launch, literal argv, normal exit and descendants reclaimed',{skip:!windows},async t=>{
  const root=fixture(t);
  const script=`const {spawn}=require('child_process');const fs=require('fs');const child=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore'});fs.writeFileSync('descendant.pid',String(child.pid));child.unref();console.log(process.argv[1]);`;
  const r=await runManaged(process.execPath,['-e',script,'quote " & ; literal'],{cwd:root,controlRoot:root,timeoutMs:5000});
  assert.equal(r.reason,'exit',r.error);assert.equal(r.exitCode,0);assert.equal(r.stdout.trim(),'quote " & ; literal');assert(r.allExited);assert.equal(r.remaining,0);assert(absent(Number(readFileSync(join(root,'descendant.pid'),'utf8'))));
});
test('Windows timeout and cancellation terminate entire owned job',{skip:!windows},async t=>{
  const root=fixture(t);const script=`const {spawn}=require('child_process');require('fs').writeFileSync('child.pid',String(spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore'}).pid));setInterval(()=>{},1000);`;
  const r=await runManaged(process.execPath,['-e',script],{cwd:root,controlRoot:root,timeoutMs:300});assert.equal(r.reason,'timeout');assert(r.allExited);assert(absent(Number(readFileSync(join(root,'child.pid'),'utf8'))));
  const abort=new AbortController();abort.abort();const cancelled=await runManaged(process.execPath,['-e','setInterval(()=>{},1000)'],{cwd:root,controlRoot:root,signal:abort.signal});assert.equal(cancelled.reason,'cancelled');assert(cancelled.allExited);
});
test('Windows owner crash reclaims orphan job; restart reconciles lease; late result fenced',{skip:!windows},async t=>{
  const root=fixture(t),db=join(root,'state.db');writeFileSync(join(root,'.diagnostic-preserve'),'owned crash-test diagnostics');const store=new Store(db);store.project('p',root);store.add({id:'a',project:'p',issue:'mock:crash',prompt:'crash fixture'});store.close();
  const modulePath=new URL('../runtime/managed-process.js',import.meta.url).href;const storePath=new URL('../runtime/store.js',import.meta.url).href;
  const script=join(root,'owner.mjs');writeFileSync(script,`import {Store} from ${JSON.stringify(storePath)};import {runManaged} from ${JSON.stringify(modulePath)};const s=new Store(${JSON.stringify(db)});s.acquireController('crashing-owner');const task=s.claim('crashing-owner');await runManaged(process.execPath,['-e','setInterval(()=>{},1000)'],{cwd:${JSON.stringify(root)},controlRoot:${JSON.stringify(root)},store:s,taskId:task.id,timeoutMs:15000});s.close();`);
  const owner=spawn(process.execPath,[script],{cwd:root,windowsHide:true,stdio:'ignore'});const closed=new Promise<void>(r=>owner.once('close',()=>r()));
  let directory='';await until(()=>{directory=readdirSync(root).filter(x=>x.startsWith('job-')).map(x=>join(root,x))[0]??'';return !!directory&&existsSync(join(directory,'started.txt'));});
  const current=new Store(db);try{const old=current.task('a');owner.kill();await closed;
  await until(()=>existsSync(join(directory,'result.json')));
  const result=JSON.parse(readFileSync(join(directory,'result.json'),'utf8').replace(/^\uFEFF/,''));assert.equal(result.reason,'owner_exit');assert(result.allExited);assert(absent(result.pid));
  current.recover(Date.now()+60_000);assert.equal(current.task('a').state,'recovering');assert.throws(()=>current.finishCleanup('a'),/remain/);assert.equal(reconcileJobs(current,root),1);current.finishCleanup('a');current.releaseController('crashing-owner');assert(current.acquireController('restarted'));const next=current.claim('restarted')!;assert.notEqual(next.lease,old.lease);
  assert.throws(()=>current.result({taskId:'a',lease:old.lease!,role:old.role,outcome:'pass',changedFiles:[],commits:[],checks:[],failure:null,nextAction:'late',cost:0,session:null}),/stale/);rmSync(join(root,'.diagnostic-preserve'));}finally{current.close();}
});
test('Windows job output limit is enforced',{skip:!windows},async t=>{const root=fixture(t);const r=await runManaged(process.execPath,['-e','setInterval(()=>console.log("x".repeat(1000)),2)'],{cwd:root,controlRoot:root,maxBytes:1000,timeoutMs:5000});assert.equal(r.reason,'output_limit');assert(r.allExited);assert(r.stdout.length<=1000);});

test('Windows already cancelled job never starts target; fast exit still enforces output cap',{skip:!windows},async t=>{
  const root=fixture(t),abort=new AbortController();abort.abort();
  const cancelled=await runManaged(process.execPath,['-e','require("fs").writeFileSync("should-not-exist","x")'],{cwd:root,controlRoot:root,signal:abort.signal});
  assert.equal(cancelled.reason,'cancelled');assert(!existsSync(join(root,'should-not-exist')));assert(cancelled.allExited);
  const burst=await runManaged(process.execPath,['-e','console.log("x".repeat(10000))'],{cwd:root,controlRoot:root,maxBytes:100});assert.equal(burst.reason,'output_limit');assert(burst.allExited);
});

test('actual parallel processes with MOCK provider streams: QA repair relay, other project waiting, cleanup',{skip:!windows},async t=>{
  const root=fixture(t),store=new Store(join(root,'state.db')),p=join(root,'p'),q=join(root,'q');mkdirSync(p);mkdirSync(q);
  try {
    store.project('p',p,1);store.project('q',q,1);for(const project of ['p','q'])store.add({id:project,project,provider:'opencode',issue:'mock:process-'+project,prompt:'synthetic stream, not real AI'});
    store.db.prepare("UPDATE tasks SET role='evaluator' WHERE id='p'").run();
    const script=`const fs=require('fs'),t=JSON.parse(process.argv[1]);if(t.role==='builder')fs.writeFileSync('fixed','yes');const failed=t.role==='evaluator'&&!fs.existsSync('fixed'),human=t.project==='q';const h={taskId:t.id,lease:t.lease,role:t.role,outcome:human?'human':failed?'fail':'pass',changedFiles:[],commits:[],checks:[{command:'synthetic check',result:failed?'FAIL':'PASS',artifact:'mock://process-check'}],failure:failed?{code:'FIXTURE_QA',reason:'fixture needs fix',route:'builder'}:null,nextAction:'next',cost:null,session:null,...(human?{decision:{problem:'선택 필요',impact:'이 작업만 대기',options:['진행','취소'],recommendation:'진행',reason:'독립 작업 계속'}}:{})};setTimeout(()=>{console.log(JSON.stringify({type:'text',part:{messageID:'fixture',text:JSON.stringify(h)}}));console.log(JSON.stringify({type:'step_finish',part:{reason:'stop',cost:0}}));},150);`;
    let active=0,peak=0;
    const execute=agentExecutor({store,controlRoot:join(root,'control'),workspaces:{p,q},build:task=>({command:process.execPath,args:['-e',script,JSON.stringify(task)],env:{},stdin:'',supported:true}),execute:async(call,task,workspace,home,signal)=>{
      active++;peak=Math.max(peak,active);try{return await runManaged(call.command,call.args,{cwd:workspace,controlRoot:join(root,'jobs'),env:isolatedEnv(home),signal,store,taskId:task.id});}finally{active--;}
    }});
    await new Controller(store,execute,2,{isolatedProviders:['opencode']}).run();
    assert.equal(peak,2);assert.equal(store.task('p').state,'done');assert.equal(store.task('q').state,'waiting_human');assert(store.resources().every(x=>x.status===(x.kind==='process'?'released':'preserved')));
    const results=store.db.prepare("SELECT payload FROM results WHERE task='p' ORDER BY rowid").all().map(x=>JSON.parse(String(x.payload)));
    assert.deepEqual(results.map(x=>[x.role,x.outcome]),[['evaluator','fail'],['builder','pass'],['evaluator','pass'],['finish','pass']]);
  } finally {store.close();}
});
