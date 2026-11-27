import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {nativeProfileCall,validateProfileWorkspace} from '../runtime/profile-executor.js';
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
