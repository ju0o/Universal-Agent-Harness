import { mkdirSync,mkdtempSync,writeFileSync,readFileSync } from 'node:fs';
import { join,resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { Store } from '../runtime/store.js';
import { Controller } from '../runtime/controller.js';
import { agentExecutor } from '../runtime/agent-executor.js';
import { isolatedOpenCode } from '../runtime/opencode-isolated.js';
import { runManaged } from '../runtime/managed-process.js';
import { isolatedEnv } from '../runtime/process.js';
import { invariant } from '../runtime/types.js';

const base=resolve('.qa/followup-relay');mkdirSync(base,{recursive:true});
const directory=mkdtempSync(join(base,'run-')),workspace=join(directory,'workspace'),control=join(directory,'control');
mkdirSync(workspace);mkdirSync(control);
writeFileSync(join(workspace,'sum.cjs'),'exports.sum = (a, b) => a - b;\n');
const verifier="const assert=require('node:assert/strict');const {sum}=require(process.argv[1]);assert.equal(sum(2,3),5);assert.equal(sum(-1,1),0);console.log('SUM_TEST_PASS');";
const store=new Store(join(directory,'state.db'));
const trace:unknown[]=[];
try {
  store.project('synthetic',workspace,1);
  store.add({id:'relay',project:'synthetic',issue:'mock:live-relay',provider:'opencode',prompt:'Task: fix sum.cjs to perform integer addition. Only Builder may edit sum.cjs. No shell or external files. Use the provided real verification result. Do not claim tests you did not run.',maxAttempts:5});
  // Start the deliberately broken fixture at QA to exercise the failure route directly.
  store.db.prepare("UPDATE tasks SET role='evaluator' WHERE id='relay'").run();
  const execute=agentExecutor({store,controlRoot:control,workspaces:{synthetic:workspace},build:(task,root,home,prompt)=>isolatedOpenCode(root,home,prompt,task.role==='builder')});
  const controller=new Controller(store,async(task,signal)=>{
    let verification:Awaited<ReturnType<typeof runManaged>>|undefined;
    if(task.role==='evaluator'||task.role==='finish') {
      verification=await runManaged(process.execPath,['-e',verifier,join(workspace,'sum.cjs')],{cwd:workspace,controlRoot:join(control,'jobs'),env:isolatedEnv(workspace),signal,store,taskId:task.id});
      task={...task,prompt:task.prompt+`\nController-owned immutable verifier: exit=${verification.exitCode}; stdout=${verification.stdout}; stderr=${verification.stderr.slice(0,400)}. Record command='node immutable-sum-verifier', artifact='fixture://sum-verification', result='${verification.exitCode===0?'PASS':'FAIL'}'. If it failed return outcome=fail, failure={code:'SUM_ASSERTION',reason:'addition assertion failed',route:'builder'}.`};
    }
    const before=readFileSync(join(workspace,'sum.cjs'),'utf8');
    const handoff=await execute(task,signal);
    if(task.role!=='builder')invariant(readFileSync(join(workspace,'sum.cjs'),'utf8')===before,'read-only role changed source');
    if(verification) {
      invariant(verification.allExited&&verification.reason==='exit','verifier cleanup failed');
      invariant(handoff.outcome===(verification.exitCode===0?'pass':'fail'),'agent verdict disagrees with actual verifier');
      handoff.checks=[{command:'node immutable-sum-verifier',artifact:'fixture://sum-verification',result:verification.exitCode===0?'PASS':'FAIL'}];
    }
    trace.push({role:task.role,lease:task.lease,outcome:handoff.outcome,cost:handoff.cost,checks:handoff.checks,failure:handoff.failure,verification:verification?{code:verification.exitCode,allExited:verification.allExited}:null});
    return handoff;
  },1,{isolatedProviders:['opencode'],contextRoot:resolve('.'),contextItems:[{scope:'global',path:'rules/common.md'},...(['builder','evaluator','finish'] as const).map(role=>({scope:'role' as const,role,path:`agents/${role}.md`}))]});
  await controller.run();
  const task=store.task('relay');
  const outcome={at:new Date().toISOString(),kind:'ACTUAL_CLI_REMOTE_MODEL_AND_ACTUAL_LOCAL_VERIFIER',provider:'OpenCode 1.19.6',model:'opencode/big-pickle',task,trace,events:store.logs(),resources:store.resources().map(({path,...rest})=>rest),source:readFileSync(join(workspace,'sum.cjs'),'utf8'),verifierSha256:createHash('sha256').update(verifier).digest('hex'),status:task.state==='done'&&trace.length===4?'PASS':'FAIL',limitations:['Synthetic one-file task; same provider across separate evaluator/builder turns','OS Job controls lifetime only; no general security sandbox','Paid models and remote PCs remain gated']};
  mkdirSync('docs/followup/evidence',{recursive:true});writeFileSync('docs/followup/evidence/opencode-relay.json',JSON.stringify(outcome,null,2));
  console.log(JSON.stringify({directory,status:outcome.status,trace,taskState:task.state}));
  if(outcome.status!=='PASS')process.exitCode=1;
} finally {store.close();}
