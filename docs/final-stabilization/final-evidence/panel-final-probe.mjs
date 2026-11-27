// Actual tmux PTY capture against an existing read-only Controller DB. No model launch.
import {mkdirSync,writeFileSync,readFileSync,existsSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';

const [release,db,root,out]=process.argv.slice(2).map(x=>resolve(x));
const {TmuxSessionManager}=await import(pathToFileURL(join(release,'dist/runtime/tmux.js')));
const {inspectDatabase}=await import(pathToFileURL(join(release,'dist/runtime/inspector.js')));
const ui=new TmuxSessionManager({stateRoot:root});
const id='uah-terra-probe';
mkdirSync(out,{recursive:true});
const tmux=(...args)=>execFileSync('tmux',['-S',ui.socketPath,...args],{encoding:'utf8',timeout:10000});
const entry=join(release,'dist/runtime/cli.js'),frames=[],start=Date.now();
let created=false,closed=false,pane;
const cap=async(name,keys=[])=>{for(const k of keys)tmux('send-keys','-t',pane,k);await delay(500);const s=tmux('capture-pane','-p','-t',pane);writeFileSync(join(out,name+'.txt'),s);frames.push([(Date.now()-start)/1000,'o','\x1b[H\x1b[2J'+s.replaceAll('\n','\r\n')]);return s;};
try{
 await ui.create({id,project:'terra-probe',executionId:id,role:'panel-shell',provider:'shell',account:'none',host:ui.host,cwd:root,mode:'interactive',command:'/bin/bash',args:['--noprofile','--norc']});created=true;
 tmux('resize-window','-t',id+':','-x','80','-y','24');
 const open=await ui.sidebar(id,db,entry);pane=open.pane;if(!pane)throw Error('no sidebar');
 let ready=false;for(let i=0;i<60;i++){await delay(500);if(tmux('capture-pane','-p','-t',pane).includes('UAH /')){ready=true;break;}}if(!ready)throw Error('panel did not become ready within 30 seconds');
 await cap('agents',['Enter','j']);await cap('agents-page-2',['n']);await cap('projects',['P']);await cap('project-select',['j','Enter']);await cap('graph',['g','3','h']);await cap('graph-alpha-history',['Tab','g','3','h']);await cap('dependency-planned',['2','p']);await cap('relay',['r']);await cap('access',['o']);await cap('cleanup',['c']);
 const before=await ui.list();const t=Date.now(),queries=[];for(let i=0;i<10;i++)queries.push(inspectDatabase(db).queryMs);
 const pid=Number(tmux('display-message','-p','-t',pane,'#{pane_pid}').trim()),proc=readFileSync(`/proc/${pid}/stat`,'utf8').split(' '),rss=Number(proc[23])*Number(execFileSync('getconf',['PAGESIZE'],{encoding:'utf8'}));
 const off=await ui.sidebar(id);await delay(300);const panelGone=!existsSync(`/proc/${pid}`);const reopened=await ui.sidebar(id);const after=await ui.list();
 writeFileSync(join(out,'result.json'),JSON.stringify({kind:'ACTUAL_TMUX_CAPTURE',session:id,window:'80x24',sidebar:'54 columns requested',before,off,panelGone,reopened,after,panelRssBytes:rss,queryMs:queries,queryWallMs:Date.now()-t,modelCalls:0,controllerStarted:false},null,2));
}finally{
 if(created){await ui.close(id);closed=true;}
 writeFileSync(join(out,'terminal.cast'),[JSON.stringify({version:2,width:54,height:24,timestamp:Math.floor(start/1000),title:'Actual tmux capture; completed native Codex Controller DB'}),...frames.map(x=>JSON.stringify(x))].join('\n')+'\n');
 writeFileSync(join(out,'cleanup.json'),JSON.stringify({ownedSessionClosed:closed,server:(await ui.list()).server,modelCalls:0},null,2));
}

