// Read-only inventory. No tokens, session contents, SSH destinations, or environment values.
import os from 'node:os';
import {spawnSync} from 'node:child_process';
import {readFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
const run=(cmd,args)=>{const r=spawnSync(cmd,args,{encoding:'utf8',timeout:15000});return {code:r.status,stdout:(r.stdout??'').trim()};};
const tools=[];
for(const name of ['bash','git','node','npm','pnpm','python3','gh','ssh','tmux','sqlite3','curl','jq','rg','codex','claude','opencode']){
 const path=run('which',[name]);const version=run(name,name==='tmux'?['-V']:name==='ssh'?['-V']:['--version']);
 tools.push({name,path:path.stdout||null,version:version.stdout.split('\n')[0]||null,exit:version.code,...(['node','codex','claude','opencode'].includes(name)?{file:run('file',['-L',path.stdout]).stdout.replace(path.stdout+': ','')}:{} )});
}
const base=process.env.UAH_HOME??join(os.homedir(),'.local/share/uah'),registry=join(base,'accounts/registry.json');
const accounts=existsSync(registry)?JSON.parse(readFileSync(registry,'utf8')).profiles.map(p=>({id:p.id,provider:p.provider,model:p.model,authentication:p.status.authentication,source:p.status.source,quota:p.status.quota})):[];
const cpuBefore=os.cpus(),before=cpuBefore.reduce((a,c)=>a+Object.values(c.times).reduce((x,y)=>x+y,0),0),idle=cpuBefore.reduce((a,c)=>a+c.times.idle,0);
await new Promise(r=>setTimeout(r,1000));
const cpuAfter=os.cpus(),after=cpuAfter.reduce((a,c)=>a+Object.values(c.times).reduce((x,y)=>x+y,0),0),idleAfter=cpuAfter.reduce((a,c)=>a+c.times.idle,0);
console.log(JSON.stringify({at:new Date().toISOString(),platform:process.platform,arch:process.arch,cpu:os.availableParallelism(),ram:{total:os.totalmem(),free:os.freemem()},cpuBusyPercent:100*(1-(idleAfter-idle)/(after-before)),sampleMs:1000,tools,accounts,gitCommit:run('git',['rev-parse','HEAD']).stdout,modelRunsThisProbe:0},null,2));
