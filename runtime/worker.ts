import { mockExecutor } from './controller.js';
import { invariant, type Task } from './types.js';

// One bounded assignment over stdin, one structured result over stdout. No DB on worker PCs.
let data='';
process.stdin.setEncoding('utf8');
process.stdin.on('data',chunk=>{data+=chunk;if(Buffer.byteLength(data)>65_536){process.stderr.write('assignment too large\n');process.exit(1);}});
process.stdin.on('end',()=>{void(async()=>{
  const message=JSON.parse(data) as {version:number;task:Task};
  invariant(message.version===1 && message.task && message.task.provider==='mock','only protocol v1 mock workers supported');
  invariant(message.task.lease && message.task.state==='running','missing lease');
  const h=await mockExecutor()(message.task,new AbortController().signal);
  process.stdout.write(JSON.stringify({version:1,result:h})+'\n');
})().catch(e=>{process.stderr.write(String(e)+'\n');process.exitCode=1;});});
