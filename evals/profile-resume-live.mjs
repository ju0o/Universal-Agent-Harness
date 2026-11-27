// Actual native session continuation. Reads only this task's synthetic relay DB.
import {readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {Store} from '../dist/runtime/store.js';
import {executeProfileTask} from '../dist/runtime/profile-executor.js';
const [provider,fixture,evidencePath]=process.argv.slice(2);
if(!['codex','claude','opencode'].includes(provider)||!fixture||!evidencePath)throw Error('PROVIDER owned-relay-fixture evidence-path required');
const workspace=join(resolve(fixture),'workspace'),controlRoot=join(resolve(fixture),'control'),store=new Store(join(controlRoot,'state.db'));
try{
 const previous=JSON.parse(store.db.prepare('SELECT payload FROM results ORDER BY rowid DESC LIMIT 1').get().payload);
 if(!previous.session||!store.tasks().every(t=>t.state==='done'))throw Error('completed owned relay/session required');
 const id='resume-'+randomUUID(),lease=randomUUID(),verifier=join(controlRoot,'verifier.cjs');
 const task={id,project:'profile-fixture',issue:'mock:resume/'+id,prompt:'Continue this exact native model session. Do not use tools. Set nextAction to RESUMED: followed by the lease string from your immediately previous handoff BEFORE this prompt. Use the new contract below for all other fields.',role:'planner',state:'running',provider,attempt:1,max_attempts:1,failures:0,last_failure:null,budget:0.1,spent:0,reserve:0.05,lease,owner:'resume-test',expires:Date.now()+150000,control:'run',session:previous.session};
 const config={mode:'new-cli-test',workspaces:{'profile-fixture':workspace},accounts:{'profile-fixture':provider+'-personal'},verifiers:{'profile-fixture':{path:verifier,sha256:createHash('sha256').update(readFileSync(verifier)).digest('hex')}},controlRoot,resumeSessions:{[id]:previous.session}};
 const started=Date.now();let evidence;
 try{
  const result=await executeProfileTask(task,config,new AbortController().signal);
  const sameNativeSession=result.session===previous.session,recalledPreviousLease=result.nextAction==='RESUMED:'+previous.lease;
  evidence={kind:'ACTUAL_NATIVE_SESSION_RESUME',provider,status:sameNativeSession&&recalledPreviousLease?'PASS':'FAIL',sameNativeSession,recalledPreviousLease,wallMs:Date.now()-started,modelCalls:1,sessionIdsExcluded:true};
 }catch(e){evidence={kind:'ACTUAL_NATIVE_SESSION_RESUME',provider,status:'FAIL',reason:String(e),modelCalls:1,wallMs:Date.now()-started};}
 writeFileSync(resolve(evidencePath),JSON.stringify(evidence,null,2));console.log(JSON.stringify(evidence));if(evidence.status!=='PASS')process.exitCode=1;
}finally{store.close();}
