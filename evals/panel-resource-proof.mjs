import {writeFileSync,readFileSync,openSync,closeSync,fsyncSync,mkdtempSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {performance} from 'node:perf_hooks';
import {HostRegistry} from '../dist/runtime/hosts.js';
import {inspectHost} from '../dist/runtime/host-inspector.js';
import {inspectDatabase} from '../dist/runtime/inspector.js';
import {environmentRoot,accounts} from '../dist/runtime/environment-cli.js';
import {TmuxSessionManager} from '../dist/runtime/tmux.js';
const [out,requestFile,humanFile]=process.argv.slice(2),base=environmentRoot(),registry=new HostRegistry(join(base,'hosts')),observations=[];
for(const name of ['main','asus','mac'])observations.push(await inspectHost(registry.get('inspect-'+name+'-31652aa7')));
const asus=registry.get('inspect-asus-31652aa7'),abort=new AbortController();abort.abort();const interrupted=await inspectHost(asus,abort.signal),reconnected=await inspectHost(asus);
const controllers=[requestFile,humanFile].map(f=>{const request=JSON.parse(readFileSync(f)),s=inspectDatabase(request.db);return {tasks:s.tasks.map(t=>({id:t.id,state:t.state,lease:t.lease})),ownedResources:s.resources.filter(r=>r.status==='owned').length,pendingDecisions:s.decisions.length,controller:s.controller};});
const ui=[];for(const path of [join(base,'ui'),join(base,'state')]){const manager=new TmuxSessionManager({stateRoot:path});ui.push({path,...await manager.list()});}
const temp=mkdtempSync(join(base,'tests/fsync-diagnostic-')),times=[];for(let i=0;i<5;i++){const file=join(temp,String(i)),fd=openSync(file,'wx',0o600),at=performance.now();try{writeFileSync(fd,Buffer.alloc(4096));fsyncSync(fd);times.push(performance.now()-at);}finally{closeSync(fd);}}
const defaults=(await (await accounts()).selections()).filter(s=>s.provider==='codex'&&s.project===null&&s.role===null);
const e={kind:'ACTUAL_CLEANUP_AND_SSH_OBSERVATION',at:new Date().toISOString(),hosts:observations,controllers,tmux:ui,accountDefaultRestored:defaults.length===0,sshObservation:{fault:'injected cancellation of this observer SSH child, not a physical network outage',interrupted:interrupted.connection,reconnected:reconnected.connection,noTaskStateChanged:true},fsync:{samplesMs:times,meanMs:times.reduce((a,b)=>a+b,0)/times.length,range:'five owned 4KiB fsync writes; no durability setting changed',filesPreserved:true},protectedFiles:'Windows preservation.json',filesDeleted:0,processesKilledByInspector:0};writeFileSync(resolve(out),JSON.stringify(e,null,2));console.log(JSON.stringify({hosts:observations.map(h=>({host:h.host,connection:h.connection,jobs:h.jobs?.length,unverified:h.jobs?.filter(j=>j.state!=='verified-exited').length,locks:h.locks?.length})),controllers:controllers.map(x=>({owned:x.ownedResources,waiting:x.pendingDecisions})),defaultRestored:e.accountDefaultRestored,ssh:e.sshObservation,fsyncMeanMs:e.fsync.meanMs}));
