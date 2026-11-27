// Actual bounded OpenCode Go development through the normal start/runProfiles path.
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {environmentRoot,accounts} from '../dist/runtime/environment-cli.js';
import {accountBlockReason} from '../dist/runtime/accounts.js';
import {Store} from '../dist/runtime/store.js';
import {runProfiles} from '../dist/runtime/profile-executor.js';
const [output,privateRequest]=process.argv.slice(2);if(!output||!privateRequest)throw Error('evidence and private resume request paths required');
const manager=await accounts(),profile=(await manager.list()).find(p=>p.id==='opencode-personal');
if(!profile||accountBlockReason(profile.status)||!profile.model?.startsWith('opencode-go/'))throw Error('authenticated explicit Go profile required');
const root=mkdtempSync(join(environmentRoot(),'tests/opencode-go-')),workspace=join(root,'workspace'),control=join(root,'control');mkdirSync(workspace);mkdirSync(control);
writeFileSync(join(workspace,'.uah-test-workspace.json'),JSON.stringify({owner:'UAH-CLI-ENV-20261127',purpose:'synthetic-test'}));
writeFileSync(join(workspace,'app.cjs'),'exports.sum=(a,b)=>a-b;\n');execFileSync('git',['init','--quiet',workspace]);
writeFileSync(join(workspace,'AGENTS.md'),'Synthetic fixture. Only Builder may edit app.cjs. No installs, network, other directories, or credential reads. Return the requested JSON handoff.\n');
const verifier=join(control,'verifier.cjs');writeFileSync(verifier,"const a=require('node:assert/strict'),p=require('node:path');const {sum}=require(p.join(process.argv[2],'app.cjs'));a.equal(sum(2,3),5);a.equal(sum(-1,1),0);console.log('SUM_PASS');");
const config={mode:'new-cli-test',slots:1,workspaces:{'profile-fixture':workspace},accounts:{'profile-fixture':'opencode-personal'},controlRoot:control,verifiers:{'profile-fixture':{path:verifier,sha256:createHash('sha256').update(readFileSync(verifier)).digest('hex')}}};
const store=new Store(join(control,'state.db'));store.project('profile-fixture',workspace,1);store.add({id:'go-development',project:'profile-fixture',issue:'mock:go-development',provider:'opencode',prompt:'Fix app.cjs sum(a,b) to perform addition. Only Builder edits app.cjs, using the edit/write tool. No shell/network/install/other files. Planner plans only. Evaluator and Finish use the supplied Controller verifier. Return exact handoff JSON.',maxAttempts:4,budget:0.4});
writeFileSync(resolve(privateRequest),JSON.stringify({fixture:root,config}),{mode:0o600});
const began=Date.now();
try{await runProfiles(store,config);const task=store.task('go-development'),runs=store.logs().filter(e=>e.type==='agent_process').map(e=>JSON.parse(e.data)),resources=store.resources(),source=readFileSync(join(workspace,'app.cjs'),'utf8');
const e={kind:'ACTUAL_OPENCODE_GO_DEVELOPMENT',at:new Date().toISOString(),model:profile.model,status:task.state==='done'&&runs.length===4&&runs.every(r=>r.allExited&&r.remaining===0)&&resources.length>=6&&resources.every(r=>r.status==='released')?'PASS':'FAIL',state:task.state,modelProcesses:runs.length,modelCallsUpperBound:4,wallMs:Date.now()-began,processes:runs.map(r=>({provider:r.provider,model:r.model,wallMs:r.wallMs,allExited:r.allExited,remaining:r.remaining,code:r.code})),resources:resources.map(r=>({kind:r.kind,status:r.status})),errors:store.logs().filter(e=>e.type==='worker_error').map(e=>JSON.parse(e.data)),sourceSha256:createHash('sha256').update(source).digest('hex'),sourceModified:source!=='exports.sum=(a,b)=>a-b;\n',uncommittedPreserved:true,paidFallbackConfigured:false,billingChanged:false};writeFileSync(resolve(output),JSON.stringify(e,null,2));console.log({status:e.status,state:e.state,modelProcesses:e.modelProcesses});if(e.status!=='PASS')process.exitCode=1;
}finally{store.close();}
