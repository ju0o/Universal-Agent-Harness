import {DatabaseSync} from 'node:sqlite';
import {existsSync,lstatSync,realpathSync} from 'node:fs';
import {performance} from 'node:perf_hooks';
import {invariant,type Project,type Task,type Resource,type Handoff} from './types.js';
import {successRole,failureRoles} from './workflow.js';

export function safeText(value:unknown,max=240):string {
 return String(value??'unknown').replace(/[\x00-\x1f\x7f-\x9f]/g,' ').replace(/(?:sk-(?:proj|ant)-[\w-]{15,}|gh[pousr]_[\w]{20,}|github_pat_[\w]{20,}|Bearer\s+[^\s]+)/g,'[REDACTED]').slice(0,max);
}
interface Event {id:number;task:string|null;type:string;data:Record<string,unknown>;at:number}
export interface RunView {id:string;task:string;project:string;controller:string;role:string;provider:string;account:string;model:string;host:string;state:string;outcome:string|null;session:string|null;assignedAt:number;eventId:number;enteredAt:number|null;finishedAt:number|null;lastEvent:string;previousId:string|null;parentRunId:string|null}
export interface RelayView {task:string;issue:string;runId:string;from:string;toRole:string;toRun:string|null;sentAt:number|null;controllerAck:boolean;recipientAck:'executor-entered'|'not-observed';nextStarted:boolean;outcome:string;failure:string|null;summary:string;attempt:number;route:'direct'|'via-pm'|'waiting-human'|'finished';commits:string[]}
export interface InspectorSnapshot {at:number;file:string;projects:Project[];tasks:Task[];dependencies:{task:string;dependency:string}[];runs:RunView[];relays:RelayView[];resources:Resource[];decisions:{id:string;task:string;problem:string;options:string[]}[];events:Event[];controller:{owner:string;expires:number}|null;truncated:boolean;queryMs:number}
function parse(raw:unknown):Record<string,unknown>{try{const o=JSON.parse(String(raw));return o&&typeof o==='object'&&!Array.isArray(o)?o:{};}catch{return {};}}

/** No Store constructor, DDL, scheduler, filesystem discovery or provider subprocess. */
export function inspectDatabase(file:string,now=Date.now()):InspectorSnapshot {
 invariant(existsSync(file)&&lstatSync(file).isFile()&&!lstatSync(file).isSymbolicLink(),'existing regular Controller DB required');
 const began=performance.now(),db=new DatabaseSync(realpathSync(file),{readOnly:true});
 try{
  db.exec('PRAGMA query_only=ON; PRAGMA busy_timeout=200; BEGIN');
  const projects=db.prepare('SELECT * FROM projects ORDER BY priority DESC,id LIMIT 1001').all() as unknown as Project[];
  const tasks=db.prepare('SELECT id,project,issue,role,state,provider,attempt,max_attempts,failures,last_failure,budget,spent,reserve,lease,owner,expires,control,session FROM tasks ORDER BY id LIMIT 1001').all() as unknown as Task[];
  const dependencies=db.prepare('SELECT * FROM dependencies LIMIT 4001').all() as unknown as InspectorSnapshot['dependencies'];
  const rawEvents=db.prepare('SELECT id,task,type,substr(data,1,16384) data,at FROM events ORDER BY id DESC LIMIT 2001').all();
  const events=rawEvents.reverse().map(r=>({id:Number(r.id),task:r.task===null?null:String(r.task),type:String(r.type),data:parse(r.data),at:Number(r.at)}));
  const results=db.prepare('SELECT lease,task,substr(payload,1,65536) payload,acknowledged FROM results ORDER BY rowid DESC LIMIT 1001').all();
  const resources=db.prepare('SELECT * FROM resources LIMIT 4001').all() as unknown as Resource[];
  const decisions=db.prepare('SELECT id,task,substr(payload,1,16384) payload FROM decisions WHERE answer IS NULL LIMIT 1001').all().map(r=>{const p=parse(r.payload);return {id:String(r.id),task:String(r.task),problem:safeText(p.problem),options:Array.isArray(p.options)?p.options.map(v=>safeText(v)):[]};});
  const controller=(db.prepare('SELECT owner,expires FROM controller WHERE id=1').get()??null) as InspectorSnapshot['controller'];
  db.exec('COMMIT');
  const taskMap=new Map(tasks.map(t=>[t.id,t])),resultMap=new Map(results.map(r=>[String(r.lease),{handoff:parse(r.payload) as unknown as Handoff,ack:Number(r.acknowledged)===1}]));
  const previous=new Map<string,string>(),latest=events.slice().reverse();
  const runs:RunView[]=events.filter(e=>e.type==='assigned').flatMap(e=>{
   const t=taskMap.get(e.task??''),id=e.data.lease;if(!t||typeof id!=='string')return [];
   const meta=latest.find(x=>['profile_bound','remote_assigned'].includes(x.type)&&x.data.executionId==='run-'+id)?.data;
   const result=resultMap.get(id),stored=events.find(x=>x.type==='result_stored'&&x.data.lease===id);
   const entered=events.find(x=>x.type==='executor_entered'&&x.data.lease===id);
   const current=t.lease===id,nextEventId=events.find(n=>n.task===t.id&&n.type==='assigned'&&n.id>e.id)?.id??Infinity;
   const last=latest.find(x=>x.task===t.id&&x.id>=e.id&&(current||x.id<nextEventId));
   const unknown=current&&(t.state==='recovering'||(t.expires!==null&&t.expires<=now)||!controller||controller.expires<=now);
   const state=result?(result.handoff.outcome==='fail'?'failed':result.handoff.outcome==='human'?'waiting_human':'completed'):unknown?'connection_unknown':current?t.state:'unconfirmed';
   const row:RunView={id,task:t.id,project:t.project,controller:String(e.data.owner??'unknown'),role:String(e.data.role??'unknown'),provider:t.provider,account:String(meta?.profile??'unknown'),model:String(meta?.model??'unknown'),host:String(meta?.host??'local-unverified'),state,outcome:result?.handoff.outcome??null,session:result?.handoff.session??null,assignedAt:e.at,eventId:e.id,enteredAt:entered?.at??null,finishedAt:stored?.at??null,lastEvent:last?.type??e.type,previousId:previous.get(t.id)??null,parentRunId:null};
   previous.set(t.id,id);return [row];
  });
  const relays:RelayView[]=runs.flatMap(run=>{
   const result=resultMap.get(run.id);if(!result)return [];const h=result.handoff,t=taskMap.get(run.task)!;
   const next=runs.find(r=>r.task===run.task&&r.eventId>run.eventId),cleanup=events.find(e=>e.task===run.task&&e.type==='cleanup_complete'&&e.id>run.eventId&&(!next||e.id<next.eventId));
   const toRole=String(cleanup?.data.role??(h.outcome==='fail'?h.failure?.route:h.outcome==='pass'?successRole[h.role]:'waiting-human')??'unknown');
   const route=h.outcome==='human'?'waiting-human':cleanup?.data.state==='done'?'finished':h.role==='pm'||toRole==='pm'?'via-pm':'direct';
   return [{task:run.task,issue:t.issue,runId:run.id,from:run.role,toRole,toRun:next?.id??null,sentAt:run.finishedAt,controllerAck:result.ack,recipientAck:next?.enteredAt!==null&&next?.enteredAt!==undefined?'executor-entered':'not-observed',nextStarted:!!next?.enteredAt,outcome:h.outcome,failure:h.failure?safeText(h.failure.code+': '+h.failure.reason):null,summary:safeText(h.nextAction),attempt:runs.filter(r=>r.task===run.task&&r.eventId<=run.eventId).length,route,commits:Array.isArray(h.commits)?h.commits:[]}];
  });
  // Consumers need sequence/time/type, not arbitrary task prompts or provider payloads.
  const publicEvents=events.map(e=>({...e,data:{}}));
  return {at:now,file:realpathSync(file),projects,tasks,dependencies,runs,relays,resources,decisions,events:publicEvents,controller,truncated:projects.length>1000||tasks.length>1000||events.length>2000||results.length>1000||resources.length>4000||dependencies.length>4000||decisions.length>1000,queryMs:performance.now()-began};
 }finally{db.close();}
}
export type GraphKind='hierarchy'|'dependency'|'workflow';
export type GraphMode='planned'|'live'|'history';
export function graphView(s:InspectorSnapshot,kind:GraphKind,mode:GraphMode,project?:string,taskId?:string){
 invariant(['hierarchy','dependency','workflow'].includes(kind)&&['planned','live','history'].includes(mode),'unknown graph kind or mode');
 const tasks=s.tasks.filter(t=>(!project||t.project===project)&&(!taskId||t.id===taskId||t.issue===taskId)),ids=new Set(tasks.map(t=>t.id));
 const runs=s.runs.filter(r=>ids.has(r.task)),nodes:{id:string;label:string;state:string}[]=[],edges:{from:string;to:string;relation:string}[]=[];
 if(kind==='dependency'){
  for(const t of tasks)nodes.push({id:t.id,label:t.id,state:t.state});
  for(const d of s.dependencies.filter(d=>ids.has(d.task))){if(!nodes.some(n=>n.id===d.dependency)){const t=s.tasks.find(t=>t.id===d.dependency);nodes.push({id:d.dependency,label:d.dependency,state:t?.state??'unknown'});}edges.push({from:d.dependency,to:d.task,relation:'requires done'});}
 }else if(kind==='hierarchy'){
  for(const t of tasks)nodes.push({id:'task:'+t.id,label:t.id,state:t.state});
  for(const r of runs){const owner='controller:'+r.controller;if(!nodes.some(n=>n.id===owner))nodes.push({id:owner,label:'Controller '+r.controller.slice(0,8),state:s.controller?.owner===r.controller&&s.controller.expires>s.at?'leased':'historical'});if(!edges.some(e=>e.from===owner&&e.to==='task:'+r.task))edges.push({from:owner,to:'task:'+r.task,relation:'owns task'});nodes.push({id:r.id,label:r.role+' '+r.id.slice(0,8),state:r.state});edges.push({from:'task:'+r.task,to:r.id,relation:'execution (not provider child)'});}
 }else if(mode==='planned'){
  for(const role of Object.keys(successRole))nodes.push({id:role,label:role,state:'planned'});
  nodes.push({id:'done',label:'done after cleanup',state:'planned'});
  for(const [from,to] of Object.entries(successRole))edges.push({from,to:from==='finish'?'done':to,relation:'pass + cleanup'});
  for(const from of Object.keys(successRole))for(const to of failureRoles)edges.push({from,to,relation:'fail route (conditional)'});
 }else{
  for(const r of runs)nodes.push({id:r.id,label:r.role+' '+r.id.slice(0,8),state:r.state});
  for(const relay of s.relays.filter(r=>ids.has(r.task)&&r.toRun))edges.push({from:relay.runId,to:relay.toRun!,relation:relay.nextStarted?relay.outcome+' / ACK + next entered':relay.outcome+' / ACK; next assigned only'});
 }
 return {kind,mode,source:kind==='workflow'&&mode==='planned'?'runtime/workflow.ts + Store.finishCleanup':'Controller database and events',nodes,edges,limitations:['Provider-internal children are not observable.','History is bounded; missing links are unknown, never invented.',...(kind==='hierarchy'&&mode==='planned'?['Only recorded Controller/task/run ownership; no separate planned child-agent specification exists.']:[])],patterns:{sequential:kind==='workflow',parallelEligible:tasks.filter(t=>!s.dependencies.some(d=>d.task===t.id)).map(t=>t.id),supervisor:'Controller owns scheduling; PM only explicit failure route',loops:s.relays.filter(r=>ids.has(r.task)&&r.outcome==='fail').length}};
}
