import {mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {freemem,totalmem,cpus} from 'node:os';
import {Store} from '../dist/runtime/store.js';
import {Controller} from '../dist/runtime/controller.js';
import {agentExecutor} from '../dist/runtime/agent-executor.js';
import {isolatedCodex,codexTestAuth} from '../dist/runtime/codex-isolated.js';
import {runManaged} from '../dist/runtime/managed-process.js';
import {isolatedEnv} from '../dist/runtime/process.js';
mkdirSync('.qa/stabilization/codex-relay',{recursive:true});const root=mkdtempSync(resolve('.qa/stabilization/codex-relay/run-')),workspace=join(root,'workspace'),control=join(root,'control');mkdirSync(workspace);mkdirSync(control);
execFileSync('git',['init','--quiet',workspace],{windowsHide:true});writeFileSync(join(workspace,'package.json'),' {"private":true,"type":"commonjs"}');
const broken='exports.sum=(a,b)=>a-b;\n';writeFileSync(join(workspace,'app.js'),broken);writeFileSync(join(workspace,'AGENTS.md'),'Only modify app.js in this synthetic test. Never read credentials or outside files. No network, installs, git changes, or external processes.\n');
const store=new Store(join(root,'state.db'));store.project('codex-fixture',workspace,1,1);const prompt='Test fixture: app.js must export sum(a,b) as addition. Planner plans without editing. Only Builder edits app.js. Evaluator and Finish report the actual external verifier supplied by Controller. Do not install packages or use network. Return the handoff JSON.';
store.add({id:'codex-a',project:'codex-fixture',issue:'mock:codex-relay-a',prompt,provider:'codex',maxAttempts:8,budget:1});store.add({id:'codex-next',project:'codex-fixture',issue:'mock:codex-relay-next',prompt,provider:'codex',dependencies:['codex-a'],maxAttempts:4,budget:1});
const source=join(process.env.CODEX_HOME,'auth.json'),original=readFileSync(source),authByHome=new Map(),cleanup=[],trace=[];
const execute=agentExecutor({store,controlRoot:control,workspaces:{'codex-fixture':workspace},build:(task,_root,home,text)=>{authByHome.set(home,codexTestAuth(source,home));return isolatedCodex(home,text,task.role);},execute:async(call,task,workspace,home,signal)=>{try{return await runManaged(call.command,call.args,{cwd:workspace,controlRoot:join(control,'jobs'),env:{...isolatedEnv(home),...call.env},stdin:call.stdin,signal,store,taskId:task.id,timeoutMs:180000});}finally{cleanup.push(authByHome.get(home).dispose());}}});
const snapshot=()=>({at:new Date().toISOString(),freeRamBytes:freemem(),totalRamBytes:totalmem(),controller:process.memoryUsage(),controllerCpuMicroseconds:process.cpuUsage(),systemCpu:cpus().map(x=>x.times)});const before=snapshot(),started=Date.now();let injected=false;
try {
 const c=new Controller(store,async(task,signal)=>{
  const start=Date.now();let verify;
  if(['evaluator','finish'].includes(task.role)){verify=await runManaged(process.execPath,['-e',"const assert=require('node:assert/strict');const {sum}=require(process.argv[1]);assert.equal(sum(2,3),5);assert.equal(sum(-1,1),0);console.log('SUM_PASS')",join(workspace,'app.js')],{cwd:workspace,controlRoot:join(control,'jobs'),env:isolatedEnv(control),signal,store,taskId:task.id});task={...task,prompt:task.prompt+` Actual Controller verifier exit=${verify.exitCode}. stdout=${verify.stdout}; stderr=${verify.stderr.slice(0,800)}. Return outcome=${verify.exitCode===0?'pass':'fail'}; check={command:'node immutable-sum-verifier',result:'${verify.exitCode===0?'PASS':'FAIL'}',artifact:'fixture://sum'}. On failure use failure={code:'SUM_ASSERTION',reason:'addition failed',route:'builder'}.`};}
  const handoff=await execute(task,signal);if(verify){if(!verify.allExited||handoff.outcome!==(verify.exitCode===0?'pass':'fail'))throw Error('Verifier disagreement');handoff.checks=[{command:'node immutable-sum-verifier',result:verify.exitCode===0?'PASS':'FAIL',artifact:'fixture://sum'}];}
  trace.push({task:task.id,role:task.role,outcome:handoff.outcome,durationMs:Date.now()-start,checks:handoff.checks});
  if(task.id==='codex-a'&&task.role==='builder'&&!injected){writeFileSync(join(workspace,'app.js'),broken);injected=true;store.event(task.id,'controlled_fault',{purpose:'force actual evaluator fail and builder repair'});}
  return handoff;
 },1,{isolatedProviders:['codex'],contextRoot:resolve('.'),contextItems:[{scope:'global',path:'rules/common.md'}]});
 await c.run();
 const tasks=store.tasks().map(({prompt,session,...t})=>t),resources=store.resources().map(({path,...r})=>r),after=snapshot();
 const evidence={at:new Date().toISOString(),kind:'ACTUAL_CODEX_SUBSCRIPTION_RELAY',status:tasks.every(t=>t.state==='done')&&injected&&trace.some(x=>x.role==='evaluator'&&x.outcome==='fail')&&resources.every(x=>x.status!=='owned')?'PASS':'FAIL',trace,tasks,resources,cleanup,events:store.logs().filter(x=>x.type!=='context_loaded'),measurement:{before,after,wallMs:Date.now()-started,additionalUserInstructions:0,scope:'system RAM/CPU includes unrelated activity; controller CPU/RSS only, not whole agent tree; no Orca comparison'},globalCredentialUnchanged:createHash('sha256').update(original).digest('hex')===createHash('sha256').update(readFileSync(source)).digest('hex'),source:readFileSync(join(workspace,'app.js'),'utf8'),gitStatus:execFileSync('git',['-C',workspace,'status','--porcelain'],{encoding:'utf8',windowsHide:true}),worktrees:execFileSync('git',['-C',workspace,'worktree','list','--porcelain'],{encoding:'utf8',windowsHide:true})};
 writeFileSync('docs/stabilization/evidence/codex-relay.json',JSON.stringify(evidence,null,2));writeFileSync('.qa/stabilization/codex-relay-path.json',JSON.stringify({root,workspace,control}));console.log(JSON.stringify({status:evidence.status,trace,states:tasks.map(t=>({id:t.id,state:t.state})),workerErrors:evidence.events.filter(x=>x.type==='worker_error')}));
 if(evidence.status!=='PASS')process.exitCode=1;
} finally {for(const auth of authByHome.values())auth.dispose();store.close();}
