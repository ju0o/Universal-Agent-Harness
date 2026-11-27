import {spawn} from 'node:child_process';
import {readFileSync,writeFileSync,readdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {ProcessRunner} from '../dist/runtime/process.js';
import {validateHandoff} from '../dist/runtime/types.js';
const runner=new ProcessRunner(),sshOptions=['-T','-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o','ConnectTimeout=8'];
const quote=s=>"'"+s.replaceAll("'","'\\''")+"'";
const setupCode="import sys,json,tempfile,pathlib,base64; d=json.load(sys.stdin); r=pathlib.Path(tempfile.mkdtemp(prefix='uah-stabilization-')); (r/'.uah-owner').write_text(d['token']); [(r/p).write_bytes(base64.b64decode(v)) for p,v in d['files'].items()]; print(json.dumps({'root':str(r),'token':d['token']}))";
const files=Object.fromEntries(readdirSync('dist/runtime').filter(x=>x.endsWith('.js')).map(x=>[x,readFileSync(join('dist/runtime',x)).toString('base64')]));files['package.json']=Buffer.from('{"type":"module"}').toString('base64');files['remote-supervisor.mjs']=readFileSync('runtime/remote-supervisor.mjs').toString('base64');
const results=await Promise.all([['asus','/usr/bin/node'],['mac','/Users/codeit/.local/bin/node']].map(async([host,node])=>{
 const token=randomUUID(),evidence={host,kind:'ACTUAL_SSH_AND_OS_WITH_MOCK_PROVIDER',status:'FAIL',token};let remote;
 const ssh=async(command,stdin)=>{const r=await runner.run('ssh',[...sshOptions,host,command],{cwd:resolve('.'),stdin,timeoutMs:20000,maxBytes:262144});if(r.code!==0||r.timedOut)throw Error(`SSH ${host} exit ${r.code}: ${r.stderr.slice(0,200)}`);return r.stdout;};
 try{
  remote=JSON.parse(await ssh('python3 -c '+quote(setupCode),JSON.stringify({token,files})));if(!/^\/(tmp|var|private\/var)\/.*uah-stabilization-[\w-]+$/.test(remote.root)||remote.token!==token)throw Error('Unexpected remote ownership path');
  evidence.root=remote.root;evidence.nodeVersion=(await ssh(quote(node)+' --version')).trim();
  const task={id:'remote-'+host,project:'remote-fixture',issue:'mock:remote-'+host,prompt:'transport fixture',provider:'mock',role:'planner',lease:randomUUID(),state:'running'};
  const normal=JSON.parse(await ssh(quote(node)+' '+quote(remote.root+'/worker.js'),JSON.stringify({version:1,task})));validateHandoff(normal.result);if(normal.result.lease!==task.lease)throw Error('Worker fence mismatch');evidence.normalWorker=true;
  const connection=spawn('ssh',[...sshOptions,host,quote(node)+' '+quote(remote.root+'/remote-supervisor.mjs')+' '+quote(remote.root)+' '+quote(token)],{windowsHide:true,stdio:'pipe'});let output='';connection.stdout.on('data',b=>output+=b);connection.stderr.resume();connection.stdin.on('error',()=>{});
  const exited=new Promise(resolve=>connection.once('close',resolve));
  const waitStart=Date.now();while(!output.includes('"ready":true')&&Date.now()-waitStart<8000&&connection.exitCode===null)await delay(100);
  if(!output.includes('"ready":true')){connection.kill();await exited;throw Error('Remote probe did not start');}
  connection.kill();await exited; // This owned SSH client only; no network interfaces or shared connections touched.
  let proof;
  const inspect="import pathlib,json,sys; r=pathlib.Path(sys.argv[1]); assert (r/'.uah-owner').read_text()==sys.argv[2]; p=r/'exit-proof.json'; print(p.read_text() if p.exists() else '{}')";
  for(let n=0;n<12;n++){await delay(1000);proof=JSON.parse(await ssh('python3 -c '+quote(inspect)+' '+quote(remote.root)+' '+quote(token)));if(proof.token===token)break;}
  evidence.disconnect=proof;if(proof.token!==token||!proof.allExited)throw Error('Remote cleanup not proven');
  const freshTask={...task,lease:randomUUID()};const recovery=JSON.parse(await ssh(quote(node)+' '+quote(remote.root+'/worker.js'),JSON.stringify({version:1,task:freshTask})));validateHandoff(recovery.result);evidence.reconnectedWorker=recovery.result.lease===freshTask.lease;
  const cleanup="import pathlib,sys,shutil; r=pathlib.Path(sys.argv[1]).resolve(); assert r.name.startswith('uah-stabilization-') and (r/'.uah-owner').read_text()==sys.argv[2]; assert not (r/'.git').exists(); shutil.rmtree(r); print('REMOVED' if not r.exists() else 'REMAINS')";
  evidence.temporaryFilesRemoved=(await ssh('python3 -c '+quote(cleanup)+' '+quote(remote.root)+' '+quote(token))).trim()==='REMOVED';evidence.worktreesCreated=0;evidence.status=evidence.reconnectedWorker&&evidence.temporaryFilesRemoved?'PASS':'FAIL';
 }catch(e){evidence.error=String(e);evidence.remainingOwnedDirectory=remote?.root??null;}
 return evidence;
}));
writeFileSync('docs/stabilization/evidence/remote-workers.json',JSON.stringify({at:new Date().toISOString(),results,limitations:['Transport uses existing SSH aliases without configuration changes','Actual protocol/process lifecycle; provider response is MOCK','No network interface disruption; the task-owned SSH client was terminated','POSIX process-group probe does not claim containment of malicious detached descendants']},null,2));console.log(JSON.stringify(results,null,2));
if(results.some(x=>x.status!=='PASS'))process.exitCode=1;
