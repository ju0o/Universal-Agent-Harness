// Explicit real model test. Authentication/quota gate runs before workspace creation/model calls.
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {freemem,totalmem} from 'node:os';
import {accounts,environmentRoot} from '../dist/runtime/environment-cli.js';
import {accountBlockReason} from '../dist/runtime/accounts.js';
import {executeProfileTask} from '../dist/runtime/profile-executor.js';
import {Store} from '../dist/runtime/store.js';
import {Controller} from '../dist/runtime/controller.js';
const [provider='codex',profile=provider+'-personal',evidencePath]=process.argv.slice(2);
if(!['codex','claude','opencode'].includes(provider)||process.platform==='win32'||!evidencePath)throw Error('Usage: node evals/profile-relay-live.mjs PROVIDER PROFILE /absolute/evidence.json (POSIX only)');
const manager=await accounts(),account=(await manager.list()).find(p=>p.id===profile&&p.provider===provider);
const block=account?accountBlockReason(account.status):'missing profile';
const evidence={kind:'ACTUAL_NATIVE_PROFILE_RELAY',provider,profile,at:new Date().toISOString(),status:'BLOCKED',modelCalls:0,reason:block,trace:[]};
const save=()=>writeFileSync(resolve(evidencePath),JSON.stringify(evidence,null,2),{mode:0o600});
if(block){save();console.log(JSON.stringify(evidence));process.exitCode=2;}else{
 const parent=join(environmentRoot(),'tests');mkdirSync(parent,{recursive:true,mode:0o700});const run=mkdtempSync(join(parent,provider+'-relay-')),workspace=join(run,'workspace'),control=join(run,'control');mkdirSync(workspace);mkdirSync(control);
 writeFileSync(join(workspace,'.uah-test-workspace.json'),JSON.stringify({owner:'UAH-CLI-ENV-20261127',purpose:'synthetic-test'}));
 writeFileSync(join(workspace,'app.cjs'),'exports.sum=(a,b)=>a-b;\n');writeFileSync(join(workspace,'AGENTS.md'),'Synthetic test only. Only edit app.cjs. Never read credentials, install packages, access external paths, or use network.\n');
 execFileSync('git',['init','--quiet',workspace]);
 const verifier=join(control,'verifier.cjs');writeFileSync(verifier,"const assert=require('node:assert/strict');const {sum}=require(require('node:path').join(process.argv[2],'app.cjs'));assert.equal(sum(2,3),5);assert.equal(sum(-1,1),0);console.log('SUM_PASS');\n");
 const store=new Store(join(control,'state.db'));store.project('profile-fixture',workspace,1,1);
 const prompt='app.cjs must export sum(a,b) as addition. Planner plans, Builder alone edits. Evaluator and Finish report the actual Controller verifier. Return the handoff JSON. No installs or network.';
 store.add({id:'profile-a',project:'profile-fixture',issue:'mock:native-profile/a',prompt,provider,maxAttempts:8,budget:1});store.add({id:'profile-next',project:'profile-fixture',issue:'mock:native-profile/next',prompt,provider,dependencies:['profile-a'],maxAttempts:4,budget:1});
 const config={mode:'new-cli-test',workspaces:{'profile-fixture':workspace},accounts:{'profile-fixture':profile},controlRoot:control,verifiers:{'profile-fixture':{path:verifier,sha256:createHash('sha256').update(readFileSync(verifier)).digest('hex')}}};
 const before={freeRam:freemem(),totalRam:totalmem(),controller:process.memoryUsage(),cpu:process.cpuUsage()},started=Date.now();let injected=false;
 try{
  const controller=new Controller(store,async(task,signal)=>{const start=Date.now();evidence.modelCalls++;const result=await executeProfileTask(task,config,signal,store,manager);evidence.trace.push({task:task.id,role:task.role,outcome:result.outcome,ms:Date.now()-start});
   if(task.id==='profile-a'&&task.role==='builder'&&!injected){writeFileSync(join(workspace,'app.cjs'),'exports.sum=(a,b)=>a-b;\n');injected=true;store.event(task.id,'controlled_fault',{purpose:'real verifier failure and subsequent model repair'});}return result;
  },1,{isolatedProviders:[provider],contextRoot:resolve('.'),contextItems:[{scope:'global',path:'rules/common.md'}]});
  await controller.run();evidence.tasks=store.tasks().map(({id,state,role,attempt})=>({id,state,role,attempt}));evidence.resources=store.resources().map(({kind,status})=>({kind,status}));
  evidence.status=evidence.tasks.every(t=>t.state==='done')&&evidence.trace.some(t=>t.outcome==='fail')&&evidence.resources.every(r=>r.status!=='owned')?'PASS':'FAIL';evidence.reason=null;
  evidence.controlledFault=injected;evidence.measurement={before,after:{freeRam:freemem(),controller:process.memoryUsage(),cpu:process.cpuUsage()},wallMs:Date.now()-started,additionalInstructions:0,orcaComparison:'NOT_MEASURED'};
  evidence.uncommittedPreserved=execFileSync('git',['-C',workspace,'status','--porcelain'],{encoding:'utf8'}).trim().length>0;
  evidence.errors=store.logs().filter(e=>e.type==='worker_error').map(e=>JSON.parse(e.data));
  save();console.log(JSON.stringify({status:evidence.status,trace:evidence.trace}));if(evidence.status!=='PASS')process.exitCode=1;
 }finally{store.close();}
}
