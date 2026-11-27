import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
import {TmuxSessionManager} from '../dist/runtime/tmux.js';
import {tmuxStateRoot} from '../dist/runtime/environment-cli.js';
const [requestFile,entry,out]=process.argv.slice(2),r=JSON.parse(readFileSync(requestFile));
const created=JSON.parse(execFileSync(process.execPath,[entry,'--db',r.db,'panel','--no-attach'],{encoding:'utf8',timeout:30000})),ui=new TmuxSessionManager({stateRoot:tmuxStateRoot()});
const python=`import os,pty,sys,json,time,select,fcntl,termios,struct,signal
p=json.load(sys.stdin);pid,fd=pty.fork()
if pid==0:
 fcntl.ioctl(0,termios.TIOCSWINSZ,struct.pack('HHHH',35,120,0,0));os.environ['TERM']='xterm-256color';os.environ.pop('TMUX',None);os.environ.pop('TMUX_PANE',None);os.execvp(p[0],p)
data=b'';sent=False;status=None
try:
 start=time.monotonic()
 while time.monotonic()-start<10:
  if select.select([fd],[],[],.1)[0]:
   try:data+=os.read(fd,65536)
   except OSError:pass
  if not sent and b'UAH /' in data and time.monotonic()-start>1:os.write(fd,b'\\x02d');sent=True
  got,status=os.waitpid(pid,os.WNOHANG)
  if got:break
 else:os.kill(pid,signal.SIGTERM);os.waitpid(pid,0);print(json.dumps({'cliAttached':sent,'exit':None,'terminalBytes':len(data),'diagnostic':data.decode(errors='replace')[-4000:]}));sys.exit(0)
 print(json.dumps({'cliAttached':sent,'exit':os.waitstatus_to_exitcode(status),'terminalBytes':len(data)}))
finally:os.close(fd)
`;
try{const proof=JSON.parse(execFileSync('python3',['-c',python],{input:JSON.stringify([process.execPath,entry,'attach',created.session]),encoding:'utf8',timeout:15000}));if(!proof.cliAttached||proof.exit!==0){writeFileSync(resolve(out),JSON.stringify({kind:'ACTUAL_PUBLIC_PANEL_AND_ATTACH_COMMANDS',status:'FAIL',...proof},null,2));throw Error('CLI attach failed; bounded diagnostic saved');}const before=(await ui.list()).sessions.find(s=>s.id===created.session);if(before?.status!=='live')throw Error('detach stopped session');await ui.close(created.session);const after=(await ui.list()).sessions.find(s=>s.id===created.session);const e={kind:'ACTUAL_PUBLIC_PANEL_AND_ATTACH_COMMANDS',status:after?.status==='closed'?'PASS':'FAIL',...proof,registryShared:created.stateRoot===tmuxStateRoot(),closed:true,serverSocketRemains:existsSync(ui.socketPath),modelCalls:0};writeFileSync(resolve(out),JSON.stringify(e,null,2));console.log(JSON.stringify(e));}finally{const s=(await ui.list()).sessions.find(s=>s.id===created.session);if(s&&s.status!=='closed')await ui.close(s.id);}
