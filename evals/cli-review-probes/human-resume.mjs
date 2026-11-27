import {readFileSync,writeFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {createHash} from 'node:crypto';
const release=process.env.UAH_RELEASE;
const {Store}=await import(release+'/dist/runtime/store.js');
const {runProfiles}=await import(release+'/dist/runtime/profile-executor.js');
const request=JSON.parse(readFileSync('/mnt/f/Universal-Agent-Harness/.qa/cli-environment/human-choice-request.json'));
const control=dirname(request.db),workspace=join(dirname(control),'workspace'),verifier=join(control,'verifier.cjs');
const config={mode:'new-cli-test',workspaces:{human:workspace},accounts:{human:'claude-personal'},verifiers:{human:{path:verifier,sha256:createHash('sha256').update(readFileSync(verifier)).digest('hex')}},controlRoot:control,waitForDecisionsMs:180000,slots:2};
const store=new Store(request.db),start=Date.now();
if(store.task('human-color').state!=='waiting_human'||!store.decisions().some(d=>d.id===request.id))throw Error('original waiting decision changed');
const taskBefore=store.task('human-color');
const running=runProfiles(store,config);
const userRecorded=new Promise((resolve,reject)=>setTimeout(()=>{try{const writer=new Store(request.db);try{writer.decide(request.id,'파랑','user-explicit-chat-reply');}finally{writer.close();}resolve();}catch(e){reject(e);}},1000));
try{
 await userRecorded;await running;
 const task=store.task('human-color'),source=readFileSync(join(workspace,'app.cjs'),'utf8'),events=store.logs('human-color'),choice=events.find(e=>e.type==='human_decision'),resumed=events.filter(e=>e.type==='assigned'&&e.at>choice.at);
 const evidence={kind:'ACTUAL_USER_CHOICE_AND_CLAUDE_AUTOMATIC_RESUME',source:release.split('/').at(-1),status:task.state==='done'&&/blue/.test(source)&&resumed.length===4&&store.resources().every(r=>r.status!=='owned')?'PASS':'FAIL',actualAnswer:'파랑',answerSource:'explicit user chat reply',controllerWasRunningBeforeAnswer:true,controllerRestartedAfterEarlierBoundedWait:true,rolesAfterAnswer:resumed.map(e=>JSON.parse(e.data).role),selectedCodeBlue:/blue/.test(source),attemptBefore:taskBefore.attempt,attemptAfter:task.attempt,maxAttempts:task.max_attempts,budgetUnchanged:taskBefore.budget===task.budget&&taskBefore.max_attempts===task.max_attempts,ownedResources:store.resources().filter(r=>r.status==='owned').length,taskState:task.state,wallMs:Date.now()-start,companionTasks:store.tasks('independent').map(t=>({id:t.id,state:t.state,provider:t.provider})),trace:events.filter(e=>e.type==='agent_process').map(e=>{const r=JSON.parse(e.data);return {provider:r.provider,wallMs:r.wallMs,allExited:r.allExited,remaining:r.remaining,code:r.code};}),sourceSha256:createHash('sha256').update(source).digest('hex')};
 writeFileSync('/mnt/f/Universal-Agent-Harness/docs/cli-environment/evidence/human-choice-resumed.json',JSON.stringify(evidence,null,2));console.log({status:evidence.status,state:task.state,roles:resumed.length});if(evidence.status!=='PASS')process.exitCode=1;
}finally{store.close();}
