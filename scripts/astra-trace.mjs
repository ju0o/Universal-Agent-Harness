// Opt-in diagnostic preload. Logs operation names/durations only, never payloads.
import fs from 'node:fs';
import {syncBuiltinESMExports} from 'node:module';
import {performance} from 'node:perf_hooks';
const started = performance.now(), cpu = process.cpuUsage();
const timings = {};
const record = (name, elapsed) => (timings[name] ??= []).push(Number(elapsed.toFixed(3)));
const realSync = fs.fsyncSync;
fs.fsyncSync = (...args) => { const at=performance.now(); try { return realSync(...args); } finally { record('fsync',performance.now()-at); } };
syncBuiltinESMExports();
// Only the test entry process needs Store method timing; worker children retain
// the fsync instrumentation through NODE_OPTIONS without importing SQLite.
if(process.argv.some(a=>a.endsWith('stabilization.test.js'))) {
  const {Store}=await import('../dist/runtime/store.js');
  for(const name of ['acquireController','recover','claim','event','result','finishCleanup','releaseController']) {
    const original=Store.prototype[name];
    Store.prototype[name]=function(...args){const at=performance.now();try{return original.apply(this,args);}finally{record(name,performance.now()-at);}};
  }
}
process.on('exit',()=>{
  process.stderr.write('ASTRA_TIMING '+JSON.stringify({pid:process.pid,wallMs:Math.round(performance.now()-started),cpu:process.cpuUsage(cpu),timings})+'\n');
});
