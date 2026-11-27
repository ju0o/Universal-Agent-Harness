// Actual isolated tmux and PTY; all tasks, logs and sessions are synthetic Mock data.
import {mkdirSync,writeFileSync,readFileSync,existsSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';

const [release,root,out,countArg='0']=process.argv.slice(2).map(x=>x);
if(existsSync(root))throw Error('fresh owned root required');
mkdirSync(root,{recursive:true});mkdirSync(out,{recursive:true});
const load=async p=>import(pathToFileURL(join(release,'dist/runtime',p+'.js')).href);
const {Store}=await load('store'),{TmuxSessionManager}=await load('tmux'),{inspectDatabase}=await load('inspector');
const db=join(root,'state.db'),store=new Store(db),ui=new TmuxSessionManager({stateRoot:join(root,'s')}),id='uah-terra-pty',monitor='uah-terra-monitor';
const tmux=(...args)=>execFileSync('tmux',['-S',ui.socketPath,...args],{encoding:'utf8',timeout:10000});
const frames=[],captureStart=Date.now();
const stat=pid=>{try{const s=readFileSync(`/proc/${pid}/stat`,'utf8'),f=s.slice(s.lastIndexOf(')')+2).split(' ');return {state:f[0],ticks:Number(f[11])+Number(f[12]),start:f[19],rssPages:Number(f[21])};}catch{return null;}};
const gone=async(pid,start)=>{for(let i=0;i<40;i++){const x=stat(pid);if(!x||x.start!==start)return true;await delay(100);}return false;};
const cap=async(name,keys=[])=>{for(const k of keys)tmux('send-keys','-t',pane,k);await delay(400);const s=tmux('capture-pane','-p','-t',pane);writeFileSync(join(out,name+'.txt'),s);frames.push([(Date.now()-captureStart)/1000,'o','\x1b[H\x1b[2J'+s.replaceAll('\n','\r\n')]);return s;};
const attach=async target=>{const p=await ui.attachCommand(target),observed=JSON.parse(execFileSync('python3',[resolve('evals/terra-pty.py'),JSON.stringify({...p,marker:target===id?'TERRA_PTY_SHELL':'Harness log-monitor'})],{encoding:'utf8',timeout:16000}));return {...observed,mode:p.mode,readOnly:p.readOnly};};
let pane,created=false,monitorCreated=false,closed=false,panelProof=null,monitorProof=null,shellProof=null,serverProof=null;
const result={kind:'OWNED_PTY_AND_SYNTHETIC_MOCK',modelCalls:0};
try{
 store.project('terra',root,1);store.acquireController('terra-controller');
 const add=(name)=>store.add({id:name,project:'terra',issue:'mock:terra/'+name,prompt:'synthetic'});
 const handoff=(t,outcome)=>({taskId:t.id,lease:t.lease,role:t.role,outcome,changedFiles:[],commits:[],checks:[],failure:null,nextAction:'continue',cost:0,session:null,...(outcome==='human'?{decision:{problem:'한글 선택 e\u0301',impact:'대기',options:['진행','취소'],recommendation:'진행',reason:'합성'}}:{})});
 add('a-done');store.db.prepare("UPDATE tasks SET role='finish' WHERE id='a-done'").run();const done=store.claim('terra-controller');store.result(handoff(done,'pass'));store.finishCleanup(done.id);
 add('b-wait');const waiting=store.claim('terra-controller');store.result(handoff(waiting,'human'));store.finishCleanup(waiting.id);
 add('c-unknown');const unknown=store.claim('terra-controller');const job=join(root,'mock-job');mkdirSync(job);writeFileSync(join(job,'.uah-owner'),'terra-owner');writeFileSync(join(job,'stdout.txt'),'한글 결합 e\u0301 와 긴 로그: '+('0123456789'.repeat(8))+' END-로그\n');store.own({id:'mock-process',task:unknown.id,lease:unknown.lease,kind:'process',path:job,identity:'terra-owner'});store.db.prepare('UPDATE tasks SET expires=? WHERE id=?').run(Date.now()-1000,unknown.id);
 const snap=inspectDatabase(db);result.expected=snap.runs.map(r=>({task:r.task,id:r.id,state:r.state}));result.unknownExecution=unknown.lease;
 await ui.create({id,project:'terra',executionId:'ui-shell',role:'panel-shell',provider:'shell',account:'none',host:ui.host,cwd:root,mode:'interactive',command:'/bin/bash',args:['--noprofile','--norc']});created=true;
 await ui.create({id:monitor,project:'terra',executionId:'run-'+unknown.lease,role:'log-monitor',provider:'mock',account:'none',host:ui.host,cwd:root,mode:'log-monitor',logPath:join(job,'stdout.txt')});monitorCreated=true;
 const serverPid=Number(tmux('display-message','-p','-t',id,'#{pid}').trim());serverProof={pid:serverPid,start:stat(serverPid)?.start};
 const monitorPid=Number(tmux('display-message','-p','-t',monitor+':0.0','#{pane_pid}').trim());monitorProof={pid:monitorPid,start:stat(monitorPid)?.start};
 tmux('resize-window','-t',id+':','-x','80','-y','24');const shellPane=tmux('display-message','-p','-t',id+':0.0','#{pane_id}').trim();
 tmux('send-keys','-t',shellPane,"printf 'TERRA_PTY_SHELL\\n'",'Enter');
 pane=(await ui.sidebar(id,db,join(release,'dist/runtime/cli.js'))).pane;if(!pane)throw Error('no panel');
 let ready=false;for(let i=0;i<80;i++){await delay(250);if(tmux('capture-pane','-p','-t',pane).includes('UAH /')){ready=true;break;}}if(!ready)throw Error('panel not ready');
 const firstPid=Number(tmux('display-message','-p','-t',pane,'#{pane_pid}').trim()),firstStart=stat(firstPid)?.start;
 const shellPid=Number(tmux('display-message','-p','-t',shellPane,'#{pane_pid}').trim()),shellStart=stat(shellPid)?.start;shellProof={pid:shellPid,start:shellStart};
 await cap('overview');await cap('unknown-tree',['j','j','Enter','j']);await cap('logs',['l']);await cap('access',['o']);await cap('inbox',['i']);
 await cap('done-run',['P','Enter','Enter','j']);await cap('waiting-run',['k','Enter','j','Enter','j']);await cap('agents',['a']);
 result.firstAttach=await attach(id);result.secondAttach=await attach(id);result.shellUnchanged=stat(shellPid)?.start===shellStart;result.ownedSessions=(await ui.list()).sessions.map(s=>({id:s.id,executionId:s.executionId,mode:s.mode,status:s.status}));result.monitorAttach=await attach(monitor);
 const observations=[],queries=[],started=Date.now();const initial=stat(firstPid),rssSamples=[],hz=Number(execFileSync('getconf',['CLK_TCK'],{encoding:'utf8'})),pageSize=Number(execFileSync('getconf',['PAGESIZE'],{encoding:'utf8'}));
 for(let i=0;i<Number(countArg);i++){
  await delay(137+(i*71)%389);store.event(null,'terra_refresh_sample',{i});const target=Number(store.db.prepare('SELECT max(id) id FROM events').get().id),at=Date.now();let observed=false;
  for(let j=0;j<80;j++){const match=tmux('capture-pane','-p','-t',pane).match(/DB events <= (\d+)/);if(match&&Number(match[1])>=target){observed=true;break;}await delay(75);}
  observations.push({target,ms:Date.now()-at,observed});queries.push(inspectDatabase(db).queryMs);const sample=stat(firstPid);if(sample?.start===firstStart)rssSamples.push(sample.rssPages*pageSize);
 }
 const end=stat(firstPid),elapsed=Date.now()-started,sorted=observations.filter(x=>x.observed).map(x=>x.ms).sort((a,b)=>a-b);result.performance={observations,p95Ms:sorted.length?sorted[Math.ceil(sorted.length*.95)-1]:null,p95Method:'nearest-rank observed samples only; timeouts remain in observations',elapsedMs:elapsed,cpuPercent:initial&&end&&initial.start===end.start?100*(end.ticks-initial.ticks)/hz/(elapsed/1000):null,rssBytes:end?end.rssPages*pageSize:null,rssMaxSampleBytes:rssSamples.length?Math.max(...rssSamples):null,queryMs:queries};
 await ui.sidebar(id);result.firstPanel={pid:firstPid,start:firstStart,exited:await gone(firstPid,firstStart)};
 const reopened=await ui.sidebar(id);pane=reopened.pane;if(!pane)throw Error('reopen failed');for(let i=0;i<80;i++){await delay(250);if(tmux('capture-pane','-p','-t',pane).includes('UAH /'))break;}
 const secondPid=Number(tmux('display-message','-p','-t',pane,'#{pane_pid}').trim()),secondStart=stat(secondPid)?.start;await cap('reopened');await ui.sidebar(id);panelProof={pid:secondPid,start:secondStart,exited:await gone(secondPid,secondStart)};
 result.reopenedPanel=panelProof;result.shellStillSame=stat(shellPid)?.start===shellStart;
}finally{
 if(monitorCreated)await ui.close(monitor);if(created){await ui.close(id);closed=true;}
 if(monitorProof)monitorProof.exited=await gone(monitorProof.pid,monitorProof.start);
 if(shellProof)shellProof.exited=await gone(shellProof.pid,shellProof.start);
 if(serverProof)serverProof.exited=await gone(serverProof.pid,serverProof.start);
 store.releaseController('terra-controller');store.close();
 result.cleanup={ownedSessionClosed:closed,server:(await ui.list()).server,monitor:monitorProof,shell:shellProof,serverProcess:serverProof,lockExists:existsSync(join(root,'s','tmux','mutation.lock'))};
 writeFileSync(join(out,'terminal.cast'),[JSON.stringify({version:2,width:54,height:24,timestamp:Math.floor(captureStart/1000),title:'Actual tmux captures; synthetic Mock'}),...frames.map(x=>JSON.stringify(x))].join('\n')+'\n');
 writeFileSync(join(out,'result.json'),JSON.stringify(result,null,2));
}
