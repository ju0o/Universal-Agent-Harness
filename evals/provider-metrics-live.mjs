import {mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {freemem,totalmem,cpus} from 'node:os';
import {isolatedEnv} from '../dist/runtime/process.js';
import {runManaged} from '../dist/runtime/managed-process.js';
import {isolatedCodex,codexTestAuth} from '../dist/runtime/codex-isolated.js';
import {isolatedClaude} from '../dist/runtime/claude-isolated.js';
import {parseEvents} from '../dist/runtime/providers.js';
const snap=()=>({freePhysicalRamBytes:freemem(),totalPhysicalRamBytes:totalmem(),cpuTimes:cpus().map(x=>x.times)});
const rows=[];for(const provider of ['codex','claude']){
 const root=mkdtempSync(resolve('.qa/stabilization/metrics-')),home=join(root,'home'),workspace=join(root,'workspace');mkdirSync(home);mkdirSync(workspace);let auth;
 const token=provider==='claude'?JSON.parse(readFileSync('C:/Users/user/.claude/.credentials.json')).claudeAiOauth:null;if(token&&token.expiresAt<Date.now()+120000)throw Error('Expired Claude auth; no refresh');
 if(provider==='codex')auth=codexTestAuth(join(process.env.CODEX_HOME,'auth.json'),home);
 const prompt='Return exactly METRICS_OK. Do not use tools.';const call=provider==='codex'?isolatedCodex(home,prompt,'planner'):isolatedClaude(home,prompt,'planner',token.accessToken);
 const before=snap(),start=Date.now();try{const result=await runManaged(call.command,call.args,{cwd:workspace,controlRoot:join(root,'jobs'),env:{...isolatedEnv(home),...call.env},stdin:call.stdin,timeoutMs:90000});const usage=parseEvents(provider,result.stdout);rows.push({provider,status:result.exitCode===0&&result.allExited&&usage.completed&&!usage.failed&&result.stdout.includes('METRICS_OK')?'PASS':'FAIL',before,after:snap(),wallMs:Date.now()-start,cpuMs:result.cpuMs,peakJobCommittedBytes:result.peakJobCommittedBytes,totalProcesses:result.totalProcesses,allExited:result.allExited,remaining:result.remaining});}finally{auth?.dispose();}
}
writeFileSync('docs/stabilization/evidence/provider-metrics.json',JSON.stringify({at:new Date().toISOString(),rows,scope:'one actual no-tool model response per provider, sequential; Job CPU and committed memory include descendants but exclude native supervisor; physical RAM/CPU snapshots include unrelated machine activity',orcaComparison:'NOT_MEASURED: no matched Orca scenario',additionalUserInstructions:0},null,2));console.log(JSON.stringify(rows.map(({before,after,...x})=>x),null,2));
if(rows.some(x=>x.status!=='PASS'))process.exitCode=1;
