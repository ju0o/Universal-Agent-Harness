// Read-only final resource observation. Never kills or removes anything.
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
const [release,requestFile,nativeFile,out]=process.argv.slice(2);
const local=JSON.parse(readFileSync(requestFile)),native=JSON.parse(readFileSync(nativeFile));
const {HostRegistry,hostCommand}=await import(pathToFileURL(join(release,'dist/runtime/hosts.js')));
const {ProcessRunner}=await import(pathToFileURL(join(release,'dist/runtime/process.js')));
const {environmentRoot}=await import(pathToFileURL(join(release,'dist/runtime/environment-cli.js')));
const {TmuxSessionManager}=await import(pathToFileURL(join(release,'dist/runtime/tmux.js')));
function collect(x){
 const fs=require('node:fs'),cp=require('node:child_process'),os=require('node:os'),path=require('node:path');
 const rows=cp.execFileSync('ps',['-axo','pid=,ppid=,command='],{encoding:'utf8',timeout:5000}).split('\n').map(s=>s.match(/^\s*(\d+)\s+(\d+)\s+(.*)$/)).filter(Boolean).map(m=>({pid:Number(m[1]),ppid:Number(m[2]),command:m[3]}));
 const exclude=new Set([process.pid]);let p=process.pid;for(let n=0;n<30;n++){const row=rows.find(r=>r.pid===p);if(!row||exclude.has(row.ppid))break;exclude.add(row.ppid);p=row.ppid;}
 const observed=[];
 for(const r of rows){if(exclude.has(r.pid))continue;let cwd='';try{cwd=fs.readlinkSync('/proc/'+r.pid+'/cwd');}catch{}if(x.roots.some(root=>r.command.includes(root)||cwd===root||cwd.startsWith(root+'/'))){let start=null;try{start=fs.readFileSync('/proc/'+r.pid+'/stat','utf8').split(') ').at(-1).split(' ')[19];}catch{}observed.push({pid:r.pid,ppid:r.ppid,name:path.basename(r.command.split(' ')[0]),startTicks:start});}}
 const locks=[];let visited=0;function walk(dir){if(!fs.existsSync(dir))return;for(const e of fs.readdirSync(dir,{withFileTypes:true})){if(++visited>20000)throw Error('bounded observation limit');const p=path.join(dir,e.name);if(e.isSymbolicLink())continue;if(e.isDirectory()){if(e.name!=='.git'&&e.name!=='node_modules')walk(p);}else if(e.name.endsWith('.lock'))locks.push(p);}}
 x.fixtureRoots.forEach(walk);
 return {host:x.host,os:process.platform,processesReferencingOwnedRoots:observed,lockFiles:locks.map(p=>x.fixtureRoots.reduce((v,r)=>v.replace(r,'<owned-fixture>'),p)),ramTotal:os.totalmem(),ramFree:os.freemem(),loadAverage:os.loadavg(),logicalCpus:os.cpus().length,scope:process.platform==='linux'?'command + cwd + start ticks':'command reference only; native exit receipts provide additional proof',deletedOrKilled:false};
}
const registry=new HostRegistry(join(environmentRoot(),'hosts')),runner=new ProcessRunner(),hosts=[];
for(const key of ['main','asus','mac']){
 const host=registry.get('native-'+key+'-'+native.commit.slice(0,8)),base=host.root.replace(/\/releases\/[^/]+$/,'');
 const fixtureRoots=[join(base,'tests',native.runId)];if(key==='main')fixtureRoots.push(local.root,join(base,'tests',native.runId+'-controller'));
 const x={host:key,roots:[host.root,...fixtureRoots],fixtureRoots};
 const call=hostCommand(host,['-e','console.log(JSON.stringify(('+collect.toString()+')('+JSON.stringify(x)+')));']);
 const result=await runner.run(call.command,call.args,{cwd:release,timeoutMs:20000,maxBytes:65536});if(result.code!==0||result.timedOut)throw Error('postcheck refused '+key);hosts.push(JSON.parse(result.stdout));
}
const ui=[];for(const suffix of ['ui','attach-ui','final-ui']){const value=await new TmuxSessionManager({stateRoot:join(local.root,suffix)}).list();ui.push({name:suffix,server:value.server,sessions:value.sessions.map(s=>({id:s.id,status:s.status,mode:s.mode}))});}
const db=new DatabaseSync(join(environmentRoot(),'tests',native.runId+'-controller','controller.db'),{readOnly:true});
const central={controllers:db.prepare('SELECT count(*) n FROM controller').get().n,ownedResources:db.prepare("SELECT count(*) n FROM resources WHERE status='owned'").get().n,liveLeases:db.prepare('SELECT count(*) n FROM tasks WHERE lease IS NOT NULL').get().n};db.close();
const evidence={at:new Date().toISOString(),source:native.commit,hosts,ui,central,fixturesPreserved:true,deletedOrKilled:false};
evidence.status=hosts.every(h=>h.processesReferencingOwnedRoots.length===0&&h.lockFiles.length===0)&&ui.every(u=>u.sessions.every(s=>s.status==='closed'))&&Object.values(central).every(n=>n===0)?'PASS':'REVIEW_REMAINDER';
writeFileSync(out,JSON.stringify(evidence,null,2));console.log(JSON.stringify({status:evidence.status,hostReferences:hosts.map(h=>({host:h.host,count:h.processesReferencingOwnedRoots.length})),central}));
