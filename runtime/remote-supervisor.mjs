// Bounded POSIX transport-loss probe; never a service. Only the freshly spawned process group is signalled.
import {spawn} from 'node:child_process';
import {readFileSync,writeFileSync,realpathSync} from 'node:fs';
import {join} from 'node:path';
const root=realpathSync(process.argv[2]),token=process.argv[3];
if(!/^[0-9a-f-]{36}$/.test(token)||readFileSync(join(root,'.uah-owner'),'utf8')!==token)throw Error('Remote ownership mismatch');
if(process.platform==='win32')throw Error('POSIX test only');
const child=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{cwd:root,detached:true,stdio:'ignore'});
let reason='deadline',finishing=false;
const stop=()=>{if(finishing)return;finishing=true;if(child.exitCode===null)try{process.kill(-child.pid,'SIGKILL');}catch(e){if(e.code!=='ESRCH')throw e;}};
process.stdin.resume();process.stdin.on('end',()=>{reason='transport_eof';stop();});process.on('SIGHUP',()=>{reason='transport_sighup';stop();});process.on('SIGTERM',()=>{reason='cancelled';stop();});
const timer=setTimeout(stop,10000);
child.on('spawn',()=>process.stdout.write(JSON.stringify({ready:true,token,pid:child.pid})+'\n'));
child.on('error',error=>{clearTimeout(timer);writeFileSync(join(root,'exit-proof.json'),JSON.stringify({token,allExited:false,error:error.code}));process.exitCode=1;});
child.on('exit',()=>{clearTimeout(timer);let present=true;try{process.kill(-child.pid,0);}catch(e){if(e.code==='ESRCH')present=false;}
 const proof={token,reason,allExited:!present,ownedGroup:child.pid,at:new Date().toISOString()};writeFileSync(join(root,'exit-proof.json'),JSON.stringify(proof));process.stdout.write(JSON.stringify(proof)+'\n');process.stdin.destroy();});
