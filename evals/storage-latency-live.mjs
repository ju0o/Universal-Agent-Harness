// Actual durability latency. Never changes SQLite synchronous/journal policy.
import {mkdtempSync,openSync,writeSync,fsyncSync,closeSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {environmentRoot} from '../dist/runtime/environment-cli.js';
const [output]=process.argv.slice(2);if(!output)throw Error('evidence path required');
const root=mkdtempSync(join(environmentRoot(),'tests/fsync-')),file=join(root,'owned-synthetic.bin'),fd=openSync(file,'wx',0o600),samples=[];
try{for(let i=0;i<10;i++){const started=performance.now();writeSync(fd,Buffer.alloc(4096,65));fsyncSync(fd);samples.push(performance.now()-started);}}finally{closeSync(fd);}
const evidence={kind:'ACTUAL_LINUX_FILESYSTEM_FSYNC',sampleCount:10,bytesPerWrite:4096,meanMs:samples.reduce((a,b)=>a+b)/samples.length,maxMs:Math.max(...samples),samplesMs:samples,durabilityPolicyChanged:false,syntheticFilePreserved:true};
writeFileSync(resolve(output),JSON.stringify(evidence,null,2));console.log(JSON.stringify(evidence));
