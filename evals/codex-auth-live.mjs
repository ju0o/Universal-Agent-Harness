import {readFileSync,mkdirSync,mkdtempSync,writeFileSync,unlinkSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {runManaged} from '../dist/runtime/managed-process.js';
import {isolatedEnv} from '../dist/runtime/process.js';
const originalPath=join(process.env.CODEX_HOME,'auth.json'),original=readFileSync(originalPath),auth=JSON.parse(original.toString());
const tokens=auth.tokens;let expires=0;try{expires=JSON.parse(Buffer.from(tokens.access_token.split('.')[1],'base64url').toString()).exp*1000;}catch{}
const root=mkdtempSync(join(tmpdir(),'uah-codex-auth-')),home=join(root,'home'),workspace=join(root,'workspace');mkdirSync(home);mkdirSync(workspace);
const evidence={at:new Date().toISOString(),provider:'Codex 0.172.0',originalLogin:'ChatGPT',method:'fresh CODEX_HOME with short-lived access/id cache; refresh token omitted; global auth unchanged; owned auth file removed in finally',status:'NOT_TESTED',reason:'existing access token validity insufficient'};
const cache=join(home,'auth.json');
try {
 if(expires>Date.now()+120000) {
  writeFileSync(cache,JSON.stringify({auth_mode:'chatgpt',tokens:{...tokens,refresh_token:''},last_refresh:new Date().toISOString()}),{mode:0o600,flag:'wx'});
  const result=await runManaged('codex',['exec','--ignore-user-config','--json','--ephemeral','--sandbox','read-only','--skip-git-repo-check','-'],{cwd:workspace,controlRoot:join(root,'jobs'),env:{...isolatedEnv(home),CODEX_HOME:home,TEMP:home,TMP:home,APPDATA:home,LOCALAPPDATA:home},stdin:'Return exactly UAH_AUTH_OK. Do not use tools or inspect files.',timeoutMs:60000,maxBytes:131072});
  const events=result.stdout.split(/\r?\n/).filter(Boolean).map(line=>{try{return JSON.parse(line)}catch{return {type:'invalid'}}});
  const final=events.filter(x=>x.type==='item.completed'&&x.item?.type==='agent_message').at(-1)?.item?.text;
  Object.assign(evidence,{status:result.exitCode===0&&events.some(x=>x.type==='turn.completed')&&final?.includes('UAH_AUTH_OK')?'PASS':'FAIL',reason:result.reason,exitCode:result.exitCode,allExited:result.allExited,eventTypes:events.map(x=>x.type),resultText:final?.includes('UAH_AUTH_OK')?'UAH_AUTH_OK':'not observed'});
 }
} finally {
 if(existsSync(cache))unlinkSync(cache);
 evidence.ownedAuthRemoved=!existsSync(cache);evidence.globalCredentialUnchanged=createHash('sha256').update(original).digest('hex')===createHash('sha256').update(readFileSync(originalPath)).digest('hex');
 writeFileSync('docs/integration/evidence/codex-auth.json',JSON.stringify(evidence,null,2));writeFileSync('.qa/codex-auth-owned-path.json',JSON.stringify({root,evidenceRetained:true,authRemoved:evidence.ownedAuthRemoved}));console.log(JSON.stringify(evidence,null,2));
}
