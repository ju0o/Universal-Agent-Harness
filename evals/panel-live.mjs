// Bounded actual two-account Codex workload for the tmux UI; no remote writes.
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {Store} from '../dist/runtime/store.js';
import {Controller} from '../dist/runtime/controller.js';
import {accounts,environmentRoot} from '../dist/runtime/environment-cli.js';
import {executeProfileTask} from '../dist/runtime/profile-executor.js';
import {inspectDatabase,graphView} from '../dist/runtime/inspector.js';
const [action,requestPath,evidencePath]=process.argv.slice(2),hash=x=>createHash('sha256').update(x).digest('hex');
if(action==='prepare'){
 const root=mkdtempSync(join(environmentRoot(),'tests/panels-')),control=join(root,'control');mkdirSync(control);const store=new Store(join(control,'state.db'));
 const config={mode:'new-cli-test',slots:2,controlRoot:control,workspaces:{},accounts:{},verifiers:{}};
 for(const [suffix,profile,marker] of [['alpha','codex-personal','ALPHA'],['beta','codex-secondary','BETA']]){
  const id='panel-'+suffix,workspace=join(root,id);mkdirSync(workspace);
  writeFileSync(join(workspace,'.uah-test-workspace.json'),JSON.stringify({owner:'UAH-CLI-ENV-20261127',purpose:'synthetic-test',taskOwner:'UAH-TMUX-INSPECTORS-20261127'}));
  writeFileSync(join(workspace,'app.cjs'),`exports.sum=(a,b)=>a-b;exports.context='${marker}';\n`);
  writeFileSync(join(workspace,'AGENTS.md'),'Synthetic UI test only. Builder edits app.cjs only. No network/install/credential/other-directory access. Other roles never edit. Follow the exact handoff contract.');
  execFileSync('git',['init','--quiet',workspace]);const verifier=join(control,suffix+'-verifier.cjs');writeFileSync(verifier,`const a=require('assert/strict'),m=require(require('path').join(process.argv[2],'app.cjs'));a.equal(m.sum(2,3),5);a.equal(m.sum(-1,1),0);a.equal(m.context,'${marker}');console.log('${marker}_PASS');`);
  store.project(id,workspace,1);store.add({id:suffix,project:id,issue:'mock:panels/'+suffix,provider:'codex',prompt:`Project ${marker}. Fix app.cjs sum(a,b) as addition, preserve context '${marker}'. Only Builder edits app.cjs. No network/install/other files. Planner plans; Evaluator/Finish follow the supplied Controller verifier; return exact JSON handoff.`,maxAttempts:suffix==='alpha'?6:4,budget:1});
  config.workspaces[id]=workspace;config.accounts[id]=profile;config.verifiers[id]={path:verifier,sha256:hash(readFileSync(verifier))};
 }
 store.close();writeFileSync(resolve(requestPath),JSON.stringify({root,db:join(control,'state.db'),config}),{mode:0o600});console.log(JSON.stringify({prepared:true,db:join(control,'state.db')}));
}else if(action==='run'){
 const request=JSON.parse(readFileSync(requestPath)),manager=await accounts(),profiles=await manager.list();
 for(const id of ['codex-personal','codex-secondary'])if(profiles.find(p=>p.id===id)?.status.authentication!=='authenticated')throw Error('both profiles must authenticate');
 const subjects=['codex-personal','codex-secondary'].map(id=>{const p=profiles.find(p=>p.id===id),a=JSON.parse(readFileSync(join(p.home,'codex/auth.json')));return JSON.parse(Buffer.from(a.tokens.id_token.split('.')[1],'base64url')).sub;});
 if(!subjects.every(x=>typeof x==='string')||subjects[0]===subjects[1])throw Error('two distinct stored login subjects required; values withheld');
 const old=(await manager.selections()).find(s=>s.provider==='codex'&&s.project===null&&s.role===null),store=new Store(request.db);let injected=false,switched=false,switchProof=null;const trace=[],began=Date.now(),before=process.memoryUsage();
 const controller=new Controller(store,async(t,signal)=>{
  const started=Date.now(),executing=executeProfileTask(t,request.config,signal,store,manager).then(value=>({value}),error=>({error}));
  if(t.id==='alpha'&&t.attempt===1){
   const deadline=Date.now()+20000;while(!store.logs(t.id).some(e=>e.type==='profile_bound')&&Date.now()<deadline)await delay(50);
   const envBefore=await manager.executionEnvironment('run-'+t.lease);const active=store.resources().filter(r=>r.status==='owned').length;
   await manager.select('codex-secondary');switched=true;
   const envAfter=await manager.executionEnvironment('run-'+t.lease);
   switchProof={whileOwnedProcesses:active,originalHomeUnchanged:envBefore.CODEX_HOME===envAfter.CODEX_HOME,selected:'codex-secondary',original:'codex-personal',distinctStoredSubjects:true,credentialsCopied:false};
  }
  const settled=await executing;if(settled.error)throw settled.error;const result=settled.value;
  trace.push({task:t.id,role:t.role,account:request.config.accounts[t.project],started,ended:Date.now(),outcome:result.outcome});
  if(t.id==='alpha'&&t.role==='builder'&&!injected){writeFileSync(join(request.config.workspaces[t.project],'app.cjs'),"exports.sum=(a,b)=>a-b;exports.context='ALPHA';\n");injected=true;}
  return result;
 },2,{isolatedProviders:['codex'],contextRoot:fileURLToPath(new URL('../',import.meta.url)),contextItems:[{scope:'global',path:'rules/common.md'},...['planner','builder','evaluator','finish','pm'].map(role=>({scope:'role',role,path:`agents/${role}.md`}))]});
 try{await controller.run();const snapshot=inspectDatabase(request.db),fail=snapshot.relays.some(r=>r.task==='alpha'&&r.from==='evaluator'&&r.outcome==='fail'&&r.toRole==='builder'),overlap=trace.some(a=>trace.some(b=>a.task!==b.task&&Math.max(a.started,b.started)<Math.min(a.ended,b.ended)));
 const result={kind:'ACTUAL_TWO_CODEX_ACCOUNTS_TWO_PROJECTS',status:snapshot.tasks.every(t=>t.state==='done')&&fail&&overlap&&switchProof?.originalHomeUnchanged&&switchProof.whileOwnedProcesses>0?'PASS':'FAIL',source:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),wallMs:Date.now()-began,beforeMemory:before,afterMemory:process.memoryUsage(),switchProof,parallelOverlap:overlap,qaLoopObserved:fail,trace,tasks:snapshot.tasks.map(t=>({id:t.id,state:t.state,attempt:t.attempt})),ownedResources:snapshot.resources.filter(r=>r.status==='owned').length,liveGraph:graphView(snapshot,'workflow','history'),additionalUserInstructionsAfterLogin:0};writeFileSync(resolve(evidencePath),JSON.stringify(result,null,2));console.log(JSON.stringify({status:result.status,modelCalls:trace.length,wallMs:result.wallMs}));if(result.status!=='PASS')process.exitCode=1;
 }finally{if(switched){if(old)await manager.select(old.profileId);else await manager.clearSelection('codex');}store.close();}
}else throw Error('prepare|run requestPath [evidencePath]');
