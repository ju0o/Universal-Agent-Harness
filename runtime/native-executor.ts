import {createHash} from 'node:crypto';
import {existsSync,mkdirSync,readFileSync,realpathSync,writeFileSync} from 'node:fs';
import {join,isAbsolute,relative,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {AccountManager,providerAccountArguments,type ExecutionAccount} from './accounts.js';
import {accounts,withAccountLock} from './environment-cli.js';
import {runManaged,executablePath} from './managed-process.js';
import {collectHandoff} from './agent-executor.js';
import {handoffSchema} from './handoff-schema.js';
import {Controller,markNativeExecutor} from './controller.js';
import {Store} from './store.js';
import {invariant,type Task,type Handoff,type Role,type RoleSelection,type ExecutionPlan,type Provider} from './types.js';
import {resolveExecutable} from './providers.js';

/** Real user-project execution: no synthetic marker, no separate test workspace. */
export interface NativeRunConfig {
  mode:'native';
  workspaces:Record<string,string>;
  controlRoot:string;
  slots?:number;
  waitForDecisionsMs?:number;
  roles?:Partial<Record<Role,RoleSelection>>;
  allowUnattended?:boolean;
  timeoutMs?:number;
  resumeSessions?:Record<string,string>;
  verifiers?:Record<string,{command:string;args?:string[]}>;
  tasks?:string[];
}
export interface ResolvedRole {
  provider:Exclude<Provider,'mock'>;
  account:string|null;
  model:string|null;
  allowUnattended:boolean;
  timeoutMs:number;
}
export function readPlan(task:Task):ExecutionPlan {
  if(!task.plan)return {};
  const parsed=JSON.parse(task.plan) as unknown;
  invariant(parsed&&typeof parsed==='object'&&!Array.isArray(parsed),'invalid stored execution plan');
  return parsed as ExecutionPlan;
}
export function resolveRole(task:Task,config:Pick<NativeRunConfig,'roles'|'allowUnattended'|'timeoutMs'>):ResolvedRole {
  const plan=readPlan(task),entry=config.roles?.[task.role]??plan.roles?.[task.role];
  const provider=(entry?.provider??task.provider) as Provider;
  invariant(provider!=='mock',`native executor does not run mock provider for role ${task.role}`);
  const account=entry?.account??null,model=entry?.model??null;
  invariant(account===null||/^[a-z0-9][a-z0-9_-]{0,63}$/.test(account),'invalid account selection');
  invariant(model===null||(typeof model==='string'&&model.length>0&&model.length<=200&&!/[\0\r\n]/.test(model)),'invalid model selection');
  const allowUnattended=config.allowUnattended===true||plan.allowUnattended===true;
  const timeoutMs=config.timeoutMs??plan.timeoutMs??300_000;
  invariant(Number.isInteger(timeoutMs)&&timeoutMs>=30_000&&timeoutMs<=1_800_000,'native timeout must be 30s..1800s');
  return {provider:provider as Exclude<Provider,'mock'>,account,model,allowUnattended,timeoutMs};
}
function inside(parent:string,child:string){const r=relative(parent,child);return r===''||(r!=='..'&&!r.startsWith('..'+sep)&&!isAbsolute(r));}
export function validateNativeWorkspace(workspace:string,controlRoot:string):string {
  const root=realpathSync(workspace);
  mkdirSync(controlRoot,{recursive:true});
  const control=realpathSync(controlRoot);
  invariant(!inside(root,control)&&!inside(control,root),'workspace and control state must not overlap');
  invariant(!existsSync(join(root,'.uah-test-workspace.json')),'native execution refuses synthetic test workspaces; use the isolated test contract');
  return root;
}
export function nativeExecutable(provider:Exclude<Provider,'mock'>):string {
  const name=resolveExecutable(provider);
  return executablePath(name);
}
export function nativeCall(role:Role,selection:ResolvedRole,prompt:string,schemaPath:string,workspace:string,resume:string|null,credentialArgs:readonly string[]=[]):{command:string;args:string[];stdin:string} {
  const {provider,model,allowUnattended}=selection;
  if(provider==='codex'){
    return {command:'codex',args:[...credentialArgs,'exec',...(resume?['resume',resume]:[]),'--json','--skip-git-repo-check','--sandbox',role==='builder'?'workspace-write':'read-only','-c','approval_policy="never"',...(model?['--model',model]:[]),'--output-schema',schemaPath,'-'],stdin:prompt};
  }
  if(provider==='claude'){
    const readOnly=['Read','Glob','Grep'],writer=['Read','Edit','Write','Bash','Glob','Grep'];
    const tools=role==='builder'||role==='evaluator'?writer:readOnly;
    return {command:'claude',args:[...(resume?['--resume',resume]:[]),'-p','--output-format','stream-json','--verbose','--json-schema',readFileSync(schemaPath,'utf8'),...(allowUnattended?['--dangerously-skip-permissions']:['--permission-mode','acceptEdits']),'--allowedTools',tools.join(','),...(model?['--model',model]:[])],stdin:prompt};
  }
  invariant(provider==='opencode','unsupported native provider');
  return {command:'opencode',args:['run','--format','json','--dir',workspace,...(model?['--model',model]:[]),...(resume?['--session',resume]:[]),prompt],stdin:''};
}
export function nativePrompt(task:Task):string {
  const contract:Handoff={taskId:task.id,lease:task.lease!,role:task.role,outcome:'pass',changedFiles:[],commits:[],checks:[],failure:null,nextAction:'continue',cost:null,session:null};
  return `${task.prompt}\n\nWork only inside the selected project. Report changed files relative to the project root. Return ONLY the JSON handoff with exact taskId/lease/role: ${JSON.stringify(contract)}. For a failing evaluator use outcome "fail", failure {code,reason,route}, and real check evidence.`;
}
export async function executeNativeTask(task:Task,config:NativeRunConfig,signal:AbortSignal,store?:Store,manager?:AccountManager):Promise<Handoff> {
  invariant(config.mode==='native','native mode required');
  const selection=resolveRole(task,config);
  const workspace=validateNativeWorkspace(config.workspaces[task.project],config.controlRoot);
  const auth=selection.account===null?undefined:manager??await accounts();
  const executionId='run-'+task.lease;
  const run=async(authManager?:AccountManager)=>{
    let binding:ExecutionAccount|undefined,env:NodeJS.ProcessEnv={...process.env};
    if(authManager){
      binding=await authManager.bindExecution({executionId,provider:selection.provider as 'codex'|'claude'|'opencode',profileId:selection.account!,project:task.project,role:task.role,...(config.resumeSessions?.[task.id]?{sessionId:config.resumeSessions[task.id]}:{})});
      env=await authManager.executionEnvironment(executionId);
    }
    const dir=join(config.controlRoot,'runs',executionId);mkdirSync(dir,{recursive:true,mode:0o700});
    const schema=join(dir,'handoff.schema.json');writeFileSync(schema,JSON.stringify(handoffSchema(task)),{mode:0o600});
    store?.event(task.id,'native_bound',{executionId,provider:selection.provider,model:selection.model,account:binding?.profileId??null,accountMode:binding?'profile':'inherited',workspace,host:process.platform,allowUnattended:selection.allowUnattended});
    const credentialArgs=binding?providerAccountArguments(selection.provider):[];
    // Independent verifier evidence is separate from the model's self-report.
    const spec=config.verifiers?.[task.project];
    let verification:{outcome:'pass'|'fail';checks:Handoff['checks']}|undefined;
    let prompt=nativePrompt(task);
    if(spec&&(task.role==='evaluator'||task.role==='finish')){
      invariant(typeof spec.command==='string'&&spec.command.trim()&&Array.isArray(spec.args??[])&&(spec.args??[]).every(a=>typeof a==='string'&&!/[\0\r\n]/.test(a)),'invalid verifier command/args');
      const verified=await runManaged(spec.command,spec.args??[],{cwd:workspace,controlRoot:join(config.controlRoot,'jobs'),env,timeoutMs:Math.min(selection.timeoutMs,1_800_000),maxBytes:1_048_576,signal,store,taskId:task.id});
      const outcome=verified.reason==='exit'&&verified.exitCode===0?'pass':'fail';
      verification={outcome,checks:[{command:[spec.command,...(spec.args??[])].join(' '),result:outcome==='pass'?'PASS':'FAIL',artifact:join(verified.directory,'stdout.txt')}]};
      writeFileSync(join(dir,'verifier.json'),JSON.stringify({command:spec.command,args:spec.args??[],code:verified.exitCode,reason:verified.reason,allExited:verified.allExited,remaining:verified.remaining,outcome,process:verified.token},null,2),{mode:0o600});
      store?.event(task.id,'native_verifier',{outcome,code:verified.exitCode,reason:verified.reason,command:spec.command,args:spec.args??[],allExited:verified.allExited,remaining:verified.remaining});
      invariant(verified.allExited&&verified.remaining===0,'verifier cleanup not proven; resources preserved for reconciliation');
      prompt+=`\n\nController ran the project verifier (independent evidence): exit=${String(verified.exitCode)}, outcome=${outcome}. Use outcome ${outcome}; if fail use failure {"code":"VERIFIER_FAILED","reason":"project verifier failed","route":"builder"}.`;
    }
    const call=nativeCall(task.role,selection,prompt,schema,workspace,binding?.resumeSessionId??config.resumeSessions?.[task.id]??null,credentialArgs);
    const result=await runManaged(call.command,call.args,{cwd:workspace,controlRoot:join(config.controlRoot,'jobs'),env,stdin:call.stdin,timeoutMs:selection.timeoutMs,maxBytes:2_097_152,signal,store,taskId:task.id});
    const receipt={executionId,task:task.id,provider:selection.provider,account:binding?.profileId??null,accountMode:binding?'profile':'inherited',model:binding?.model??selection.model,workspace,code:result.exitCode,reason:result.reason,allExited:result.allExited,remaining:result.remaining,wallMs:result.wallMs??null,process:result.token};
    writeFileSync(join(dir,'receipt.json'),JSON.stringify(receipt,null,2),{mode:0o600});
    store?.event(task.id,'native_process',receipt);
    if(!result.allExited||result.remaining!==0)invariant(false,'native process cleanup not proven; resources preserved for reconciliation');
    invariant(result.reason==='exit','native provider did not exit');
    invariant(result.exitCode===0,`native provider exit ${String(result.exitCode)}`);
    const handoff=collectHandoff(selection.provider,task,result.stdout);
    if(verification){
      handoff.outcome=verification.outcome;
      handoff.checks=verification.checks;
      handoff.failure=verification.outcome==='fail'?{code:'VERIFIER_FAILED',reason:'project verifier failed',route:'builder'}:null;
    }
    if(handoff.session&&authManager)await authManager.bindSession(executionId,handoff.session);
    return handoff;
  };
  return auth&&selection.account!==null?withAccountLock(selection.account,()=>run(auth)):run(auth);
}
export async function runNative(store:Store,config:NativeRunConfig,manager?:AccountManager):Promise<Task[]> {
  invariant(config.mode==='native','explicit native mode required');
  invariant(config.slots===undefined||(Number.isInteger(config.slots)&&config.slots>0&&config.slots<=4),'slots must be 1..4');
  invariant(config.tasks===undefined||(Array.isArray(config.tasks)&&config.tasks.length>0&&config.tasks.every(t=>typeof t==='string'&&t.length>0)),'invalid task scope');
  invariant(Object.keys(config.workspaces).length>0,'at least one explicit project workspace required');
  for(const [id,root] of Object.entries(config.workspaces))invariant(store.projects().some(p=>p.id===id&&realpathSync(p.root)===realpathSync(root)),'project root mismatch');
  for(const project of Object.keys(config.workspaces))validateNativeWorkspace(config.workspaces[project],config.controlRoot);
  for(const [project,spec] of Object.entries(config.verifiers??{})) {
    invariant(project in config.workspaces,'verifier project must be explicit');
    invariant(spec&&typeof spec.command==='string'&&spec.command.trim().length>0,'invalid verifier command');
    invariant(spec.args===undefined||(Array.isArray(spec.args)&&spec.args.every(a=>typeof a==='string'&&!/[\0\r\n]/.test(a))),'invalid verifier args');
  }
  const execute=markNativeExecutor(async(task:Task,signal:AbortSignal)=>executeNativeTask(task,config,signal,store,manager));
  const auth=await accounts();
  for(const entry of [...Object.values(config.roles??{}),...store.tasks().map(t=>readPlan(t).roles).flatMap(r=>Object.values(r??{}))] as RoleSelection[]) {
    if(!entry.account)continue;
    const profiles=await auth.list();
    invariant(profiles.some(p=>p.id===entry.account&&p.provider===entry.provider),`account ${entry.account} is not registered for ${entry.provider}`);
  }
  const controller=new Controller(store,execute,config.slots??1,{waitForDecisionsMs:config.waitForDecisionsMs,onlyTaskIds:config.tasks,isolatedProviders:['codex','claude','opencode'],contextRoot:fileURLToPath(new URL('../../',import.meta.url)),contextItems:[{scope:'global',path:'rules/common.md'},...(['planner','builder','evaluator','finish','pm'] as const).map(role=>({scope:'role' as const,role,path:`agents/${role}.md`}))]});
  const stop=()=>controller.stop(true);process.once('SIGINT',stop);process.once('SIGTERM',stop);
  try{return await controller.run();}finally{process.removeListener('SIGINT',stop);process.removeListener('SIGTERM',stop);}
}
/** Read-only availability inventory for the Manager; never starts a provider. */
export function nativeInventory(workspaces:Record<string,string>){
  const providers=(['claude','codex','opencode'] as const).map(provider=>{try{return {provider,executable:nativeExecutable(provider),available:true};}catch(error){return {provider,executable:null,available:false,error:String((error as Error).message??error)};}});
  const projects=Object.entries(workspaces).map(([id,workspace])=>{try{return {id,workspace,realpath:realpathSync(workspace),available:true};}catch(error){return {id,workspace,realpath:null,available:false,error:String((error as Error).message??error)};}});
  return {platform:process.platform,posix:process.platform!=='win32',providers,projects};
}
export function planDigest(plan:ExecutionPlan):string{return createHash('sha256').update(JSON.stringify(plan)).digest('hex');}
