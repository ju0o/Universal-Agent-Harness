import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
import {TmuxSessionManager} from '../dist/runtime/tmux.js';
if(process.platform==='win32')throw Error('Native POSIX tmux required');
const root=mkdtempSync(join(tmpdir(),'uah-attach-')),ui=new TmuxSessionManager({stateRoot:root});
try{
 await ui.create({id:'uah-attach-test',project:'synthetic',executionId:'attach-test',role:'test',provider:'synthetic-node',account:'none',host:ui.host,cwd:resolve(root),mode:'interactive',command:process.execPath,args:['-e','setInterval(()=>{},1000)']});
 const plan=await ui.attachCommand('uah-attach-test');
 const python=`import os,pty,sys,json,time,select,signal,fcntl,termios,struct
p=json.load(sys.stdin);pid,fd=pty.fork()
if pid==0:
 fcntl.ioctl(0,termios.TIOCSWINSZ,struct.pack('HHHH',24,80,0,0))
 os.environ['TERM']='xterm-256color'
 for k in p['unsetEnv']:os.environ.pop(k,None)
 os.execvp(p['command'],[p['command']]+p['args'])
data=b'';status=None
try:
 started=time.monotonic();end=started+5;sent=False
 while time.monotonic()<end:
  if select.select([fd],[],[],0.1)[0]:
   try:data+=os.read(fd,65536)
   except OSError:pass
  if not sent and data and time.monotonic()-started>1:os.write(fd,b'\\x02d');sent=True
  got,status=os.waitpid(pid,os.WNOHANG)
  if got:break
 else:
  os.kill(pid,signal.SIGTERM);os.waitpid(pid,0);raise RuntimeError('owned attach client timeout')
 print(json.dumps({'attachedAndDetached':sent and os.waitstatus_to_exitcode(status)==0 and b'detached' in data.lower(),'exit':os.waitstatus_to_exitcode(status),'terminalBytes':len(data)}))
finally:os.close(fd)
`;
 const result=JSON.parse(execFileSync('python3',['-c',python],{input:JSON.stringify(plan),encoding:'utf8',timeout:10000}));
 if(!result.attachedAndDetached)throw Error('actual attach/detach not confirmed');
 const second=await ui.attachCommand('uah-attach-test');
 const reattach=JSON.parse(execFileSync('python3',['-c',python],{input:JSON.stringify(second),encoding:'utf8',timeout:10000}));
 if(!reattach.attachedAndDetached)throw Error('actual reattach not confirmed');
 console.log(JSON.stringify({kind:'ACTUAL_PTY_TMUX_ATTACH',platform:process.platform,first:result,reattach,modelCalls:0}));
}finally{for(const s of (await ui.list()).sessions)if(s.status==='live'||s.status==='stale')await ui.close(s.id);if((await ui.list()).sessions.every(s=>s.status==='closed'))rmSync(root,{recursive:true});}
