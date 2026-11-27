import {spawnSync} from 'node:child_process';
import {writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
const release=process.env.UAH_RELEASE, db='/home/uah/.local/share/uah/tests/native-three-3ebf3c62-b36c-49ea-9f34-4d5bbf9a63f4-controller/controller.db';
if(!existsSync(db))throw Error('no existing controller DB');
const runs=[];
function call(command,...args){const start=performance.now(),r=spawnSync(process.execPath,[join(release,'dist/runtime/cli.js'),'--db',db,command,...args],{env:process.env,encoding:'utf8',timeout:15000,maxBuffer:2097152});if(r.status!==0)throw Error('CLI failed '+command);const data=JSON.parse(r.stdout);runs.push({command,wallMs:performance.now()-start,exit:r.status,rows:Array.isArray(data)?data.length:undefined});return data;}
const projects=call('projects'),agents=call('agents'),status=call('status'),inbox=call('inbox'),delivery=call('delivery');
const tree=call('tree',projects[0].id),session=call('session',agents[0].id),logs=call('logs',status.tasks[0].id),workerLogs=call('worker-logs',agents[0].id);
const evidence={kind:'ACTUAL_CLI_EXISTING_CONTROLLER_DB',source:release.split('/').at(-1),at:new Date().toISOString(),status:projects.length===3&&agents.length===12&&status.tasks.every(t=>t.state==='done')&&inbox.length===0?'PASS':'FAIL',projectCount:projects.length,executionCount:agents.length,sessionMatches:session.length,treeTasks:tree.tasks.length,durableLogEvents:logs.length,remoteLogAccessHint:workerLogs.some(x=>x.remote&&x.hint),roles:[...new Set(agents.map(a=>a.role))],providers:[...new Set(agents.map(a=>a.provider))],accounts:[...new Set(agents.map(a=>a.account))],hostCount:new Set(agents.map(a=>a.host)).size,states:status.tasks.map(t=>t.state),delivery,runs,observation:'Command discovery latency only, not a user usability study. No model calls. No private transcripts exported.'};
writeFileSync('/mnt/f/Universal-Agent-Harness/docs/cli-environment/evidence/cli-discovery.json',JSON.stringify(evidence,null,2));console.log({status:evidence.status,projects:evidence.projectCount,executions:evidence.executionCount});
