import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync,existsSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawn} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {runManaged} from '../runtime/managed-process.js';
const posix=process.platform==='linux'||process.platform==='darwin';
function fixture(t:test.TestContext){const root=mkdtempSync(join(tmpdir(),'uah-posix-'));t.after(()=>rmSync(root,{recursive:true}));return root;}
test('POSIX supervisor reaps an owned child surviving a successful root',{skip:!posix},async t=>{
 const root=fixture(t);const result=await runManaged(process.execPath,['-e',"const c=require('child_process').spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore'});console.log(c.pid);c.unref()"],{cwd:root,controlRoot:root,timeoutMs:5000});
 assert.equal(result.exitCode,0);assert.equal(result.reason,'exit');assert(result.allExited);assert.equal(result.remaining,0);assert.match(result.stdout,/\d+/);
});
test('POSIX timeout and cancellation return durable cleanup proofs',{skip:!posix},async t=>{
 const root=fixture(t);const timed=await runManaged(process.execPath,['-e','setInterval(()=>{},1000)'],{cwd:root,controlRoot:root,timeoutMs:150});assert.equal(timed.reason,'timeout');assert(timed.allExited);
 const abort=new AbortController();const running=runManaged(process.execPath,['-e','setInterval(()=>{},1000)'],{cwd:root,controlRoot:root,signal:abort.signal,timeoutMs:5000});setTimeout(()=>abort.abort(),150);const cancelled=await running;assert.equal(cancelled.reason,'cancelled');assert(cancelled.allExited);
});
test('POSIX Controller SIGKILL closes supervisor pipe and reclaims owned process group',{skip:!posix},async t=>{
 const root=fixture(t),module=new URL('../runtime/managed-process.js',import.meta.url).href;
 const code=`import {runManaged} from ${JSON.stringify(module)};await runManaged(process.execPath,['-e','setInterval(()=>{},1000)'],{cwd:${JSON.stringify(root)},controlRoot:${JSON.stringify(root)},timeoutMs:10000});`;
 const owner=spawn(process.execPath,['--input-type=module','-e',code],{cwd:resolve('.'),stdio:'ignore'});let job:string|undefined;
 for(let n=0;n<100;n++){job=readdirSync(root).find(x=>existsSync(join(root,x,'started.txt')));if(job)break;await delay(20);}assert(job);
 const exited=new Promise(resolve=>owner.once('close',resolve));owner.kill('SIGKILL');await exited;
 const path=join(root,job,'result.json');for(let n=0;n<150&&!existsSync(path);n++)await delay(20);
 assert(existsSync(path));const proof=JSON.parse(readFileSync(path,'utf8'));assert.equal(proof.reason,'owner_lost');assert.equal(proof.allExited,true);
});
