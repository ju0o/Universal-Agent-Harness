import { resolve, dirname } from 'node:path';
import { mkdirSync, readFileSync, mkdtempSync, existsSync } from 'node:fs';
import { Store } from './store.js';
import { Controller, mockExecutor } from './controller.js';
import { invariant } from './types.js';
import { ProcessRunner } from './process.js';
import { GitHubOutbox, GhTransport, statusSync, type GitHubPolicy, type CardBinding } from './github.js';
import { processExecutor, sshCommand } from './transport.js';
import { fileURLToPath } from 'node:url';
import { resolveExecutable } from './providers.js';
import { reconcileJobs } from './managed-process.js';
import {workers,projectOverview,projectTree,workerLogs} from './inspection.js';
import {runIsolated} from './isolated-run.js';
import {deliveryStatus} from './delivery.js';
import {environmentCommand,environmentRoot} from './environment-cli.js';
import {runProfiles} from './profile-executor.js';
import {setTimeout as delay} from 'node:timers/promises';
import {runHosts,reconcileRemote,remoteLogs} from './remote-run.js';
import {randomUUID} from 'node:crypto';
import {TmuxSessionManager} from './tmux.js';
import {withGitHubProfile} from './profile-github.js';

const args=process.argv.slice(2);
let explicitDb:string|undefined;
if(args[0]==='--db'){args.shift();const file=args.shift();invariant(file,'--db needs an existing Controller database');explicitDb=resolve(file);invariant(existsSync(explicitDb),'Controller database does not exist; no empty database created');}
const command=args.shift()??'help';
const print=(x:unknown)=>process.stdout.write(JSON.stringify(x,null,2)+'\n');
const need=(n:number)=>invariant(args.length>=n,'missing arguments; run help');
async function main() {
  if(await environmentCommand(command,args,print))return;
  if(command==='help') {console.log(`Universal Agent Harness (isolated review build)
Usage: harness [--db EXISTING_CONTROLLER_DB] <command> [...arguments]
  accounts [list|add|select|model|default|check|login] ...  host-local profiles
  start <config.json>              real POSIX agents in owned synthetic test workspaces
  run-hosts <config.json>          central leases, host slots, remote execution receipts
  remote-reconcile <config.json>   read cleanup proof; never applies expired results
  remote-logs <config.json> <run>  read bounded logs from the registered worker host
  hosts [add FILE|check]           registered local/SSH hosts and resources
  tmux [create FILE|close ID]      dedicated owned terminal sessions
  attach <uah-session-id>         foreground terminal or read-only log view
  shell <project>                 create an isolated interactive project terminal
  task <project> <provider> <goal> enqueue an explicit natural-language local task
  watch [seconds]                 bounded status view (1..300; default 30)
  stop <task>                     cancel this task; Controller aborts its owned worker
  agents|inbox|open               aliases for workers|decisions|board
Set UAH_STATE to a dedicated LOCAL directory; default .harness. Never share SQLite over a network.
  project-add <id> <root> [slots] [priority] [board-url]
  task-add <JSON-file>             structured task + dependencies + budget
  run [github-config.json]         drain ready mock tasks; optional allowed board synchronization
  run-isolated <config.json>       explicit Windows Claude subscription test + owned verifier
  run-ssh <worker-config.json>     mock worker protocol over explicitly configured SSH endpoint
  github-sync <config.json>        reconcile durable outbox for allowlisted test targets
  status [project]                states plus pending human decisions
  projects                        overview with active/waiting counts
  delivery [task]                 implementation/verification distinct from merge/deployment
  workers [project] [query]        executions, roles, sessions and owned processes
  tree <project>                  Controller/task/execution relationships
  session <query>                 search sessions and print safe log access
  worker-logs <execution> [lines]  latest scoped provider output (1..200 lines)
  sessions [project]              task/provider/session/role
  logs [task]                     durable event log
  board <project>                 print configured GitHub Projects URL
  pause|resume|cancel <task>       user control separate from verification
  project-pause|project-resume <project>
  decisions                      pending Korean decision requests
  decide <id> <choice> <actor>    record a human choice; never raises budgets
  recover                        quarantine expired leases; never blind retry
  recover-jobs <control-root>     reconcile durable owned process exit proofs
  cleanup <task>                 finish only when owned resources are reconciled
  doctor                         read-only installed CLI versions
  demo                           NEW isolated mock project, QA failure + automatic relay
Ctrl+C cancels owned workers for start/run-hosts; mock run drains. No global installation/service.
Default run remains mock. run-isolated requires an explicit test profile.
Transport success and AI success are separate; see the current evidence report.
Native session resume uses explicit resumeSessions and the original account; task resume only changes scheduling.`);return;}
  if(command==='doctor') {
    const runner=new ProcessRunner();
    print(await Promise.all(['node','git','gh','codex','claude','opencode'].map(async p=>{try {const r=await runner.run(resolveExecutable(p),['--version'],{cwd:process.cwd(),timeoutMs:10_000});return {provider:p,code:r.code,version:r.stdout.trim(),timedOut:r.timedOut};}catch(e){return {provider:p,error:String(e),hint:p==='opencode'?'Windows npm shim requires native .exe path':undefined};}})));return;
  }
  const state=explicitDb?dirname(explicitDb):resolve(process.env.UAH_STATE??(process.env.UAH_HOME?resolve(environmentRoot(),'state'):'.harness'));mkdirSync(state,{recursive:true});
  const store=new Store(explicitDb??resolve(state,'state.db'));
  try {
    if(command==='project-add') {need(2);store.project(args[0],args[1],Number(args[2]??1),Number(args[3]??0),args[4]);print({registered:args[0]});}
    else if(command==='task'){need(3);const id='task-'+randomUUID();store.add({id,project:args[0],issue:'mock:local/'+id,provider:args[1] as import('./types.js').Provider,prompt:args.slice(2).join(' ')});print({id,execution:'queued; start explicitly',githubIssueCreated:false});}
    else if(command==='shell'){need(1);invariant(process.platform!=='win32','project shell runs in Linux/macOS');const project=store.projects().find(p=>p.id===args[0]);invariant(project,'unknown project');const ui=new TmuxSessionManager({stateRoot:state}),id='uah-'+randomUUID().slice(0,8);print(await ui.create({id,project:project.id,executionId:id,role:'interactive-shell',provider:'shell',account:'select-per-execution',host:ui.host,cwd:project.root,mode:'interactive',command:'/bin/bash',args:['--noprofile','--norc']}));print({next:['harness','attach',id],modelStarted:false});}
    else if(command==='task-add') {need(1);store.add(JSON.parse(readFileSync(args[0],'utf8')));print({added:true});}
    else if(command==='status') print({projects:store.projects(),tasks:store.tasks(args[0]),needsHuman:store.decisions()});
    else if(command==='watch'){const seconds=Number(args[0]??30);invariant(Number.isFinite(seconds)&&seconds>=1&&seconds<=300,'watch duration must be 1..300 seconds');let stopped=false;const stop=()=>{stopped=true;};process.once('SIGINT',stop);try{const end=Date.now()+seconds*1000;while(!stopped&&Date.now()<end){print({at:new Date().toISOString(),projects:projectOverview(store),workers:workers(store),needsHuman:store.decisions()});await delay(1000);}}finally{process.removeListener('SIGINT',stop);}}
    else if(command==='projects')print(projectOverview(store));
    else if(command==='delivery')print(args[0]?deliveryStatus(store,args[0]):store.tasks().map(t=>deliveryStatus(store,t.id)));
    else if(command==='workers'||command==='agents')print(workers(store,args[0],args[1]));
    else if(command==='tree'){need(1);print(projectTree(store,args[0]));}
    else if(command==='session'){need(1);print(workers(store,undefined,args[0]));}
    else if(command==='worker-logs'){need(1);print(workerLogs(store,args[0],Number(args[1]??20)));}
    else if(command==='run-isolated'){need(1);print(await runIsolated(store,JSON.parse(readFileSync(args[0],'utf8'))));}
    else if(command==='start'){need(1);print(await runProfiles(store,JSON.parse(readFileSync(args[0],'utf8'))));}
    else if(command==='run-hosts'){need(1);print(await runHosts(store,JSON.parse(readFileSync(args[0],'utf8'))));}
    else if(command==='remote-reconcile'){need(1);print(await reconcileRemote(store,JSON.parse(readFileSync(args[0],'utf8'))));}
    else if(command==='remote-logs'){need(2);print(await remoteLogs(JSON.parse(readFileSync(args[0],'utf8')),args[1]));}
    else if(command==='sessions') print(store.tasks(args[0]).map(({id,provider,session,role,state})=>({id,provider,session,role,state})));
    else if(command==='logs')print(store.logs(args[0]));
    else if(command==='board'||command==='open') {need(1);const p=store.projects().find(p=>p.id===args[0]);invariant(p?.board,'no board configured');print({url:p.board});}
    else if(['pause','resume','cancel'].includes(command)) {need(1);store.control(args[0],command as 'pause'|'resume'|'cancel');print(store.task(args[0]));}
    else if(command==='stop'){need(1);store.control(args[0],'cancel');print(store.task(args[0]));}
    else if(command==='project-pause'||command==='project-resume') {need(1);store.pauseProject(args[0],command==='project-pause');print(store.projects());}
    else if(command==='decisions'||command==='inbox')print(store.decisions());
    else if(command==='decide') {need(3);store.decide(args[0],args[1],args[2]);print({recorded:true});}
    else if(command==='recover')print({quarantined:store.recover(),resources:store.resources()});
    else if(command==='recover-jobs') {need(1);print({released:reconcileJobs(store,resolve(args[0])),resources:store.resources()});}
    else if(command==='cleanup') {need(1);store.finishCleanup(args[0]);print(store.task(args[0]));}
    else if(command==='github-sync') {need(1);const config=JSON.parse(readFileSync(args[0],'utf8')) as {policy:GitHubPolicy;account?:string};invariant(!process.env.UAH_HOME||config.account,'new CLI environment requires an explicit GitHub account profile');if(config.account)await withGitHubProfile(config.account,config.policy,transport=>new GitHubOutbox(store,config.policy,transport).flush());else await new GitHubOutbox(store,config.policy,new GhTransport(config.policy)).flush();print(store.db.prepare('SELECT id,state,error FROM outbox').all());}
    else if(command==='run'||command==='demo'||command==='run-ssh') {
      if(command==='demo') {const id='demo-'+Date.now();const root=mkdtempSync(resolve(state,'demo-'));store.project(id,root,2);for(let i=1;i<=3;i++)store.add({id:id+'-'+i,project:id,issue:'mock:'+id+'/'+i,prompt:'isolated mock relay',dependencies:i===3?[id+'-1']:[]});}
      let box:GitHubOutbox|undefined, sync:((task:import('./types.js').Task)=>void)|undefined;
      if(command==='run'&&args[0]) {invariant(!process.env.UAH_HOME,'new CLI environment: use start/run-hosts or github-sync with an explicit GitHub profile');const config=JSON.parse(readFileSync(args[0],'utf8')) as {policy:GitHubPolicy;bindings:Record<string,CardBinding>};box=new GitHubOutbox(store,config.policy,new GhTransport(config.policy));sync=statusSync(box,config.bindings);}
      let execute=mockExecutor({failOnce:command==='demo'});
      if(command==='run-ssh') {need(1);const config=JSON.parse(readFileSync(args[0],'utf8'));const remote=sshCommand(config.endpoint,config.allowlist);execute=processExecutor(new ProcessRunner(),remote.command,remote.args,process.cwd(),state);}
      const c=new Controller(store,execute,4,{contextRoot:fileURLToPath(new URL('../../',import.meta.url)),contextItems:[{scope:'global',path:'rules/common.md'},...(['planner','builder','evaluator','finish','pm'] as const).map(role=>({scope:'role' as const,role,path:`agents/${role}.md`})),{scope:'role',role:'evaluator',path:'skills/verify/SKILL.md'}],onState:sync});const stop=()=>c.stop();process.once('SIGINT',stop);process.once('SIGTERM',stop);
      try {print(await c.run());if(box)await box.flush();}finally {process.removeListener('SIGINT',stop);process.removeListener('SIGTERM',stop);}
    } else throw new Error('unknown command; run help');
  } finally {store.close();}
}
main().catch(e=>{process.stderr.write(String(e)+'\n');process.exitCode=1;});
