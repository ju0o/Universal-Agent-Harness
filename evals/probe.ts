import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { ProcessRunner, isolatedEnv } from '../runtime/process.js';
import { invocation, parseEvents } from '../runtime/providers.js';

const root=resolve('.qa');mkdirSync(root,{recursive:true});mkdirSync(resolve('docs/evidence'),{recursive:true});
const runner=new ProcessRunner();
const results=[];
for(const provider of ['codex','claude'] as const) {
  const isolated=mkdtempSync(join(root,'probe-'+provider+'-')),workspace=join(isolated,'workspace'),home=join(isolated,'home');
  mkdirSync(workspace);mkdirSync(home);
  writeFileSync(join(workspace,'AGENTS.md'),'For this isolated probe, reply only with the supplied marker. Do not use tools.\n');
  const marker='UAH_CONTEXT_PROBE_20261127';
  const shared=readFileSync('rules/common.md','utf8');
  const call=invocation(provider,workspace,home,shared+'\nReply exactly '+marker+'. Do not use tools or write files.');
  if(!call.supported){results.push({provider,status:'NOT_TESTED',reason:call.reason});rmSync(isolated,{recursive:true});continue;}
  try {
    const r=await runner.run(call.command,call.args,{cwd:workspace,env:{...isolatedEnv(home),...call.env},stdin:call.stdin,timeoutMs:25_000,maxBytes:131_072});
    let usage=null;try{usage=parseEvents(provider,r.stdout);}catch{/* not successful JSON protocol */}
    results.push({provider,code:r.code,timedOut:r.timedOut,descendantPipes:r.descendantPipes,markerSeen:r.stdout.includes(marker),usage,status:r.code===0&&!r.timedOut&&!r.descendantPipes&&usage?.completed&&!usage.failed&&r.stdout.includes(marker)?'PASS':'FAIL',
      stdout:r.stdout.replaceAll(isolated,'<isolated>'),stderr:r.stderr.replaceAll(isolated,'<isolated>'),scope:'isolated config, no existing credentials copied, read-only/no tools'});
  } catch(e) {results.push({provider,status:'FAIL',error:String(e)});}
  finally {try{rmSync(isolated,{recursive:true});}catch{results.push({provider,status:'FAIL',error:'cleanup blocked: owned probe directory retained for recovery'});}}
}
results.push({provider:'opencode',status:'NOT_TESTED',reason:'global config isolation and process containment not verified; version/help only'});
writeFileSync('docs/evidence/provider-probes.json',JSON.stringify({at:new Date().toISOString(),results,activeOwnedProcesses:runner.active},null,2));
console.log(JSON.stringify(results.map(({provider,status})=>({provider,status})),null,2));
