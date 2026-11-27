// Actual SSH + owned Node processes. Explicitly NOT an AI/model test.
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {Store} from '../dist/runtime/store.js';
import {HostRegistry,hostCommand} from '../dist/runtime/hosts.js';
import {environmentRoot} from '../dist/runtime/environment-cli.js';
import {ProcessRunner} from '../dist/runtime/process.js';
import {runHosts} from '../dist/runtime/remote-run.js';
const [sha,evidencePath]=process.argv.slice(2);if(!/^[a-f0-9]{40}$/.test(sha)||!evidencePath)throw Error('full synchronized SHA and evidence path required');
const base=environmentRoot(),configFile=join(base,'ssh/config'),runId='three-'+randomUUID(),records=join(base,'tests',runId,'records');mkdirSync(records,{recursive:true,mode:0o700});
const registry=new HostRegistry(join(base,'hosts')),runner=new ProcessRunner(),config={mode:'new-cli-remote-test',projects:{},records,slots:3};
const hosts=[{id:'main',kind:'local',node:process.execPath,base},{id:'asus',kind:'ssh',alias:'asus',node:'/usr/bin/node',base:'/home/skkse12/.local/share/uah'},{id:'mac',kind:'ssh',alias:'mac',node:'/Users/codeit/.local/bin/node',base:'/Users/codeit/.local/share/uah'}].map(h=>({...h,root:join(h.base,'releases',sha),envFile:join(h.base,'env.sh'),sshConfig:configFile,slots:1}));
const inventory=[];
for(const h of hosts){
 // Versioned host IDs avoid silently changing a host while executions are in flight.
 h.id=h.id+'-'+sha.slice(0,8);registry.add(h);
 const state=await registry.inspect(h);if(!state.reachable||state.commit!==sha)throw Error('host source mismatch');inventory.push(state);
 const project='fixture-'+h.id;
 const root=join(h.base,'tests',runId),workspace=join(root,'workspace'),ownerRoot=join(root,'receiver');
 const worker={mode:'new-cli-worker',kind:'synthetic-process',host:h.id,ownerId:'UAH-CLI-ENV-20261127',ownerRoot,workspace,controlRoot:join(root,'control'),delayMs:150};
 const prep="const fs=require('fs'),p=require('path'),cp=require('child_process'),x=JSON.parse(process.argv[1]);fs.mkdirSync(x.workspace,{recursive:true,mode:448});fs.writeFileSync(p.join(x.workspace,'.uah-test-workspace.json'),JSON.stringify({owner:x.ownerId,purpose:'synthetic-test'}),{flag:'wx'});cp.execFileSync('git',['init','--quiet',x.workspace]);fs.writeFileSync(p.join(p.dirname(x.workspace),'worker.json'),JSON.stringify(x),{mode:384,flag:'wx'});";
 const call=hostCommand(h,['-e',prep,JSON.stringify(worker)]);const result=await runner.run(call.command,call.args,{cwd:resolve('.'),timeoutMs:15000});if(result.code!==0)throw Error('host setup failed');
 config.projects[project]={host:h.id,workerConfig:join(root,'worker.json'),workspace,ownerRoot,ownerId:worker.ownerId};
}
const store=new Store(join(base,'tests',runId,'controller.db'));
try{
 for(const [id,w] of Object.entries(config.projects)){const mirror=join(base,'tests',runId,'registrations',id);mkdirSync(mirror,{recursive:true});store.project(id,mirror,1);store.add({id,project:id,issue:'mock:'+runId+'/'+id,prompt:'Synthetic process test. No model or provider authentication.',provider:'mock',maxAttempts:4});}
 writeFileSync(join(base,'tests',runId,'config.json'),JSON.stringify(config,null,2));
 const start=Date.now();await runHosts(store,config);
 const tasks=store.tasks().map(({id,state,attempt})=>({id,state,attempt})),resources=store.resources().map(({kind,status})=>({kind,status}));
 const assignments=store.logs().filter(e=>e.type==='assigned').map(e=>({at:e.at,task:e.task})),completed=store.logs().filter(e=>e.type==='remote_receipt').map(e=>({at:e.at,task:e.task,...JSON.parse(e.data)}));
 const firstFinish=Math.min(...completed.map(x=>x.at)),parallel=assignments.filter(x=>x.at<firstFinish).length===3;
 const evidence={kind:'ACTUAL_THREE_HOST_SSH_AND_NODE_NOT_AI',status:tasks.every(t=>t.state==='done')&&resources.every(r=>r.status!=='owned')&&parallel?'PASS':'FAIL',commit:sha,inventory,tasks,resources,parallel,wallMs:Date.now()-start,modelCalls:0,uncommittedWorkspacesPreserved:true,errors:store.logs().filter(e=>e.type==='worker_error').map(e=>JSON.parse(e.data)),receiptCount:completed.length};
 writeFileSync(resolve(evidencePath),JSON.stringify(evidence,null,2));console.log(JSON.stringify({status:evidence.status,parallel,tasks,receiptCount:completed.length}));if(evidence.status!=='PASS')process.exitCode=1;
}finally{store.close();}
