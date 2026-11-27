import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {nativeProfileCall,validateProfileWorkspace,providerAccountFailure,accountProcess} from '../runtime/profile-executor.js';
import type {ManagedResult} from '../runtime/managed-process.js';
import {collectHandoff} from '../runtime/agent-executor.js';
import {UnverifiedAccountCleanup} from '../runtime/auth-process.js';
import {withAccountLock} from '../runtime/environment-cli.js';
import type {Task} from '../runtime/types.js';
import type {ExecutionAccount} from '../runtime/accounts.js';
const task={provider:'codex',role:'builder'} as Task;
const binding={provider:'codex',model:'selected-model',resumeSessionId:null} as ExecutionAccount;
test('native profile Codex resume preserves selected account model and explicit sandbox argv',()=>{
 const call=nativeProfileCall(task,{...binding,resumeSessionId:'owned-session'},'task','/schema.json','/workspace');
 assert.equal(call.command,'codex');assert.equal(call.args[1],'cli_auth_credentials_store="file"');
 assert(call.args.indexOf('--sandbox')<call.args.indexOf('resume'));assert(call.args.includes('workspace-write'));
 assert.equal(call.args[call.args.indexOf('--model')+1],'selected-model');assert.equal(call.stdin,'task');assert(!call.args.includes('--dangerously-bypass-approvals-and-sandbox'));
});
test('native profile rejects provider/account mismatch and OpenCode unspecified model',()=>{
 assert.throws(()=>nativeProfileCall(task,{...binding,provider:'claude'},'','',''),/mismatch/);
 assert.throws(()=>nativeProfileCall({...task,provider:'opencode'},{...binding,provider:'opencode',model:null},'','',''),/explicit/);
});
test('test workspace marker and credential/control separation are mandatory',t=>{
 const base=mkdtempSync(join(tmpdir(),'uah-profile-'));t.after(()=>rmSync(base,{recursive:true}));
 const root=join(base,'workspace'),control=join(base,'control'),auth=join(base,'auth');for(const path of [root,control,auth])mkdirSync(path);
 assert.throws(()=>validateProfileWorkspace(root,control,auth));
 writeFileSync(join(root,'.uah-test-workspace.json'),JSON.stringify({owner:'UAH-CLI-ENV-20261127',purpose:'synthetic-test'}));
 assert.equal(validateProfileWorkspace(root,control,auth),root);
 assert.throws(()=>validateProfileWorkspace(root,root,auth),/overlaps/);assert.throws(()=>validateProfileWorkspace(root,control,join(root,'auth')),/overlaps/);
});
test('same profile cannot login or execute twice concurrently; another profile proceeds',async t=>{
 const base=mkdtempSync(join(tmpdir(),'uah-profile-lock-')),old=process.env.UAH_HOME;process.env.UAH_HOME=base;
 t.after(()=>{if(old===undefined)delete process.env.UAH_HOME;else process.env.UAH_HOME=old;rmSync(base,{recursive:true});});
 await withAccountLock('personal',async()=>{await assert.rejects(withAccountLock('personal',async()=>{}));assert.equal(await withAccountLock('team',async()=>42),42);});
 assert.equal(await withAccountLock('personal',async()=>43),43);
});
test('normal model text cannot turn an account into exhausted or unauthenticated',()=>{
 assert.equal(providerAccountFailure(JSON.stringify({type:'item.completed',item:{text:'test rate limit handling; not logged in; 401 Unauthorized'}})),null);
 assert.equal(providerAccountFailure(JSON.stringify({type:'result',is_error:false,result:'rate_limit_exceeded'})),null);
 assert.equal(providerAccountFailure(JSON.stringify({type:'error',error:{code:'usage_limit_reached'}})),'quota');
 assert.equal(providerAccountFailure(JSON.stringify({type:'turn.failed',error:{code:'authentication_error'}})),'auth');
});
test('unknown auth/process cleanup retains profile exclusion lock',async t=>{
 const base=mkdtempSync(join(tmpdir(),'uah-auth-lock-')),old=process.env.UAH_HOME;process.env.UAH_HOME=base;
 t.after(()=>{if(old===undefined)delete process.env.UAH_HOME;else process.env.UAH_HOME=old;rmSync(base,{recursive:true});});
 await assert.rejects(withAccountLock('personal',async()=>{throw new UnverifiedAccountCleanup('synthetic unverified');}),/unverified/);
 await assert.rejects(withAccountLock('personal',async()=>{}));
});

test('account preflight and execution preserve exclusion before receipt/event writes can fail',async t=>{
 const base=mkdtempSync(join(tmpdir(),'uah-proof-lock-')),old=process.env.UAH_HOME;process.env.UAH_HOME=base;
 t.after(()=>{if(old===undefined)delete process.env.UAH_HOME;else process.env.UAH_HOME=old;rmSync(base,{recursive:true});});
 for(const stage of ['version-reject','version-unknown','receipt','event']){
  let persisted=false;
  await assert.rejects(withAccountLock(stage,()=>accountProcess(async()=>{
   if(stage==='version-reject')throw Error('proof missing');return {allExited:false,remaining:1} as ManagedResult;
  },()=>{persisted=true;throw Error(stage+' write failed');})),UnverifiedAccountCleanup);
  assert.equal(persisted,false);await assert.rejects(withAccountLock(stage,async()=>{}));
 }
 await assert.rejects(withAccountLock('safe',()=>accountProcess(async()=>({allExited:true,remaining:0}) as ManagedResult,()=>{throw Error('safe diagnostic failure');})),/diagnostic/);
 assert.equal(await withAccountLock('safe',async()=>true),true);
});

test('non-account error codes and free-text failures cannot disable a profile',()=>{
 for(const event of [{type:'turn.failed',error:{code:'invalid_request_error',message:'Unknown test parameter: rate limit handling'}},{type:'error',error:{message:'authentication_error rate_limit_exceeded'}},{type:'result',is_error:true,result:'usage_limit_reached'}])assert.equal(providerAccountFailure(JSON.stringify(event)),null);
});

test('external verifier evidence precedes strict evaluator validation without accepting contradictory verdicts',()=>{
 const t={...task,id:'verified-task',lease:'verified-lease',role:'evaluator'} as Task;
 const handoff={taskId:t.id,lease:t.lease,role:t.role,outcome:'pass',changedFiles:[],commits:[],checks:[],failure:null,nextAction:'finish',cost:null,session:null};
 const stream=(h:unknown)=>[JSON.stringify({type:'item.completed',item:{type:'agent_message',text:JSON.stringify(h)}}),JSON.stringify({type:'turn.completed'})].join('\n');
 assert.throws(()=>collectHandoff('codex',t,stream(handoff)),/evaluator needs passing evidence/);
 const trusted={outcome:'pass' as const,checks:[{command:'node pinned-verifier',result:'PASS' as const,artifact:'/owned/job/result.json'}]};
 assert.deepEqual(collectHandoff('codex',t,stream(handoff),trusted).checks,trusted.checks);
 assert.throws(()=>collectHandoff('codex',t,stream({...handoff,outcome:'fail'}),trusted),/contradicts/);
 assert.throws(()=>collectHandoff('codex',t,stream(handoff),{...trusted,checks:[]}),/passing evidence/);
});

test('OpenCode event JSON accepts one explicit fenced handoff but rejects ambiguous or mismatched contracts',()=>{
 const t={...task,id:'go-task',lease:'go-lease',role:'planner',provider:'opencode'} as Task;
 const h={taskId:t.id,lease:t.lease,role:t.role,outcome:'pass',changedFiles:[],commits:[],checks:[],failure:null,nextAction:'continue',cost:null,session:null};
 const stream=(text:string)=>[JSON.stringify({type:'text',sessionID:'owned-session',part:{messageID:'final',text}}),JSON.stringify({type:'step_finish',part:{reason:'stop'}})].join('\n');
 const fence=(value:unknown)=>'```json\n'+JSON.stringify(value)+'\n```';
 assert.equal(collectHandoff('opencode',t,stream('Plan prose\n\n'+fence(h))).taskId,t.id);
 assert.throws(()=>collectHandoff('opencode',t,stream('Plan\n'+fence(h)+'\n'+fence(h))),/ambiguous/);
 assert.throws(()=>collectHandoff('opencode',t,stream('Plan\n'+fence({...h,lease:'stale'}))),/mismatch/);
 assert.throws(()=>collectHandoff('opencode',t,stream('Prose without JSON')),/missing/);
});
