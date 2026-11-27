// Read-only, allowlisted audit of this exact synthetic final probe. No auth exports.
import fs from 'node:fs';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
const [release,requestFile,resultFile,out]=process.argv.slice(2);
const r=JSON.parse(fs.readFileSync(requestFile)),result=JSON.parse(fs.readFileSync(resultFile));
const db=new DatabaseSync(r.db,{readOnly:true});
const events=db.prepare('SELECT id,task,type,data,at FROM events ORDER BY id').all();
const clean=events.filter(e=>e.type==='cleanup_complete').map(e=>({id:e.id,task:e.task,at:e.at,...JSON.parse(e.data)}));
const native=events.filter(e=>e.type==='agent_process').map(e=>({at:e.at,...JSON.parse(e.data)}));
const taskRows=db.prepare('SELECT id,state,role,attempt,lease,owner,reserve,spent FROM tasks ORDER BY id').all();
const resources=db.prepare('SELECT task,kind,status FROM resources').all();
const controllerRows=db.prepare('SELECT count(*) AS n FROM controller').get().n;
const next=result.trace.filter(e=>e.task==='next').sort((a,b)=>a.started-b.started)[0];
const prerequisites=['alpha','beta'].map(task=>clean.find(e=>e.task===task&&e.state==='done'));
const jobs=fs.readdirSync(path.join(r.config.controlRoot,'jobs'),{withFileTypes:true}).filter(e=>e.isDirectory()).map(e=>{
 const dir=path.join(r.config.controlRoot,'jobs',e.name),p=JSON.parse(fs.readFileSync(path.join(dir,'result.json')));
 return {id:e.name,allExited:p.allExited,remaining:p.remaining,ownerMatches:p.token===fs.readFileSync(path.join(dir,'.uah-owner'),'utf8')};
});
const workspaces=Object.entries(r.config.workspaces).map(([project,cwd])=>({project,changedFiles:execFileSync('git',['status','--porcelain','--untracked-files=all'],{cwd,encoding:'utf8'}).trim().split('\n'),worktreeEntries:execFileSync('git',['worktree','list','--porcelain'],{cwd,encoding:'utf8'}).split('\n').filter(s=>s.startsWith('worktree ')).length,uncommittedPreserved:fs.existsSync(path.join(cwd,'app.cjs'))}));
const {accounts}=await import(pathToFileURL(path.join(release,'dist/runtime/environment-cli.js')));
const manager=await accounts();
const defaultSelection=(await manager.selections()).filter(s=>s.provider==='codex'&&s.project===null&&s.role===null).map(s=>s.profileId);
const proof={kind:'READ_ONLY_ACTUAL_NATIVE_RECEIPT_AND_CLEANUP_AUDIT',source:result.source,modelCalls:native.length,
 native:native.map(({executionId,task,provider,profile,model,code,reason,allExited,remaining,wallMs,at})=>({executionId,task,provider,profile,model,code,reason,allExited,remaining,wallMs,at})),
 taskRows,resources,controllerRows,cleanupEvents:clean,jobs,defaultSelection,workspaces,
 nextStartedAfterBothCleanup:!!next&&prerequisites.every(e=>e&&e.at<=next.started),
 actualCostKnown:false,costNote:'Store spent is a reservation/accounting estimate; not a billing measurement',additionalUserInstructions:0};
proof.status=result.status==='PASS'&&native.length===14&&native.every(p=>p.code===0&&p.reason==='exit'&&p.allExited&&p.remaining===0)&&jobs.every(p=>p.allExited&&p.remaining===0&&p.ownerMatches)&&resources.every(p=>p.status!=='owned')&&controllerRows===0&&taskRows.every(t=>t.state==='done'&&t.lease===null)&&proof.nextStartedAfterBothCleanup?'PASS':'FAIL';
db.close();fs.writeFileSync(out,JSON.stringify(proof,null,2));console.log(JSON.stringify({status:proof.status,calls:native.length,managedJobs:jobs.length,nextAfterCleanup:proof.nextStartedAfterBothCleanup}));
if(proof.status!=='PASS')process.exitCode=1;
