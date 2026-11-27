// Isolated synthetic DB, real tmux PTY, Mock Controller/executor; never calls a model.
import {mkdirSync,writeFileSync,existsSync,readFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {Store} from '../dist/runtime/store.js';
import {Controller,mockExecutor} from '../dist/runtime/controller.js';
import {TmuxSessionManager} from '../dist/runtime/tmux.js';
import {inspectDatabase} from '../dist/runtime/inspector.js';

const root=resolve(process.argv[2]),out=resolve(process.argv[3]),entry=resolve('dist/runtime/cli.js');
if(existsSync(root))throw Error('fresh probe root required');
mkdirSync(root,{recursive:true});mkdirSync(out,{recursive:true});
const db=join(root,'state.db'),store=new Store(db),ui=new TmuxSessionManager({stateRoot:join(root,'s')}),id='uah-terra-live';
const tmux=(...args)=>execFileSync('tmux',['-S',ui.socketPath,...args],{encoding:'utf8',timeout:10000});
let created=false,pane,run,controller,closed=false;const frames=[],started=Date.now();
const cap=async(name,keys=[])=>{for(const k of keys)tmux('send-keys','-t',pane,k);await delay(400);const text=tmux('capture-pane','-p','-t',pane);writeFileSync(join(out,name+'.txt'),text);frames.push([(Date.now()-started)/1000,'o','\x1b[H\x1b[2J'+text.replaceAll('\n','\r\n')]);return text;};
try{
 store.project('terra',root);store.add({id:'live',project:'terra',issue:'mock:terra/live',prompt:'synthetic',maxAttempts:12});
 await ui.create({id,project:'terra',executionId:id,role:'panel-shell',provider:'shell',account:'none',host:ui.host,cwd:root,mode:'interactive',command:'/bin/bash',args:['--noprofile','--norc']});created=true;
 tmux('resize-window','-t',id+':','-x','80','-y','24');pane=(await ui.sidebar(id,db,entry)).pane;if(!pane)throw Error('sidebar missing');
 let ready=false;for(let i=0;i<60;i++){await delay(500);if(tmux('capture-pane','-p','-t',pane).includes('UAH /')){ready=true;break;}}if(!ready)throw Error('panel not ready');
 controller=new Controller(store,mockExecutor({delayMs:2500,failOnce:true}),1);run=controller.run();
 await delay(1000);await cap('running',['Enter','j']);
 const before=inspectDatabase(db);const off=await ui.sidebar(id);await delay(300);const during=inspectDatabase(db);const reopen=await ui.sidebar(id);pane=reopen.pane;if(!pane)throw Error('reopen failed');
 for(let i=0;i<60;i++){await delay(500);if(tmux('capture-pane','-p','-t',pane).includes('UAH /'))break;}
 const delays=[];for(let i=0;i<3;i++){
  store.event('live','terra_probe',{sample:i});const target=Number(store.db.prepare('SELECT max(id) id FROM events').get().id),at=Date.now();let observed=false;
  for(let j=0;j<80;j++){const screen=tmux('capture-pane','-p','-t',pane),match=screen.match(/DB events <= (\d+)/);if(match&&Number(match[1])>=target){observed=true;break;}await delay(100);}
  delays.push({target,ms:Date.now()-at,observed});
 }
 await cap('graph-live',['g','3','v']);await cap('relay-live',['r']);
 await run;run=undefined;const final=inspectDatabase(db);await cap('graph-history',['g','3','h']);await cap('relay-final',['r']);
 writeFileSync(join(out,'result.json'),JSON.stringify({kind:'ACTUAL_TMUX_SYNTHETIC_MOCK',controllerOwner:controller.owner,beforeController:before.controller,duringController:during.controller,controllerUnchanged:before.controller?.owner===during.controller?.owner&&before.controller?.owner===controller.owner,sidebarClose:off,reopen,delays,taskStates:final.tasks.map(t=>({id:t.id,state:t.state})),runs:final.runs.map(r=>({role:r.role,state:r.state})),qaFailureToBuilder:final.relays.some(r=>r.from==='evaluator'&&r.outcome==='fail'&&r.toRole==='builder'),controllerReleased:final.controller===null,modelCalls:0},null,2));
}finally{
 if(run){controller.stop(true);await run.catch(()=>{});}if(created){await ui.close(id);closed=true;}store.close();
 writeFileSync(join(out,'terminal.cast'),[JSON.stringify({version:2,width:54,height:24,timestamp:Math.floor(started/1000),title:'Actual tmux capture — synthetic Mock Controller'}),...frames.map(x=>JSON.stringify(x))].join('\n')+'\n');
 writeFileSync(join(out,'cleanup.json'),JSON.stringify({ownedSessionClosed:closed,server:(await ui.list()).server,modelCalls:0},null,2));
}
