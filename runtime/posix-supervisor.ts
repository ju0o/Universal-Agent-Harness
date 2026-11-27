import {spawn,spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync,openSync,closeSync,existsSync,statSync,renameSync,realpathSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {invariant} from './types.js';

async function main(){
  const file=realpathSync(process.argv[2]);const c=JSON.parse(readFileSync(file,'utf8'));
  invariant(realpathSync(c.directory)===dirname(file)&&readFileSync(join(c.directory,'.uah-owner'),'utf8')===c.token,'supervisor ownership mismatch');
  invariant(process.platform!=='win32','POSIX supervisor only');
  const input=openSync(join(c.directory,'stdin.txt'),'r'),out=openSync(join(c.directory,'stdout.txt'),'w',0o600),err=openSync(join(c.directory,'stderr.txt'),'w',0o600);
  const started=Date.now(),child=spawn(c.command,c.args,{cwd:c.cwd,detached:true,stdio:[input,out,err],env:process.env});
  [input,out,err].forEach(closeSync);
  let reason='exit',exitCode=1,ended=false,spawnError:string|undefined,ownerLost=false;
  process.stdin.resume();process.stdin.on('end',()=>{ownerLost=true;});
  process.on('SIGTERM',()=>{ownerLost=true;});process.on('SIGHUP',()=>{ownerLost=true;});
  const childExit=new Promise<void>(resolve=>{child.once('error',e=>{spawnError=String(e);ended=true;resolve();});child.once('exit',code=>{exitCode=code??1;ended=true;resolve();});});
  child.once('spawn',()=>writeFileSync(join(c.directory,'started.txt'),`${c.token}\n${child.pid}\n${started}\n`,{mode:0o600}));
  while(!ended){
    if(ownerLost){reason='owner_lost';break;}
    if(existsSync(join(c.directory,'cancel'))){reason='cancelled';break;}
    if(Date.now()-started>=c.timeoutMs){reason='timeout';break;}
    if(statSync(join(c.directory,'stdout.txt')).size+statSync(join(c.directory,'stderr.txt')).size>c.maxBytes){reason='output_limit';break;}
    await delay(40);
  }
  if(spawnError)reason='spawn_error';
  // The group was created by this still-live supervisor. No persisted PID is used.
  if(child.pid)try{process.kill(-child.pid,'SIGKILL');}catch(e){if((e as NodeJS.ErrnoException).code!=='ESRCH')throw e;}
  await childExit;
  let remaining=0;
  if(child.pid){
    // Count living members, excluding already dead zombies awaiting OS reaping.
    const members=()=>{const r=spawnSync('ps',['-eo','pgid=,stat='],{encoding:'utf8'});if(r.status!==0)return -1;return r.stdout.split('\n').filter(line=>{const [group,state]=line.trim().split(/\s+/);return Number(group)===child.pid&&state&&!state.startsWith('Z');}).length;};
    for(let n=0;n<50;n++){remaining=members();if(remaining===0)break;await delay(40);}
  }
  const result={token:c.token,pid:child.pid??0,exitCode,reason,allExited:remaining===0,remaining,error:spawnError,wallMs:Date.now()-started,cpuMs:null,peakJobCommittedBytes:null,totalProcesses:null,containment:'owned POSIX process group; no claim against setsid escape'};
  const temp=join(c.directory,'result.tmp');writeFileSync(temp,JSON.stringify(result),{mode:0o600});renameSync(temp,join(c.directory,'result.json'));process.stdin.destroy();
}
main().catch(error=>{process.stderr.write(String(error)+'\n');process.exitCode=1;});
