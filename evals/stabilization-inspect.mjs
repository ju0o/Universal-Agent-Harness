// Read-only inspection of this task's completed live fixture. Does not invoke providers.
import {readFileSync,writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {resolve} from 'node:path';
const receipt=JSON.parse(readFileSync('.qa/stabilization/codex-relay-path.json','utf8'));
const commands=[['projects'],['workers','codex-fixture'],['tree','codex-fixture'],['session','codex-a'],['logs','codex-a'],['decisions'],['delivery','codex-a']];
const rows=[];
for(const args of commands){const at=performance.now();const result=spawnSync(process.execPath,[resolve('dist/runtime/cli.js'),...args],{env:{...process.env,UAH_STATE:receipt.root},windowsHide:true,encoding:'utf8',timeout:10000});
 if(result.status!==0)throw Error('Inspection CLI failed: '+args[0]);const data=JSON.parse(result.stdout);
 rows.push({command:args.join(' '),durationMs:Math.round(performance.now()-at),exitCode:result.status,result:data});}
const evidence={at:new Date().toISOString(),kind:'ACTUAL_CLI_OVER_COMPLETED_CODEX_RUN',status:'PASS',commands:rows,discoverySteps:3,discoveryPath:'projects → workers <project> → session <query>; logs/decisions separately',limitation:'operator usability judgment not measured; no user study; current running-worker discovery was verified in previous integration/cli-live.json'};
writeFileSync('docs/stabilization/evidence/cli-inspection.json',JSON.stringify(evidence,null,2));
console.log(JSON.stringify(rows.map(({command,durationMs,exitCode})=>({command,durationMs,exitCode}))));
