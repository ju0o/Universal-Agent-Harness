// Opt-in diagnostic preload. Logs operation names/durations only, never payloads.
import fs from 'node:fs';
import {syncBuiltinESMExports} from 'node:module';
import {performance} from 'node:perf_hooks';
import {join} from 'node:path';
const started = performance.now(), cpu = process.cpuUsage();
const timings = {};
const record = (name, elapsed) => (timings[name] ??= []).push(Number(elapsed.toFixed(3)));
const realSync = fs.fsyncSync;
fs.fsyncSync = (...args) => { const at=performance.now(); try { return realSync(...args); } finally { record('fsync',performance.now()-at); } };
syncBuiltinESMExports();
const output=process.stdout.write.bind(process.stdout);
process.stdout.write=function(chunk,...args){
  try{const frame=JSON.parse(String(chunk));if(['accepted','receipt'].includes(frame.type))record(frame.type,performance.now()-started);}catch{}
  return output(chunk,...args);
};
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
  const report=JSON.stringify({pid:process.pid,wallMs:Math.round(performance.now()-started),cpu:process.cpuUsage(cpu),timings});
  if(process.env.ASTRA_TRACE_OUTPUT)fs.writeFileSync(join(process.env.ASTRA_TRACE_OUTPUT,process.pid+'.json'),report+'\n',{flag:'wx',mode:0o600});
  else process.stderr.write('ASTRA_TIMING '+report+'\n');
});
