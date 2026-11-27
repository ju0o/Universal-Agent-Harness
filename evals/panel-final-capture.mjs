import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {TmuxSessionManager} from '../dist/runtime/tmux.js';
import {environmentRoot} from '../dist/runtime/environment-cli.js';
const [id,requestFile,sha,out]=process.argv.slice(2),r=JSON.parse(readFileSync(requestFile)),ui=new TmuxSessionManager({stateRoot:join(environmentRoot(),'ui')}),entry=join(environmentRoot(),'releases',sha,'dist/runtime/cli.js');mkdirSync(resolve(out),{recursive:true});
const opened=await ui.sidebar(id,r.db,entry);if(!opened.open)throw Error('expected closed panel fixture');
const tmux=(...args)=>execFileSync('tmux',['-S',ui.socketPath,...args],{encoding:'utf8',timeout:5000}),pane=opened.pane;tmux('resize-window','-t',id+':','-x','150','-y','44');tmux('resize-pane','-t',pane,'-x','100');
const began=Date.now(),cast=[JSON.stringify({version:2,width:100,height:44,timestamp:Math.floor(Date.now()/1000),title:'Actual UAH final inspector screens'})];
async function capture(name,keys=[],wait=500){for(const k of keys)tmux('send-keys','-t',pane,k);await delay(wait);const data=tmux('capture-pane','-e','-p','-t',pane);writeFileSync(join(out,name+'.txt'),data);cast.push(JSON.stringify([(Date.now()-began)/1000,'o','\x1b[H\x1b[2J'+data.replaceAll('\n','\r\n')]));return data;}
try{await capture('projects',['P']);await capture('agents-complete',['Enter','Enter','j']);await capture('graph-history',['g','3','h']);await capture('graph-hierarchy',['1']);await capture('relay-correction',['r']);await capture('relay-finish',['n']);await capture('cleanup-complete',['c']);await capture('human-inbox',['i']);await capture('session-access-complete',['o']);await capture('hosts',['H','f'],6000);writeFileSync(join(out,'actual-final-terminal.cast'),cast.join('\n')+'\n');}
finally{await ui.close(id);console.log(JSON.stringify({closedOwnedSession:id,remaining:(await ui.list()).sessions.filter(s=>s.id===id&&s.status!=='closed').length,agentsStopped:false}));}
