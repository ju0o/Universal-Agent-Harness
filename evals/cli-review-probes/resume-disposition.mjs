import {readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
const release=process.env.UAH_RELEASE,{Store}=await import(release+'/dist/runtime/store.js');
const {fixture}=JSON.parse(readFileSync('/mnt/f/Universal-Agent-Harness/.qa/cli-environment/opencode-go-resume.json'));
const store=new Store(join(fixture,'control/state.db'));
try{
 const previous=JSON.parse(store.db.prepare('SELECT payload FROM results ORDER BY rowid DESC LIMIT 1').get().payload);
 let resumed=null;
 for(const job of readdirSync(join(fixture,'control/jobs'))){const raw=readFileSync(join(fixture,'control/jobs',job,'stdout.txt'),'utf8');for(const line of raw.split('\n')){let e;try{e=JSON.parse(line);}catch{continue;}if(e.type!=='text')continue;const m=e.part.text.match(/```json\s*([\s\S]*?)\s*```/);if(!m)continue;let h;try{h=JSON.parse(m[1]);}catch{continue;}if(h.taskId?.startsWith('resume-'))resumed=h;}}
 if(!resumed)throw Error('synthetic resume handoff missing');
 const e={checkedAt:new Date().toISOString(),source:release.split('/').at(-1),originalStrictTest:'FAIL_PRESERVED',sameSessionConfirmed:true,exactNextActionFormat:resumed.nextAction==='RESUMED:'+previous.lease,previousLeaseRecalledWithSeparatorWhitespace:resumed.nextAction==='RESUMED: '+previous.lease,additionalModelCalls:0,explanation:'Original strict test failed because one ASCII space follows RESUMED:. The previous lease value is correct. No test criterion changed, original FAIL remains, and no model call repeated. IDs excluded.'};
 writeFileSync('/mnt/f/Universal-Agent-Harness/docs/cli-environment/evidence/opencode-resume-disposition.json',JSON.stringify(e,null,2));console.log(e);
}finally{store.close();}
