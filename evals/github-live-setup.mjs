import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {Store} from '../dist/runtime/store.js';
import {GitHubOutbox,GhTransport} from '../dist/runtime/github.js';
const receipt=JSON.parse(readFileSync('.qa/github-live-ownership.json','utf8'));
const repo=receipt.repo.name,project=receipt.project.id;
if(repo!=='ju0o/uah-integration-test-20261127'||project!=='PVT_kwHODH5ExM4Btah1')throw Error('Test ownership mismatch');
const gh=(args,input)=>{const r=spawnSync('gh',args,{input,encoding:'utf8',windowsHide:true,timeout:30000});if(r.status!==0)throw Error('gh failed: '+r.stderr.slice(0,400));return r.stdout?JSON.parse(r.stdout):{};};
const gql=query=>{const x=gh(['api','graphql','--input','-'],JSON.stringify({query}));if(x.errors)throw Error(JSON.stringify(x.errors));return x.data;};
if(!gh(['api',`repos/${repo}`]).private||gh(['api',`repos/${repo}/actions/permissions`]).enabled)throw Error('Private / Actions safety check failed');
let fields=gh(['project','field-list',String(receipt.project.number),'--owner','ju0o','--format','json']).fields;
for(const [name,type,options] of [['우선순위','SINGLE_SELECT','긴급 (P0),높음 (P1),보통 (P2)'],['담당 역할','TEXT'],['실행 환경','TEXT'],['선행 작업','TEXT']])if(!fields.some(x=>x.name===name))gh(['project','field-create',String(receipt.project.number),'--owner','ju0o','--name',name,'--data-type',type,...(options?['--single-select-options',options]:[]),'--format','json']);
fields=gh(['project','field-list',String(receipt.project.number),'--owner','ju0o','--format','json']).fields;
mkdirSync('.qa/github-live',{recursive:true});const store=new Store('.qa/github-live/state.db');
const policy={write:true,testRepositories:[repo],testProjects:[project]},transport=new GhTransport(policy),box=new GitHubOutbox(store,policy,transport);
const plans=[['a','[GH-01] 합계 오류를 고치고 검증 결과를 연결한다','화면의 2 + 3 결과가 5로 표시되어야 합니다.'],['b','[GH-02] 사용자 선택을 기다려도 다른 작업은 계속된다','이 테스트 작업은 색상 선택을 기다립니다. 다른 프로젝트 작업은 계속되어야 합니다.'],['c','[GH-03] 앞 작업 정리 후 다음 작업을 자동 배정한다','GH-01 완료와 자원 반환 이후 다음 합계 검증을 실행합니다.']];
try {
  for(const [id,title,goal] of plans){const body=`**무슨 작업이었나.** 독립 하네스의 실제 연동을 확인하는 합성 테스트입니다.\n**사용자에게 무엇이 달라졌나.** ${goal}\n**직접 확인할 곳.** 이 Issue, 테스트 보드와 연결될 Draft PR. 현재 미배포.\n**왜 그 판정을 했나.** 사용자 승인 범위의 테스트를 시작하며 아직 완료 판정은 없습니다.\n**지금 실제 상태.** 테스트 전용 저장소에서만 진행합니다.\n**다음 단계와 내가 할 일.** Controller가 역할을 배정하고 증거를 등록합니다.\n\n## 왜 필요한가\n사용자가 CLI 세션을 찾아다니지 않고 진행 상태와 실패 원인을 확인할 수 있어야 합니다.\n\n## 사용자 흐름\nIssue 확인 → 카드 상태 확인 → 연결 PR의 전후 이미지와 실제 검사 확인.\n\n## 실제 완료 조건\n- 실제 역할 실행 또는 의도된 사용자 판단 대기 확인\n- 카드·사용자 정의 필드·PR 연결을 API로 재조회\n- 중복 생성 방지 및 소유 자원 반환 증거\n\n<details><summary>기술 명세</summary>\nTask=${id}; 실행 환경=MainPC Windows 격리 fixture. 전역 설정·운영 프로젝트·Actions 변경 없음.\n</details>`;box.enqueue(`live-issue-${id}`,{kind:'issue',repo,title,body,taskKey:`live-${id}`});}
  await box.flush();await box.flush();
  let all=[];
  for(let attempt=0;attempt<10;attempt++) {
    all=gh(['api',`repos/${repo}/issues?state=all&per_page=100`]);
    if(plans.every(([id])=>all.some(x=>x.body?.includes(`<!-- uah:live-issue-${id} -->`))))break;
    await delay(1000);await box.flush(); // reconcile eventual visibility; never recreate an uncertain issue
  }
  const issues=Object.fromEntries(plans.map(([id])=>{const matches=all.filter(x=>x.body?.includes(`<!-- uah:live-issue-${id} -->`));if(matches.length!==1)throw Error('Issue duplicate or missing');const x=matches[0];return [id,{number:x.number,id:x.node_id,url:x.html_url}];}));
  const status=fields.find(x=>x.name==='Status');if(!status)throw Error('Missing Status');
  const ready=status.options.find(x=>x.name==='Todo'),running=status.options.find(x=>x.name==='In Progress'),done=status.options.find(x=>x.name==='Done');if(!ready||!running||!done)throw Error('Unexpected Status schema');
  const bindings={};
  for(const [id,issue] of Object.entries(issues)) {
    bindings[id]={repo,project,content:issue.id,field:status.id,options:{ready:ready.id,running:running.id,waiting_human:ready.id,recovering:running.id,cleanup:running.id,done:done.id,cancelled:ready.id}};
    box.enqueue(`live-card-${id}`,{kind:'card',...bindings[id],option:ready.id});
    for(const [name,value] of [['담당 역할','기획'],['실행 환경','MainPC Windows / 격리 테스트'],['선행 작업',id==='c'?`#${issues.a.number}`:'없음']])box.enqueue(`live-field-${id}-${fields.find(x=>x.name===name).id}`,{kind:'field',repo,project,content:issue.id,field:fields.find(x=>x.name===name).id,value:{text:value}});
    const priority=fields.find(x=>x.name==='우선순위');box.enqueue(`live-priority-${id}`,{kind:'field',repo,project,content:issue.id,field:priority.id,value:{singleSelectOptionId:priority.options[0].id}});
  }
  await box.flush();await delay(1200);await box.flush();
  const rows=store.db.prepare("SELECT id,state,error FROM outbox WHERE state!='superseded'").all();if(rows.some(x=>x.state!=='done'))throw Error(JSON.stringify(rows));
  const config={policy,bindings,fields,issues,repo,project,projectUrl:receipt.project.url};writeFileSync('.qa/github-live/config.json',JSON.stringify(config,null,2));
  writeFileSync('docs/integration/evidence/github-issues-fields.json',JSON.stringify({at:new Date().toISOString(),config,outbox:rows,issueCount:all.length,duplicateReplay:'flush executed twice; exactly one per marker',status:'PASS'},null,2));console.log(JSON.stringify({issues,fields:fields.map(x=>x.name),outbox:rows.length,status:'PASS'}));
} finally {store.close();}
