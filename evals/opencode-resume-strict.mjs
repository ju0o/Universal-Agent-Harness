// One bounded retry after clarifying the exact formatting contract; original FAIL is retained.
import {readFileSync,readdirSync,statSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {Store} from '../dist/runtime/store.js';
import {executeProfileTask} from '../dist/runtime/profile-executor.js';
const [requestFile,evidenceFile]=process.argv.slice(2),{fixture}=JSON.parse(readFileSync(requestFile)),store=new Store(join(fixture,'control/state.db'));
try{
 const saved=JSON.parse(store.db.prepare('SELECT payload FROM results ORDER BY rowid DESC LIMIT 1').get().payload);let last=saved;
 const jobs=join(fixture,'control/jobs');
 for(const dir of readdirSync(jobs).sort((a,b)=>statSync(join(jobs,a)).mtimeMs-statSync(join(jobs,b)).mtimeMs))for(const line of readFileSync(join(jobs,dir,'stdout.txt'),'utf8').split('\n')){try{const e=JSON.parse(line);if(e.type!=='text')continue;const text=e.part.text,m=text.match(/^\s*```json\s*([\s\S]*?)\s*```\s*$/);const h=JSON.parse(m?m[1]:text);if(h.taskId?.startsWith('resume-')&&h.lease)last=h;}catch{}}
 const id='resume-strict-'+randomUUID(),lease=randomUUID(),workspace=join(fixture,'workspace'),controlRoot=join(fixture,'control'),verifier=join(controlRoot,'verifier.cjs');
 const t={id,project:'profile-fixture',issue:'mock:strict-resume',prompt:'Continue this same session; no tools. Set nextAction to the concatenation of the literal string "RESUMED:" and the lease from your immediately preceding handoff BEFORE this prompt. Insert ZERO whitespace between the colon and UUID. Do not use the new lease below in nextAction. All other fields follow the new contract.',role:'planner',state:'running',provider:'opencode',attempt:1,max_attempts:1,failures:0,last_failure:null,budget:.1,spent:0,reserve:.05,lease,owner:'bounded-resume-proof',expires:Date.now()+150000,control:'run',session:saved.session};
 const cfg={mode:'new-cli-test',workspaces:{'profile-fixture':workspace},accounts:{'profile-fixture':'opencode-personal'},verifiers:{'profile-fixture':{path:verifier,sha256:createHash('sha256').update(readFileSync(verifier)).digest('hex')}},controlRoot,resumeSessions:{[id]:saved.session}};
 const began=Date.now();let e;try{const h=await executeProfileTask(t,cfg,new AbortController().signal),sameNativeSession=h.session===saved.session,exactNextAction=h.nextAction==='RESUMED:'+last.lease;e={kind:'ACTUAL_OPENCODE_STRICT_RESUME',status:sameNativeSession&&exactNextAction?'PASS':'FAIL',sameNativeSession,exactNextAction,previousFailurePreserved:true,changed:'Explicit zero-whitespace instruction; same strict equality criterion',wallMs:Date.now()-began,modelCalls:1,sessionIdsExcluded:true};}catch(error){e={kind:'ACTUAL_OPENCODE_STRICT_RESUME',status:'FAIL',reason:String(error),previousFailurePreserved:true,wallMs:Date.now()-began,noAutomaticRetry:true};}writeFileSync(resolve(evidenceFile),JSON.stringify(e,null,2));console.log(JSON.stringify(e));
}finally{store.close();}
