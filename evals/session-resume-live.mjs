import {mkdirSync,mkdtempSync,readFileSync,writeFileSync,readdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {isolatedEnv} from '../dist/runtime/process.js';
import {runManaged} from '../dist/runtime/managed-process.js';
import {isolatedCodex,codexTestAuth} from '../dist/runtime/codex-isolated.js';
import {isolatedClaude} from '../dist/runtime/claude-isolated.js';
import {parseEvents} from '../dist/runtime/providers.js';
mkdirSync('.qa/stabilization/sessions',{recursive:true});
const provider=process.argv[2];if(!['codex','claude'].includes(provider))throw Error('Use codex or claude; OpenCode quota must not be retried');
const root=mkdtempSync(resolve(`.qa/stabilization/sessions/${provider}-`)),home=join(root,'home'),workspace=join(root,'workspace');mkdirSync(home);mkdirSync(workspace);
const marker='UAH_SESSION_'+randomUUID().replaceAll('-','');const runs=[];let auth,credential,cleanup;
const originalPath=provider==='codex'?join(process.env.CODEX_HOME,'auth.json'):'C:/Users/user/.claude/.credentials.json';const original=readFileSync(originalPath);
if(provider==='codex')auth=codexTestAuth(originalPath,home);else {credential=JSON.parse(original).claudeAiOauth;if(credential.expiresAt<Date.now()+120000)throw Error('Expired subscription; no refresh');}
try {
 let session;
 for(const resume of [false,true]) {
  const prompt=resume?'State the exact UAH_SESSION_ marker I gave you in the previous turn. Do not inspect files or use tools.':`Remember this test-only marker: ${marker}. Reply exactly SAVED. Do not use tools.`;
  const call=provider==='codex'?isolatedCodex(home,prompt,'planner',{persist:true,session}):isolatedClaude(home,prompt,'planner',credential.accessToken,{persist:true,session});
  const started=Date.now(),result=await runManaged(call.command,call.args,{cwd:workspace,controlRoot:join(root,'jobs'),env:{...isolatedEnv(home),...call.env},stdin:call.stdin,timeoutMs:90000});
  const usage=parseEvents(provider,result.stdout);session=usage.session??session;
  runs.push({resumed:resume,exitCode:result.exitCode,reason:result.reason,allExited:result.allExited,durationMs:Date.now()-started,session,completed:usage.completed,failed:usage.failed,memoryMatched:resume?result.stdout.includes(marker):null,stderr:result.stderr.replaceAll(credential?.accessToken??'__NO_SECRET__','<redacted>').slice(0,400)});
  if(result.exitCode!==0||!result.allExited||!usage.completed||usage.failed||!session)break;
 }
} finally {cleanup=auth?.dispose()??{credentialPersisted:readdirSync(home,{recursive:true}).some(x=>/credentials|auth\.json/.test(x)),originalUnchanged:createHash('sha256').update(original).digest('hex')===createHash('sha256').update(readFileSync(originalPath)).digest('hex')};}
const status=runs.length===2&&runs[1].memoryMatched&&runs.every(x=>x.exitCode===0&&x.completed&&!x.failed&&x.allExited)&&runs[0].session===runs[1].session&&cleanup.originalUnchanged?'PASS':'FAIL';
const evidence={at:new Date().toISOString(),provider,kind:'ACTUAL_PROVIDER_SESSION_RESUME',status,runs,cleanup,scope:'only newly created synthetic session in isolated home; no private sessions accessed'};
writeFileSync(`docs/stabilization/evidence/${provider}-resume.json`,JSON.stringify(evidence,null,2));console.log(JSON.stringify(evidence,null,2));
if(status!=='PASS')process.exitCode=1;
