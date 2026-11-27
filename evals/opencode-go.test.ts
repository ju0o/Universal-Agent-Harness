import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,chmodSync,symlinkSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {goCredential,parseGoStatus} from '../runtime/opencode-go.js';
import {AccountManager,accountBlockReason} from '../runtime/accounts.js';

test('Go live auth requires all three valid allowance meters and never treats inventory or 403 as success',()=>{
 const ok={status:'ok',percent:5},usage={rolling:ok,weekly:ok,monthly:ok};
 assert.equal(parseGoStatus(200,{usage}).authentication,'authenticated');
 assert.equal(parseGoStatus(200,{usage}).quota,'available');
 for(const body of [{},{usage:{rolling:ok}},{usage:{...usage,weekly:{status:'ok',percent:101}}},'credentials stored'])assert.equal(parseGoStatus(200,body).authentication,'unknown');
 assert.equal(parseGoStatus(401,{usage}).authentication,'unauthenticated');assert.equal(parseGoStatus(403,{usage}).authentication,'unknown');
 assert.equal(parseGoStatus(200,{usage:{...usage,weekly:{status:'rate-limited',percent:100}}}).quota,'exhausted');
});
test('Go uses only the private native host credential and leaves the file unchanged',t=>{
 const root=mkdtempSync(join(tmpdir(),'uah-go-'));t.after(()=>rmSync(root,{recursive:true}));
 const dir=join(root,'data/opencode');mkdirSync(dir,{recursive:true});const path=join(dir,'auth.json');
 const raw=JSON.stringify({opencode:{type:'api',key:'synthetic-value'}});writeFileSync(path,raw,{mode:0o600});
 assert.equal(goCredential(root),'synthetic-value');assert.equal(readFileSync(path,'utf8'),raw);
 if(process.platform!=='win32'){chmodSync(path,0o644);assert.throws(()=>goCredential(root),/not private/);chmodSync(path,0o600);}
 writeFileSync(path,JSON.stringify({opencode:{type:'oauth',access:'synthetic-value'}}));assert.throws(()=>goCredential(root),/unavailable/);
});
test('Go rejects symlinked credentials before reading', {skip:process.platform==='win32'},t=>{
 const root=mkdtempSync(join(tmpdir(),'uah-go-link-'));t.after(()=>rmSync(root,{recursive:true}));
 const dir=join(root,'data/opencode');mkdirSync(dir,{recursive:true});const source=join(root,'preserve');writeFileSync(source,'{}',{mode:0o600});symlinkSync(source,join(dir,'auth.json'));assert.throws(()=>goCredential(root),/symlink/);assert.equal(readFileSync(source,'utf8'),'{}');
});
test('explicit Go profile uses live endpoint proof; exhausted allowance blocks binding without fallback',async t=>{
 const root=mkdtempSync(join(tmpdir(),'uah-go-manager-'));t.after(()=>rmSync(root,{recursive:true}));
 mkdirSync(join(root,'repo'));
 const manager=await AccountManager.open({registryPath:join(root,'registry.json'),managedHomeRoot:join(root,'profiles'),repositoryRoot:join(root,'repo')});
 await manager.register({id:'go',provider:'opencode',model:'opencode-go/mimo-v2.6-flash'});
 const plan=await manager.authPlan('go','check');assert.equal(plan.evidence,'live-identity');assert.equal(plan.command,process.execPath);assert(plan.args[0].endsWith('opencode-go.js'));assert(!JSON.stringify(plan).includes('synthetic-value'));
 let profile=await manager.check('go',async()=>({exitCode:0,stdout:JSON.stringify({provider:'opencode-go',httpStatus:200,authentication:'authenticated',quota:'available'})}));assert.equal(accountBlockReason(profile.status),null);
 profile=await manager.check('go',async()=>({exitCode:0,stdout:JSON.stringify({provider:'opencode-go',httpStatus:200,authentication:'authenticated',quota:'exhausted'})}));assert.equal(accountBlockReason(profile.status),'quota-exhausted');
 await assert.rejects(manager.bindExecution({executionId:'blocked',provider:'opencode',profileId:'go'}),/quota/);
 await assert.rejects(manager.setAvailability('go',{quota:'available'},profile.revision-1),/stale/);
 assert(!readFileSync(join(root,'registry.json'),'utf8').includes('synthetic-value'));
});
