// Actual Claude decision + actual user answer; parallel companion is explicitly Mock.
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {environmentRoot} from '../dist/runtime/environment-cli.js';
import {Store} from '../dist/runtime/store.js';
import {Controller,mockExecutor} from '../dist/runtime/controller.js';
import {executeProfileTask} from '../dist/runtime/profile-executor.js';
const [evidencePath,requestPath]=process.argv.slice(2);if(!evidencePath||!requestPath)throw Error('evidence path and request file required');
const root=mkdtempSync(join(environmentRoot(),'tests/human-')),workspace=join(root,'workspace'),control=join(root,'control');mkdirSync(workspace);mkdirSync(control);
writeFileSync(join(workspace,'.uah-test-workspace.json'),JSON.stringify({owner:'UAH-CLI-ENV-20261127',purpose:'synthetic-test'}));
writeFileSync(join(workspace,'app.cjs'),"exports.color='unset';\n");execFileSync('git',['init','--quiet',workspace]);
const verifier=join(control,'verifier.cjs');writeFileSync(verifier,"const a=require('node:assert/strict'),p=require('node:path');a(['blue','green'].includes(require(p.join(process.argv[2],'app.cjs')).color));console.log('COLOR_PASS');");
const config={mode:'new-cli-test',workspaces:{human:workspace},accounts:{human:'claude-personal'},verifiers:{human:{path:verifier,sha256:createHash('sha256').update(readFileSync(verifier)).digest('hex')}},controlRoot:control};
const db=join(control,'state.db'),store=new Store(db);store.project('human',workspace,1);store.project('independent',control,1);
store.add({id:'human-color',project:'human',issue:'mock:actual-human-color',provider:'claude',maxAttempts:5,budget:1,prompt:'Only edit app.cjs to export color selected by the user. No tools during Planner. Before a Recorded user decisions answer exists, Planner MUST return outcome human with decision problem "격리 테스트의 강조색을 선택해 주세요.", impact "이 테스트 작업만 대기하며 다른 작업은 계속합니다.", options ["파랑","초록"], recommendation "파랑", reason "동작 확인을 위한 합성 선택입니다.". Once the recorded answer exists, Planner passes without asking again. Builder maps 파랑 to blue and 초록 to green. Evaluator and Finish follow the pinned verifier. No network/install/other files.'});
store.add({id:'independent',project:'independent',issue:'mock:human-independent',provider:'mock',maxAttempts:4,prompt:'Explicit Mock companion; prove scheduling while real user decision waits.'});
const companion=mockExecutor({delayMs:300}),trace=[];let requestedAt=null;
const controller=new Controller(store,async(t,signal)=>{const began=Date.now();const h=t.provider==='mock'?await companion(t,signal):await executeProfileTask(t,config,signal,store);trace.push({task:t.id,role:t.role,outcome:h.outcome,provider:t.provider,wallMs:Date.now()-began});return h;},2,{isolatedProviders:['claude'],waitForDecisionsMs:300000,onState:t=>{
 if(t.state==='waiting_human'&&requestedAt===null){requestedAt=Date.now();const d=store.decisions().find(d=>d.task==='human-color');if(d)writeFileSync(resolve(requestPath),JSON.stringify({db,id:d.id,decision:JSON.parse(d.payload)},null,2),{mode:0o600});}
}});
try{
 await controller.run();const rows=store.db.prepare('SELECT answer,actor,at FROM decisions WHERE task=? AND answer IS NOT NULL').all('human-color');
 const tasks=store.tasks().map(({id,state})=>({id,state})),answer=rows[0]?.answer??null,expected=answer==='파랑'?'blue':answer==='초록'?'green':null;
 const source=readFileSync(join(workspace,'app.cjs'),'utf8'),selectedCode=expected?source.includes(expected):false;
 const owned=store.resources().filter(r=>r.status==='owned').length;
 const evidence={kind:'ACTUAL_CLAUDE_AND_USER_DECISION_WITH_MOCK_COMPANION',status:answer&&selectedCode&&tasks.every(t=>t.state==='done')&&owned===0?'PASS':answer?'FAIL':'WAITING_USER',answer,actualUserAnswer:!!answer,selectedCode,tasks,trace,ownedResources:owned,filesPreserved:true,sourceSha256:createHash('sha256').update(source).digest('hex')};
 writeFileSync(resolve(evidencePath),JSON.stringify(evidence,null,2));console.log(JSON.stringify({status:evidence.status,tasks}));
}finally{store.close();}
