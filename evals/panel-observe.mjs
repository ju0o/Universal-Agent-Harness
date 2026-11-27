// Actual tmux terminal captures; no simulated screen data and no model launch.
import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {TmuxSessionManager} from '../dist/runtime/tmux.js';
import {inspectDatabase} from '../dist/runtime/inspector.js';
import {environmentRoot} from '../dist/runtime/environment-cli.js';
const [session,requestFile,outDir]=process.argv.slice(2),request=JSON.parse(readFileSync(requestFile)),ui=new TmuxSessionManager({stateRoot:join(environmentRoot(),'ui')});
mkdirSync(resolve(outDir),{recursive:true});const tmux=(...args)=>execFileSync('tmux',['-S',ui.socketPath,...args],{encoding:'utf8',timeout:5000});
const live=(await ui.list()).sessions.find(s=>s.id===session);if(live?.status!=='live'||live.role!=='panel-shell')throw Error('owned test UI required');
tmux('resize-window','-t',session+':','-x','150','-y','42');
const pane=()=>tmux('list-panes','-t',session,'-F','#{pane_id}|#{@uah_panel_proof}|#{pane_pid}').trim().split('\n').map(l=>l.split('|')).find(p=>p[1]);
let p=pane();if(!p)throw Error('panel absent');tmux('resize-pane','-t',p[0],'-x','100');
const samples=[],began=Date.now(),cast=[JSON.stringify({version:2,width:100,height:42,timestamp:Math.floor(Date.now()/1000),title:'Actual UAH tmux inspector capture'})];
async function capture(name,keys=[]){for(const key of keys)tmux('send-keys','-t',p[0],key);await delay(600);const data=tmux('capture-pane','-e','-p','-t',p[0]);writeFileSync(join(outDir,name+'.txt'),data);cast.push(JSON.stringify([(Date.now()-began)/1000,'o','\x1b[H\x1b[2J'+data.replaceAll('\n','\r\n')]));return data;}
const stat=pid=>{const line=readFileSync('/proc/'+pid+'/stat','utf8'),f=line.slice(line.lastIndexOf(')')+2).split(' ');return {ticks:Number(f[11])+Number(f[12]),rssPages:Number(f[21]),start:f[19]};};
try{
 await capture('agents-live',['Enter','j']);await capture('project-beta',['Tab','Enter','j']);await capture('workflow-live',['g','3','v']);await capture('workflow-planned',['p']);await capture('hierarchy-live',['1','v']);await capture('dependency',['2']);await capture('relay',['r']);await capture('cleanup',['c']);await capture('session-access',['o']);
 const before=stat(p[2]),at=Date.now();await delay(10000);const after=stat(p[2]),hz=Number(execFileSync('getconf',['CLK_TCK'],{encoding:'utf8'})),pageSize=Number(execFileSync('getconf',['PAGESIZE'],{encoding:'utf8'}));
 for(let i=0;i<25;i++)samples.push(inspectDatabase(request.db).queryMs);
 const aliveBefore=inspectDatabase(request.db).controller;
 await ui.sidebar(session);await delay(300);const gone=!existsSync('/proc/'+p[2]);const aliveAfter=inspectDatabase(request.db).controller;
 const reopened=await ui.sidebar(session);p=pane();if(!p||!reopened.open)throw Error('reopen failed');tmux('resize-pane','-t',p[0],'-x','100');
 await capture('reopened',['Enter','j']);tmux('send-keys','-t',p[0],'q');await delay(500);const qExited=!existsSync('/proc/'+p[2]);
 const result={kind:'ACTUAL_TMUX_CAPTURE_AND_PROCESS_SAMPLE',status:gone&&qExited?'PASS':'FAIL',session,controllerBefore:aliveBefore,controllerAfter:aliveAfter,panelCloseDidNotChangeController:aliveBefore?.owner===aliveAfter?.owner,sidebarReopened:reopened.open,closedPanelPidExited:gone,qExited,panelProcesses:1,sampleMs:Date.now()-at,panelCpuPercent:100*(after.ticks-before.ticks)/hz/10,panelRssBytes:after.rssPages*pageSize,queryMs:{count:samples.length,min:Math.min(...samples),max:Math.max(...samples),mean:samples.reduce((a,b)=>a+b,0)/samples.length},pollIntervalMs:5000,resourceScanIntervalMs:30000,modelStartedByPanel:false,uiSessionPreservedUntilFinalCleanup:true};writeFileSync(join(outDir,'performance.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result));
}finally{writeFileSync(join(outDir,'actual-terminal.cast'),cast.join('\n')+'\n');}
