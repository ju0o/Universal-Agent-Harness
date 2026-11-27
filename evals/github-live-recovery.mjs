import {readFileSync,writeFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {Store} from '../dist/runtime/store.js';
import {GitHubOutbox,GhTransport,statusSync} from '../dist/runtime/github.js';
const config=JSON.parse(readFileSync('.qa/github-live/config.json','utf8')),repo=config.repo,project=config.project;
if(repo!=='ju0o/uah-integration-test-20261127'||project!=='PVT_kwHODH5ExM4Btah1')throw Error('Test scope mismatch');
const api=(endpoint,method='GET',body)=>{const r=spawnSync('gh',['api',endpoint,'--method',method,...(body?['--input','-']:[])],{input:body?JSON.stringify(body):undefined,encoding:'utf8',windowsHide:true,timeout:30000});if(r.status!==0)throw Error('GitHub request failed: '+endpoint);return r.stdout?JSON.parse(r.stdout):{};};
const graphql=(query,variables={})=>api('graphql','POST',{query,variables});
const notes=[];
for(const [id,issue] of Object.entries(config.issues)) {
  const marker=`<!-- uah-integration:review-${id}-v1 -->`;
  const body=`**무슨 작업이었나.** 승인된 비공개 테스트의 실제 실행 결과를 기록합니다.\n**사용자에게 무엇이 달라졌나.** ${id==='b'?'이 작업만 색상 판단을 기다리고 다른 작업은 계속 실행됐습니다.':'실제 검사와 정리가 끝났으며 연결 PR에서 결과를 확인할 수 있습니다.'}\n**직접 확인할 곳.** [Draft PR #4](https://github.com/${repo}/pull/4), [테스트 보드](${config.projectUrl}). 미배포입니다.\n**왜 그 판정을 했나.** Codex 테스트 조정자가 실제 Claude 역할 실행·불변 검증기·Job 종료 증거를 확인했습니다. 독립 코드 검토는 아직입니다.\n**지금 실제 상태.** ${id==='b'?'의도된 판단 대기입니다. 이 예제를 위해 사용자가 실제 선택할 필요는 없습니다.':'테스트 완료 상태입니다. 상태 불일치 복구 시험을 위해 카드만 잠시 대기로 바꾼 뒤 검증된 완료 상태로 돌립니다.'}\n**다음 단계와 내가 할 일.** 테스트 보드 상태를 재조회하고 복구 결과를 기록합니다. 운영 적용·병합은 하지 않습니다.\n\n${marker}`;
  const existing=api(`repos/${repo}/issues/${issue.number}/comments?per_page=100`).find(x=>x.body?.includes(marker));
  notes.push(existing?.html_url??api(`repos/${repo}/issues/${issue.number}/comments`,'POST',{body}).html_url);
}
const fetched=graphql('query($id:ID!){node(id:$id){... on ProjectV2{public fields(first:100){nodes{... on ProjectV2SingleSelectField{id name options{id name color description}}}}}}}',{id:project}).data.node;
if(fetched.public)throw Error('Test project became public');
const status=fetched.fields.nodes.find(x=>x.name==='Status'),rename={Todo:'대기','In Progress':'진행 중',Done:'완료'};
const options=status.options.map(x=>({id:x.id,name:rename[x.name]??x.name,color:x.color,description:x.description??''}));
if(!options.some(x=>x.name==='판단 대기'))options.push({name:'판단 대기',color:'PURPLE',description:'이 테스트 작업만 사용자 판단을 기다립니다.'});
const updated=graphql('mutation($field:ID!,$options:[ProjectV2SingleSelectFieldOptionInput!]!){updateProjectV2Field(input:{fieldId:$field,singleSelectOptions:$options}){projectV2Field{... on ProjectV2SingleSelectField{id name options{id name}}}}}',{field:status.id,options});if(updated.errors)throw Error(JSON.stringify(updated.errors));
const changed=updated.data.updateProjectV2Field.projectV2Field.options,option=name=>changed.find(x=>x.name===name).id;
for(const binding of Object.values(config.bindings))binding.options={ready:option('대기'),running:option('진행 중'),cleanup:option('진행 중'),recovering:option('판단 대기'),waiting_human:option('판단 대기'),done:option('완료'),cancelled:option('대기')};
writeFileSync('.qa/github-live/config.json',JSON.stringify(config,null,2));
const store=new Store('.qa/github-live/state.db'),transport=new GhTransport(config.policy),box=new GitHubOutbox(store,config.policy,transport),sync=statusSync(box,config.bindings);
try {
  for(const task of store.tasks()){store.event(task.id,'test_status_mapping',{reason:'preserve existing option IDs; add explicit human-wait status'});sync(task);}
  await box.flush();await delay(1200);await box.flush();
  const binding=config.bindings.a,expected={kind:'card',repo,project,content:binding.content,field:binding.field,option:binding.options.done};
  if(!await transport.find('expected',expected))throw Error('Initial done state missing');
  await transport.apply('controlled-drift',{...expected,option:binding.options.ready});
  let observedDrift=false;for(let i=0;i<8;i++){if(!await transport.find('expected',expected)){observedDrift=true;break;}await delay(700);}
  if(!observedDrift)throw Error('Drift not observed');await box.flush();await delay(1200);await box.flush();
  const restored=await transport.find('expected',expected);if(!restored)throw Error('Controller state was not restored');
  const waiting=config.bindings.b,waitingObserved=await transport.find('waiting',{kind:'card',repo,project,content:waiting.content,field:waiting.field,option:waiting.options.waiting_human});if(!waitingObserved)throw Error('Human waiting card missing');
  const negative=spawnSync('gh',['api','graphql','--input','-'],{input:JSON.stringify({query:'query {node(id:"UAH_INTENTIONALLY_INVALID_TEST_ID"){id}}'}),encoding:'utf8',windowsHide:true,timeout:30000});
  const invalid=JSON.parse(negative.stdout);if(negative.status===0||!invalid.errors)throw Error('Expected real GraphQL nonzero exit and error body');
  const links=graphql('query {repository(owner:"ju0o",name:"uah-integration-test-20261127"){pullRequest(number:4){url isDraft closingIssuesReferences(first:10){nodes{number}}}}}').data.repository.pullRequest;
  if(!links.isDraft||links.closingIssuesReferences.nodes.length!==2)throw Error('PR/Issue linking failed');
  const rows=store.db.prepare("SELECT id,state,error FROM outbox WHERE state!='superseded'").all();
  const evidence={at:new Date().toISOString(),status:'PASS',kind:'ACTUAL_GITHUB_API',notes,observedDrift,restored,humanWaitingCardVerified:waitingObserved,statusOptions:changed,invalidQueryExit:negative.status,invalidQueryError:invalid.errors.map(x=>({type:x.type,message:x.message})),prLinkage:links,outbox:rows,limitations:['No network adapter was disconnected; network outage remains injected mock','Private GitHub web UI image rendering not inspected']};
  writeFileSync('docs/integration/evidence/github-recovery.json',JSON.stringify(evidence,null,2));console.log(JSON.stringify({status:'PASS',observedDrift,restored,humanWaitingCardVerified:waitingObserved,linkedIssues:links.closingIssuesReferences.nodes}));
} finally{store.close();}
