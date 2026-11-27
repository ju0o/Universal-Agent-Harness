import {join} from 'node:path';
import {writeFileSync,readFileSync} from 'node:fs';
const release=process.env.UAH_RELEASE,sha=release.split('/').at(-1),out='/mnt/f/Universal-Agent-Harness/docs/cli-environment/evidence';
const {HostRegistry,hostCommand}=await import(release+'/dist/runtime/hosts.js');
const {environmentRoot}=await import(release+'/dist/runtime/environment-cli.js');
const {ProcessRunner}=await import(release+'/dist/runtime/process.js');
const registry=new HostRegistry(join(environmentRoot(),'hosts')),runner=new ProcessRunner();
const hosts=['main','asus','mac'].map(name=>{const old=registry.get('native-'+name+'-48982897');return {...old,id:'final-'+name+'-'+sha.slice(0,8),root:old.root.replace(/[0-9a-f]{40}$/,sha)};});
const results=[];
for(const host of hosts){
 registry.add(host);
 const code="process.chdir(process.argv[1]);import(process.argv[1]+'/scripts/environment-probe.mjs');";
 const call=hostCommand(host,['-e',code,host.root]);
 const r=await runner.run(call.command,call.args,{cwd:release,timeoutMs:90000,maxBytes:1048576});
 if(r.code!==0||r.timedOut)throw Error('inventory failed '+host.id);
 const parsed=JSON.parse(r.stdout);writeFileSync(join(out,host.id.split('-')[1]+'-final-inventory.json'),JSON.stringify(parsed,null,2));
 results.push({host:host.id,commit:parsed.gitCommit,reachable:true,auth:parsed.accounts});
}
if(process.argv.includes('--inventory-only')){
 writeFileSync(join(out,'final-host-summary.json'),JSON.stringify({at:new Date().toISOString(),source:sha,hosts:results,macTests:'Not repeated; unchanged POSIX/tmux modules tested at 9a51d2a in mac-posix-tmux.txt'},null,2));
 console.log(JSON.stringify({source:sha,hosts:results.map(x=>({id:x.host,commit:x.commit}))}));process.exit(0);
}
const mac=hosts[2],testCode="const cp=require('child_process');const r=cp.spawnSync(process.execPath,['--test','--test-reporter=tap','--test-concurrency=1','dist/evals/posix.test.js','dist/evals/posix-review.test.js','dist/evals/tmux.test.js'],{cwd:process.argv[1],env:{...process.env,UAH_TMUX_LIVE:'1'},encoding:'utf8',timeout:90000,maxBuffer:1048576});process.stdout.write(r.stdout??'');process.stderr.write(r.stderr??'');process.exitCode=r.status??1;";
const call=hostCommand(mac,['-e',testCode,mac.root]),r=await runner.run(call.command,call.args,{cwd:release,timeoutMs:100000,maxBytes:1048576});
writeFileSync(join(out,'mac-posix-tmux.txt'),r.stdout+'\n'+r.stderr);
writeFileSync(join(out,'final-host-summary.json'),JSON.stringify({at:new Date().toISOString(),source:sha,hosts:results,macTests:{code:r.code,timedOut:r.timedOut}},null,2));
console.log(JSON.stringify({source:sha,hosts:results.map(x=>({id:x.host,commit:x.commit})),macTestExit:r.code}));
process.exitCode=r.code??1;
