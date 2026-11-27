// Actual GitHub short human reply, automatic import, and isolated Mock task resume.
import {execFileSync} from 'node:child_process';
import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {Store} from '../dist/runtime/store.js';
import {Controller} from '../dist/runtime/controller.js';
import {GhTransport} from '../dist/runtime/github.js';
import {importGitHubDecisions} from '../dist/runtime/github-decisions.js';

const mode=process.argv[2],root=resolve('.qa/sol-short-choice-20261127-4d071803'),db=join(root,'state.db');
const repo='ju0o/uah-integration-test-20261127',issue=2,taskId='sol-short-choice';
const api=(path,body)=>JSON.parse(execFileSync('gh',['api',path,...(body?['--method','POST','--input','-']:[])],{input:body?JSON.stringify(body):undefined,encoding:'utf8',timeout:30000}));
const policy={write:false,testRepositories:[repo],testProjects:[]};
const execute=async t=>{
 const decided=t.prompt.includes('Recorded user decisions');
 const selected=t.prompt.includes('"answer":"파랑"')?'파랑':t.prompt.includes('"answer":"초록"')?'초록':null;
 const human=t.role==='planner'&&!decided;
 if(t.role==='builder'){
  if(!selected)throw Error('bound choice absent from task context');
  writeFileSync(join(root,'selected.txt'),selected);
 }
 if(t.role==='evaluator'&&readFileSync(join(root,'selected.txt'),'utf8')!==selected)throw Error('wrong task choice');
 return {taskId:t.id,lease:t.lease,role:t.role,outcome:human?'human':'pass',changedFiles:t.role==='builder'?['selected.txt']:[],commits:[],checks:[{command:'isolated Mock task (NO MODEL)',result:'PASS',artifact:join(root,'selected.txt')}],failure:null,nextAction:'continue',cost:.001,session:null,...(human?{decision:{problem:'격리 Mock 화면의 강조색을 골라 주세요.',impact:'이 테스트 작업만 기다립니다.',options:['파랑','초록'],recommendation:'파랑',reason:'짧은 GitHub 응답을 확인합니다.'}}:{})};
};
if(mode==='prepare'){
 if(existsSync(db))throw Error('fixture already exists; never recreate pending decision');
 mkdirSync(root,{recursive:true});
 const meta=api(`repos/${repo}`),actions=api(`repos/${repo}/actions/permissions`),user=api('user');
 if(!meta.private||actions.enabled||user.login!=='ju0o'||!Number.isSafeInteger(user.id))throw Error('test repo/account boundary failed');
 const store=new Store(db);
 try{
  store.project('sol-short',root,1);
  store.add({id:taskId,project:'sol-short',issue:`https://github.com/${repo}/issues/${issue}`,prompt:'Isolated Mock choice resume; no model and no operating project changes.',maxAttempts:5,budget:1});
  await new Controller(store,execute,1).run();
  const d=store.decisions()[0];if(store.decisions().length!==1||store.task(taskId).state!=='waiting_human')throw Error('single pending request not established');
  const posted=api(`repos/${repo}/issues/${issue}/comments`,{body:`[합성 Mock 검사 요청] 새 격리 작업의 강조색을 정해 주세요. 이 댓글에 **파랑** 또는 **초록** 중 한 단어만 새 댓글로 답해 주세요. 요청 ID: ${d.id}. 기존 완료된 선택은 다시 실행하지 않습니다.`});
  const binding={decisionId:d.id,repo,issue,requestCommentId:posted.id,requestedAt:posted.created_at,allowedUserId:user.id};
  writeFileSync(join(root,'binding.json'),JSON.stringify([binding],null,2));
  const evidence={kind:'ACTUAL_GITHUB_REQUEST_WITH_MOCK_PENDING_TASK',at:new Date().toISOString(),db,taskId,requestId:d.id,requestCommentId:posted.id,requestUrl:posted.html_url,choices:['파랑','초록'],allowedUserId:user.id,taskState:store.task(taskId).state,modelCalls:0};
  writeFileSync('docs/final-stabilization/sol/short-choice-request.json',JSON.stringify(evidence,null,2));
  console.log(JSON.stringify(evidence));
 }finally{store.close();}
}else if(mode==='resume'){
 if(!existsSync(join(root,'binding.json')))throw Error('bound request missing');
 const store=new Store(db),binding=JSON.parse(readFileSync(join(root,'binding.json'),'utf8'));
 try{
  const before=store.task(taskId),transport=new GhTransport(policy);
  const run=()=>new Controller(store,execute,1,{pollDecisions:()=>importGitHubDecisions(store,transport,binding)}).run();
  await run();
  const first=store.task(taskId),events=store.logs(taskId),imports=events.filter(x=>x.type==='github_decision_imported');
  if(first.state==='done')await run();
  const after=store.task(taskId),duplicates=store.logs(taskId).filter(x=>x.type==='github_decision_imported');
  const source=imports.length===1?JSON.parse(imports[0].data):null;
  const comments=source?await transport.issueComments(repo,issue):[];
  const plainShortReply=source?comments.some(c=>c.id===source.commentId&&c.body?.trim()===source.answer):false;
  const selected=existsSync(join(root,'selected.txt'))?readFileSync(join(root,'selected.txt'),'utf8'):null;
  const ownedResources=store.resources().filter(r=>r.status==='owned').length;
  const pass=after.state==='done'&&imports.length===1&&duplicates.length===1&&plainShortReply&&selected===source.answer&&first.attempt===after.attempt&&ownedResources===0;
  const status=pass?'PASS':after.state==='waiting_human'&&imports.length===0?'WAITING_USER':'INCOMPLETE';
  const evidence={kind:'ACTUAL_GITHUB_SHORT_REPLY_TO_MOCK_CONTROLLER',status,at:new Date().toISOString(),requestUrl:`https://github.com/${repo}/issues/${issue}#issuecomment-${binding[0].requestCommentId}`,beforeState:before.state,afterState:after.state,attemptBefore:before.attempt,attemptAfterFirst:first.attempt,attemptAfterRestart:after.attempt,imports:imports.map(e=>JSON.parse(e.data)),duplicateImportCount:duplicates.length,plainShortReply,selected,ownedResources,modelCalls:0};
  writeFileSync('docs/final-stabilization/sol/short-choice-result.json',JSON.stringify(evidence,null,2));
  console.log(JSON.stringify(evidence));
 }finally{store.close();}
}else throw Error('use prepare or resume');
