// Read only owned synthetic receipts and scan for an exact private credential in memory.
import {readFileSync,readdirSync,existsSync,statSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
const release=process.env.UAH_RELEASE,out='/mnt/f/Universal-Agent-Harness/docs/cli-environment/evidence';
const human='/home/uah/.local/share/uah/tests/human-jAJmQE/control/runs';
const receipts=readdirSync(human).map(n=>join(human,n,'receipt.json')).filter(existsSync).map(p=>JSON.parse(readFileSync(p))).filter(r=>r.task==='human-color').map(r=>({provider:r.provider,code:r.code,allExited:r.allExited,remaining:r.remaining,wallMs:r.wallMs}));
writeFileSync(join(out,'human-receipts-postcheck.json'),JSON.stringify({checkedAt:new Date().toISOString(),status:receipts.length===5&&receipts.every(r=>r.code===0&&r.allExited&&r.remaining===0)?'PASS':'FAIL',receipts,meaning:'Five actual Claude processes: initial decision request plus four roles after the explicit blue answer. Original Controller trace lacked four events because runProfiles did not forward Store; fixed in 9317502. No original DB events backfilled.'},null,2));
const {accounts}=await import(release+'/dist/runtime/environment-cli.js'),{goCredential}=await import(release+'/dist/runtime/opencode-go.js');
const manager=await accounts(),profile=(await manager.list()).find(p=>p.id==='opencode-personal'),key=goCredential(profile.home);
const paths=['opencode-go-resume.json','opencode-go-disabled-fixture.json','opencode-go-text-fixture.json'].map(n=>'/mnt/f/Universal-Agent-Harness/.qa/cli-environment/'+n);
let checkedFiles=0,matches=0;const fixtures=[];
for(const p of paths){if(!existsSync(p))continue;const {fixture}=JSON.parse(readFileSync(p)),root=join(fixture,'control/jobs');fixtures.push(fixture.split('/').at(-1));
 for(const job of readdirSync(root)){for(const name of ['config.json','stdout.txt','stderr.txt','exit.json']){const file=join(root,job,name);if(!existsSync(file))continue;if(statSync(file).size>2097152)throw Error('Scan input too large');checkedFiles++;if(readFileSync(file).includes(Buffer.from(key)))matches++;}}
}
writeFileSync(join(out,'credential-log-scan.json'),JSON.stringify({checkedAt:new Date().toISOString(),source:release.split('/').at(-1),status:matches===0?'PASS':'FAIL',fixtures,checkedFiles,exactCredentialMatches:matches,secretValuesExported:false,scope:'Exact OpenCode host-local credential checked in this task synthetic job configs/stdout/stderr/exit receipts only'},null,2));
console.log({humanReceipts:receipts.length,checkedFiles,matches});if(matches)process.exitCode=1;
