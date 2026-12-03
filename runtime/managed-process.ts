import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, realpathSync, openSync, closeSync } from 'node:fs';
import { join, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { invariant } from './types.js';
import type { Store } from './store.js';
import {runPosixManaged} from './posix-managed.js';

export interface ManagedResult {token:string;pid:number;exitCode:number;reason:string;allExited:boolean;remaining:number;error?:string;stdout:string;stderr:string;directory:string;cpuMs?:number|null;peakJobCommittedBytes?:number|null;wallMs?:number|null;totalProcesses?:number|null}
export interface ManagedOptions {cwd:string;controlRoot:string;env?:NodeJS.ProcessEnv;stdin?:string;timeoutMs?:number;maxBytes?:number;signal?:AbortSignal;store?:Store;taskId?:string}
export function executablePath(name:string) {
  if(isAbsolute(name))return realpathSync(name);
  const result=spawnSync(process.platform==='win32'?'where.exe':'which',[name],{encoding:'utf8',windowsHide:true});
  const path=result.stdout?.trim().split(/\r?\n/).find(p=>process.platform!=='win32'||p.toLowerCase().endsWith('.exe'));
  invariant(path,'native executable not found');return realpathSync(path);
}
export async function runManaged(command:string,args:string[],options:ManagedOptions):Promise<ManagedResult> {
  if(process.platform!=='win32')return runPosixManaged(command,args,options);
  invariant((options.timeoutMs??30_000)>0&&(options.timeoutMs??30_000)<=1_800_000,'invalid execution deadline');
  mkdirSync(options.controlRoot,{recursive:true});
  const directory=mkdtempSync(join(realpathSync(options.controlRoot),'job-')),token=randomUUID();
  writeFileSync(join(directory,'.uah-owner'),token,{flag:'wx'});
  writeFileSync(join(directory,'stdin.txt'),options.stdin??'');
  const config={executable:executablePath(command),args,cwd:realpathSync(options.cwd),directory,ownerPid:process.pid,ownerStartMs:Math.round(Date.now()-process.uptime()*1000),timeoutMs:options.timeoutMs??30_000,maxBytes:options.maxBytes??1_048_576,token};
  invariant(config.executable.toLowerCase().endsWith('.exe'),'native exe required');
  const configPath=join(directory,'config.json');writeFileSync(configPath,JSON.stringify(config));
  if(options.store) {invariant(options.taskId,'taskId required');const t=options.store.task(options.taskId);options.store.own({id:token,task:t.id,lease:t.lease!,kind:'process',path:directory,identity:token});}
  const host=fileURLToPath(new URL('../native/UahJob.exe',import.meta.url));invariant(existsSync(host),'build Windows containment host first');
  const cancel=()=>writeFileSync(join(directory,'cancel'),'cancel');
  options.signal?.addEventListener('abort',cancel,{once:true});if(options.signal?.aborted)cancel();
  try {
    await new Promise<void>((done,reject)=>{
      // No pipe back to the owner: supervisor must survive abrupt owner termination.
      const logPath=join(directory,'host.log'),log=openSync(logPath,'a');
      const child=spawn(host,[configPath],{env:options.env??process.env,cwd:options.cwd,windowsHide:true,detached:true,stdio:['ignore',log,log]});closeSync(log);
      const watchdog=setTimeout(()=>{if(child.exitCode===null)child.kill();},config.timeoutMs+15_000);
      child.once('error',e=>{clearTimeout(watchdog);reject(e);});child.once('close',code=>{clearTimeout(watchdog);if(!existsSync(join(directory,'result.json')))reject(new Error(`containment host failed (${code}); owned resources require reconciliation`));else done();});
    });
    const metadata=JSON.parse(readFileSync(join(directory,'result.json'),'utf8').replace(/^\uFEFF/,''));
    invariant(metadata.token===token,'job result identity mismatch');
    invariant(typeof metadata.allExited==='boolean'&&Number.isInteger(metadata.remaining),'invalid job exit proof');
    if(options.store&&metadata.allExited===true&&metadata.remaining===0)options.store.releaseResource(token,token,'released');
    const read=(file:string)=>existsSync(join(directory,file))?readFileSync(join(directory,file),'utf8').slice(0,config.maxBytes):'';
    return {...metadata,stdout:read('stdout.txt'),stderr:read('stderr.txt'),directory};
  } finally {options.signal?.removeEventListener('abort',cancel);}
}
export function reconcileJobs(store:Store,controlRoot:string) {
  const root=realpathSync(controlRoot)+ (process.platform==='win32'?'\\':'/');let released=0;
  for(const r of store.resources().filter(r=>r.kind==='process'&&r.status==='owned')) {
    const path=realpathSync(r.path);invariant(path.startsWith(root),'resource outside control root');
    invariant(readFileSync(join(path,'.uah-owner'),'utf8')===r.identity,'resource marker mismatch');
    const file=join(path,'result.json');if(!existsSync(file))continue;
    const result=JSON.parse(readFileSync(file,'utf8').replace(/^\uFEFF/,''));
    if(result.token===r.identity&&result.allExited===true&&result.remaining===0){store.releaseResource(r.id,r.identity,'released');store.event(r.task,'job_reconciled',{resource:r.id});released++;}
  }
  return released;
}
