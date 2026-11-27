import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,rmSync,existsSync,readFileSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runManaged} from '../runtime/managed-process.js';
import {ownedGroup} from '../runtime/posix-group.js';
import {runAuthProcess} from '../runtime/auth-process.js';
const skip=process.platform==='win32';
function fixture(t:test.TestContext){const root=mkdtempSync(join(tmpdir(),'uah-posix-review-'));t.after(()=>rmSync(root,{recursive:true}));return root;}
test('POSIX pre-aborted request never launches child or writes sentinel',{skip},async t=>{
 const root=fixture(t),sentinel=join(root,'started'),abort=new AbortController();abort.abort();
 const r=await runManaged(process.execPath,['-e',"require('fs').writeFileSync(process.argv[1],'bad')",sentinel],{cwd:root,controlRoot:join(root,'jobs'),signal:abort.signal});
 assert.equal(r.pid,0);assert.equal(r.reason,'cancelled');assert(r.allExited);assert(!existsSync(sentinel));
});
test('POSIX fast output overflow is failed after exit and read is bounded',{skip},async t=>{
 const root=fixture(t);const r=await runManaged(process.execPath,['-e',"require('fs').writeSync(1,Buffer.alloc(200000,65))"],{cwd:root,controlRoot:join(root,'jobs'),maxBytes:1024});
 assert.equal(r.reason,'output_limit');assert(r.allExited);assert.equal(Buffer.byteLength(r.stdout),1024);
});
test('POSIX monitor or started-record error still terminates the owned process group',{skip},async t=>{
 const root=fixture(t);
 for(const stage of ['monitor','started']){
  let seen=0;const r=await ownedGroup(process.execPath,['-e','setInterval(()=>{},1000)'],{cwd:root,env:process.env,stdio:'ignore',timeoutMs:1000,cancel:()=>null,monitor:()=>{if(stage==='monitor'&&seen++)throw Error('synthetic stat failure');return null;},started:()=>{if(stage==='started')throw Error('synthetic record write failure');}});
  assert.equal(r.reason,'supervision_error');assert(r.allExited);assert.equal(r.remaining,0);assert.throws(()=>process.kill(r.pid,0));
 }
});
test('native auth timeout and descendant cleanup retain no raw auth output on disk',{skip},async t=>{
 const root=fixture(t),proofRoot=join(root,'proofs');mkdirSync(proofRoot);
 const r=await runAuthProcess(process.execPath,['-e',"console.log('synthetic-secret-never-on-disk');process.on('SIGTERM',()=>{});setInterval(()=>{},1000)"],{cwd:root,env:process.env,proofRoot,timeoutMs:300,maxBytes:4096});
 assert.equal(r.reason,'timeout');assert(r.allExited);assert.match(r.stdout,/synthetic-secret/);
 const second=await runAuthProcess(process.execPath,['-e',"require('child_process').spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'inherit'}).unref();console.log('Logged in using ChatGPT');process.exit(0)"],{cwd:root,env:process.env,proofRoot,timeoutMs:2000,maxBytes:4096});
 assert.equal(second.reason,'exit');assert(second.allExited);assert.match(second.stdout,/Logged in/);
 for(const dir of readdirSync(proofRoot))for(const file of readdirSync(join(proofRoot,dir))){assert(['.uah-owner','result.json'].includes(file));assert(!readFileSync(join(proofRoot,dir,file),'utf8').includes('synthetic-secret'));}
});
