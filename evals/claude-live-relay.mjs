import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {Store} from '../dist/runtime/store.js';
import {Controller} from '../dist/runtime/controller.js';
import {agentExecutor} from '../dist/runtime/agent-executor.js';
import {isolatedClaude} from '../dist/runtime/claude-isolated.js';
import {runManaged} from '../dist/runtime/managed-process.js';
import {isolatedEnv} from '../dist/runtime/process.js';
import {GitHubOutbox,GhTransport,statusSync} from '../dist/runtime/github.js';
const fixture=JSON.parse(readFileSync('.qa/integration-live.json','utf8')),github=JSON.parse(readFileSync('.qa/github-live/config.json','utf8'));
const originalCredentials=readFileSync('C:/Users/user/.claude/.credentials.json'),credentials=JSON.parse(originalCredentials.toString()).claudeAiOauth;
if(credentials.expiresAt<Date.now()+900000)throw Error('Existing token not sufficiently valid; no refresh attempted');
const resume=process.argv.includes('--resume-after-contract-fix');
const store=new Store('.qa/github-live/state.db');if(store.tasks().length&&!resume){store.close();throw Error('Live tasks already exist; inspect instead of repeating');}
const control=join(fixture.root,'control');mkdirSync(control,{recursive:true});
const hash=x=>createHash('sha256').update(x).digest('hex');
const codeInputs=Object.fromEntries(['runtime/controller.ts','runtime/agent-executor.ts','runtime/claude-isolated.ts','runtime/github.ts','runtime/managed-process.ts','evals/claude-live-relay.mjs'].map(p=>[p,hash(readFileSync(p,'utf8').replaceAll('\r\n','\n'))]));
const verifier="const assert=require('node:assert/strict');const {sum}=require(process.argv[1]);assert.equal(sum(2,3),5);assert.equal(sum(-1,1),0);assert.equal(sum(0,0),0);console.log('SUM_TEST_PASS');";
const previous=resume?JSON.parse(readFileSync('docs/integration/evidence/live-relay-initial-failure.json','utf8')):null;
const trace=previous?.trace??[],writes=[],seenPrompts=[],active=new Set();let peak=0,injected=previous?.controlledFaultInjected??false,duplicateRejected=previous?.duplicateAssignmentRejected??false,flushPromise=null;
const actual=new GhTransport(github.policy),transport={find:(key,op)=>actual.find(key,op),apply:async(key,op)=>{await actual.apply(key,op);writes.push({at:new Date().toISOString(),kind:op.kind,content:op.content,option:op.option,value:op.value});}};
const box=new GitHubOutbox(store,github.policy,transport),sync=statusSync(box,github.bindings);
const roleField=github.fields.find(x=>x.name==='담당 역할').id;
const labels={planner:'기획',builder:'구현',evaluator:'QA',finish:'정리',pm:'판단'};
const flush=()=>{if(!flushPromise)flushPromise=box.flush().catch(e=>store.event(null,'sync_failure',{message:String(e)})).finally(()=>{flushPromise=null;});};
let timer;
try {
  if(!resume) {
  store.project('alpha',fixture.workspaces.alpha,1,10,github.projectUrl);store.project('beta',fixture.workspaces.beta,1,5,github.projectUrl);
  const prompt='Synthetic approved test. app.js must expose sum(a,b) as arithmetic addition and work in browser and Node. Only Builder may edit app.js. Never edit index.html, git/config files, or files outside this workspace. Planner plans; Builder fixes code; Evaluator follows the Controller-owned verifier; Finish summarizes cleanup handoff. No shell tools. Return the requested JSON only.';
  store.add({id:'a',project:'alpha',issue:github.issues.a.url,prompt,provider:'claude',maxAttempts:8,budget:.5});
  store.add({id:'b',project:'beta',issue:github.issues.b.url,prompt:'Synthetic human decision test. Color is unresolved: 파랑 or 초록. Return outcome=human with a Korean decision explaining only this task waits, options ["파랑","초록"], recommendation "파랑" and a reason. Do not select on behalf of the user; do not edit files.',provider:'claude',maxAttempts:2,budget:.1});
  store.add({id:'c',project:'alpha',issue:github.issues.c.url,prompt:prompt+' This is the next Issue. Existing correct source can remain unchanged; reverify it.',provider:'claude',dependencies:['a'],maxAttempts:4,budget:.3});
  try{store.add({id:'duplicate',project:'beta',issue:github.issues.a.url,prompt:'must reject'});}catch{duplicateRejected=true;}
  } else {
    writeFileSync(join(fixture.workspaces.alpha,'package.json'),JSON.stringify({private:true,type:'commonjs'}));
    for(const decision of store.decisions()) {
      const data=JSON.parse(decision.payload);
      if(data.problem!=='워커 실행이 중단되었습니다.')continue;
      store.decide(decision.id,'원인 확인 후 재시도','Codex test coordinator: structured-output and fixture module fixes; not a user choice');
    }
  }
  writeFileSync(join(control,'alpha.md'),'ALPHA_ONLY_CONTEXT: integer addition fixture');writeFileSync(join(control,'beta.md'),'BETA_ONLY_CONTEXT: pending color choice');
  const execute=agentExecutor({store,controlRoot:control,workspaces:fixture.workspaces,build:(task,_root,home,text)=>isolatedClaude(home,text,task.role,credentials.accessToken)});
  timer=setInterval(flush,2000);
  const controller=new Controller(store,async(task,signal)=>{
    active.add(task.id);peak=Math.max(peak,active.size);const started=Date.now();
    const workspace=fixture.workspaces[task.project],html=task.project==='alpha'?readFileSync(join(workspace,'index.html')):null;
    const isolated=task.prompt.includes(task.project==='alpha'?'ALPHA_ONLY_CONTEXT':'BETA_ONLY_CONTEXT')&&!task.prompt.includes(task.project==='alpha'?'BETA_ONLY_CONTEXT':'ALPHA_ONLY_CONTEXT');
    seenPrompts.push({task:task.id,role:task.role,isolated});if(!isolated)throw Error('Context mixed');
    let verification;
    try {
      if(task.role==='evaluator'||task.role==='finish') {
        verification=await runManaged(process.execPath,['-e',verifier,join(workspace,'app.js')],{cwd:workspace,controlRoot:join(control,'jobs'),env:isolatedEnv(workspace),signal,store,taskId:task.id});
        task={...task,prompt:task.prompt+`\nActual immutable verifier: exit=${verification.exitCode}; stdout=${verification.stdout}; stderr=${verification.stderr.slice(0,500)}. Evidence command='node immutable-sum-verifier', artifact='fixture://sum-${task.id}', result='${verification.exitCode===0?'PASS':'FAIL'}'. Return outcome=${verification.exitCode===0?'pass':'fail'}. On fail, failure={code:'SUM_ASSERTION',reason:'addition assertion failed',route:'builder'}.`};
      }
      const handoff=await execute(task,signal);
      if(html&&hash(html)!==hash(readFileSync(join(workspace,'index.html'))))throw Error('Protected fixture HTML changed');
      if(verification){if(!verification.allExited||handoff.outcome!==(verification.exitCode===0?'pass':'fail'))throw Error('Verdict not supported by verifier');handoff.checks=[{command:'node immutable-sum-verifier',result:verification.exitCode===0?'PASS':'FAIL',artifact:`fixture://sum-${task.id}`}];}
      trace.push({task:task.id,role:task.role,outcome:handoff.outcome,cost:handoff.cost,checks:handoff.checks,failure:handoff.failure,durationMs:Date.now()-started,verifierExit:verification?.exitCode});
      if(task.id==='a'&&task.role==='builder'&&!injected){writeFileSync(join(workspace,'app.js'),fixture.broken);injected=true;store.event(task.id,'controlled_fault',{reason:'deliberate post-build fixture fault to test real QA repair relay'});}
      return handoff;
    } finally {active.delete(task.id);}
  },2,{isolatedProviders:['claude'],contextRoot:resolve('.'),contextItems:[{scope:'global',path:'rules/common.md'},...(['planner','builder','evaluator','finish'] ).map(role=>({scope:'role',role,path:`agents/${role}.md`})),{scope:'project',project:'alpha',path:join(control,'alpha.md')},{scope:'project',project:'beta',path:join(control,'beta.md')}],onState:task=>{
    sync(task);const binding=github.bindings[task.id],event=store.logs(task.id).at(-1).id;
    box.enqueue(`live-role-${task.id}-${event}`,{kind:'field',repo:binding.repo,project:binding.project,content:binding.content,field:roleField,value:{text:task.state==='waiting_human'?'사용자 판단 대기':labels[task.role]}});flush();
  }});
  await controller.run();clearInterval(timer);if(flushPromise)await flushPromise;await box.flush();await delay(1200);await box.flush();
  const tasks=store.tasks().map(({prompt,session,...rest})=>rest),resources=store.resources().map(({path,...rest})=>rest);
  const pass=store.task('a').state==='done'&&store.task('b').state==='waiting_human'&&store.task('c').state==='done'&&trace.some(x=>x.task==='a'&&x.role==='evaluator'&&x.outcome==='fail')&&peak===2&&duplicateRejected&&resources.every(x=>x.status!=='owned');
  const evidence={at:new Date().toISOString(),kind:'ACTUAL_CLAUDE_SUBSCRIPTION_AND_ACTUAL_GITHUB_API',codeInputs,provider:'Claude Code 2.1.331 / haiku',status:pass?'PASS':'FAIL',tasks,trace,peakConcurrent:peak,duplicateAssignmentRejected:duplicateRejected,contextChecks:seenPrompts,controlledFaultInjected:injected,resources,writes,events:store.logs().filter(x=>!['context_loaded','created'].includes(x.type)),outbox:store.db.prepare("SELECT id,state,error FROM outbox WHERE state!='superseded'").all(),globalCredentialUnchanged:hash(originalCredentials)===hash(readFileSync('C:/Users/user/.claude/.credentials.json'))};
  writeFileSync('docs/integration/evidence/live-relay.json',JSON.stringify(evidence,null,2));console.log(JSON.stringify({status:evidence.status,states:tasks.map(x=>({id:x.id,state:x.state})),trace,peakConcurrent:peak,resources:resources.length}));if(!pass)process.exitCode=1;
} finally {if(timer)clearInterval(timer);if(flushPromise)await flushPromise;store.close();}
