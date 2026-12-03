import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync,realpathSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {nativeCall,nativeExecutable,nativeInventory,planDigest,readPlan,resolveRole,validateNativeWorkspace} from '../runtime/native-executor.js';
import type {Task} from '../runtime/types.js';

function task(plan:Task['plan']=null):Task {
  return {id:'task-1',project:'demo',issue:'mock:native/test',prompt:'do work',role:'builder',state:'running',provider:'claude',attempt:1,max_attempts:3,failures:0,last_failure:null,budget:1,spent:0,reserve:0,lease:'lease-1',owner:'test',expires:null,control:'run',session:null,plan};
}
function temp(){
  return mkdtempSync(join(tmpdir(),'uah-native-'));
}

test('role plan overrides task provider per role while preserving Controller contract',t=>{
  const root=temp();t.after(()=>rmSync(root,{recursive:true,force:true}));
  const t1={...task(JSON.stringify({roles:{builder:{provider:'codex',account:'work',model:'gpt-5-codex'}}}))};
  const resolved=resolveRole(t1,{roles:{planner:{provider:'claude',account:null,model:null}}});
  assert.equal(resolved.provider,'codex');
  assert.equal(resolved.account,'work');
  assert.equal(resolved.model,'gpt-5-codex');
  const planner=resolveRole({...t1,role:'planner'},{roles:{planner:{provider:'claude',account:null,model:null}}});
  assert.equal(planner.provider,'claude');
  assert.deepEqual(readPlan(t1),{roles:{builder:{provider:'codex',account:'work',model:'gpt-5-codex'}}});
});

test('native workspace validation uses the real project without a synthetic marker',t=>{
  const root=temp();t.after(()=>rmSync(root,{recursive:true,force:true}));
  const workspace=join(root,'project');mkdirSync(workspace);
  assert.equal(validateNativeWorkspace(workspace,join(root,'control')),realpathSync(workspace));
  const marked=join(root,'marked');mkdirSync(marked);writeFileSync(join(marked,'.uah-test-workspace.json'),'{}');
  assert.throws(()=>validateNativeWorkspace(marked,join(root,'control2')),/synthetic test workspaces/);
  assert.throws(()=>validateNativeWorkspace(root,join(root,'control')),/must not overlap/);
});

test('native invocations honor provider CLI auth/config and role scope',t=>{
  const root=temp();t.after(()=>rmSync(root,{recursive:true,force:true}));
  mkdirSync(join(root,'project'));writeFileSync(join(root,'schema.json'),'{}');
  const claude=nativeCall('builder',{provider:'claude',account:null,model:'opus',allowUnattended:false,timeoutMs:300_000},'p',join(root,'schema.json'),join(root,'project'),null);
  assert.equal(claude.command,'claude');
  assert.ok(claude.args.includes('--permission-mode'));
  assert.ok(!claude.args.includes('--dangerously-skip-permissions'));
  assert.ok(claude.args.includes('--json-schema'));
  assert.match(claude.args.join(' '),/Edit/);
  const unsafe=nativeCall('planner',{provider:'claude',account:null,model:null,allowUnattended:true,timeoutMs:300_000},'p',join(root,'schema.json'),join(root,'project'),null);
  assert.ok(unsafe.args.includes('--dangerously-skip-permissions'));
  const codex=nativeCall('evaluator',{provider:'codex',account:'work',model:null,allowUnattended:false,timeoutMs:300_000},'p',join(root,'schema.json'),join(root,'project'),null,['-c','cli_auth_credentials_store="file"']);
  assert.equal(codex.command,'codex');
  assert.ok(codex.args.includes('read-only'));
  assert.ok(codex.args.includes('cli_auth_credentials_store="file"'));
  const opencode=nativeCall('finish',{provider:'opencode',account:null,model:'provider/model',allowUnattended:false,timeoutMs:300_000},'p',join(root,'schema.json'),join(root,'project'),null);
  assert.equal(opencode.command,'opencode');
  assert.ok(opencode.args.includes('--dir'));
});

test('native inventory resolves real provider executables and project paths',t=>{
  const root=temp();t.after(()=>rmSync(root,{recursive:true,force:true}));
  const project=join(root,'project');mkdirSync(project);
  const inventory=nativeInventory({demo:project});
  assert.equal(inventory.posix,process.platform!=='win32');
  assert.equal(inventory.projects[0].available,true);
  assert.equal(inventory.providers.length,3);
  for(const provider of ['claude','codex'] as const){
    const found=nativeExecutable(provider);
    assert.ok(found&&found.length>0,`${provider} executable missing`);
  }
});

test('plan digest is deterministic',()=>{
  assert.equal(planDigest({roles:{builder:{provider:'codex'}}}),planDigest({roles:{builder:{provider:'codex'}}}));
  assert.notEqual(planDigest({roles:{builder:{provider:'codex'}}}),planDigest({roles:{builder:{provider:'claude'}}}));
});

test('only the selected task is drained from a shared project queue', async () => {
  const root=temp();
  const {Store}=await import('../runtime/store.js');
  const {Controller,mockExecutor}=await import('../runtime/controller.js');
  try {
    const project=join(root,'project');mkdirSync(project);
    const store=new Store(join(root,'state.db'));
    try {
      store.project('p',project);
      store.add({id:'task-a',project:'p',issue:'mock:a',prompt:'a',provider:'mock'});
      store.add({id:'task-b',project:'p',issue:'mock:b',prompt:'b',provider:'mock'});
      const controller=new Controller(store,mockExecutor(),1,{onlyTaskIds:['task-a']});
      const done=await controller.run(20);
      const byId=new Map(done.map((t)=>[t.id,t.state]));
      assert.equal(byId.get('task-a'),'done');
      assert.equal(byId.get('task-b'),'ready');
    } finally { store.close(); }
  } finally { rmSync(root,{recursive:true,force:true}); }
});
