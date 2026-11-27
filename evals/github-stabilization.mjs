import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {Store} from '../dist/runtime/store.js';
import {GitHubOutbox,GhTransport} from '../dist/runtime/github.js';
const config=JSON.parse(readFileSync('.qa/github-live/config.json','utf8')),repo=config.repo,project=config.project;
if(repo!=='ju0o/uah-integration-test-20261127'||project!=='PVT_kwHODH5ExM4Btah1')throw Error('Unauthorized target');
const api=(endpoint,body,method)=>{const r=spawnSync('gh',['api',endpoint,...(body?['--method',method??'POST','--input','-']:[])],{input:body?JSON.stringify(body):undefined,encoding:'utf8',windowsHide:true,timeout:30000});if(r.status!==0)throw Error('GitHub API failed');const result=JSON.parse(r.stdout);if(result.errors)throw Error('GraphQL errors');return result;};
if(!api(`repos/${repo}`).private||api(`repos/${repo}/actions/permissions`).enabled)throw Error('Private / Actions requirement');
const pr=api(`repos/${repo}/pulls/4`);if(pr.merged||!pr.draft)throw Error('Expected unmerged draft PR');
const imageSection=/!\[수정 전 실제 화면\]\(([^\n]+)\)\s*!\[수정 후 실제 화면\]\(([^\n]+)\)/;
let body=pr.body;if(imageSection.test(body))body=body.replace(imageSection,(_m,before,after)=>`| Before — 수정 전 | After — 수정 후 |\n|---|---|\n| ![수정 전 실제 화면](${before}) | ![수정 후 실제 화면](${after}) |`);
if(!body.includes('<!-- uah-stages -->'))body+='\n\n<!-- uah-stages -->\n## 완료 단계 구분\n| 단계 | 실제 상태 | 근거 |\n|---|---|---|\n| 구현 | 완료 | 연결된 실제 코드 변경 |\n| 검증 | 테스트 범위 완료 | 실제 실행·원본 이미지; 사용자가 해당 GitHub 자료를 독립 확인했다고 전달 |\n| 병합 | 미병합 | 현재 Draft PR, merged=false |\n| 배포 | 미배포 | 테스트 범위에서 배포하지 않음 |\n\n하네스 전체 소스의 독립 승인은 아직 완료되지 않았습니다.\n';
if(body!==pr.body)api(`repos/${repo}/pulls/4`,{body},'PATCH');
const store=new Store('.qa/stabilization/github.db'),policy=config.policy,transport=new GhTransport(policy),box=new GitHubOutbox(store,policy,transport);
const query='query($id:ID!){node(id:$id){... on ProjectV2{public fields(first:100){nodes{... on ProjectV2Field{id name dataType}}} items(first:100){nodes{id content{... on Issue{number}} fieldValues(first:100){nodes{... on ProjectV2ItemFieldTextValue{text field{... on ProjectV2FieldCommon{id name}}} ... on ProjectV2ItemFieldSingleSelectValue{name optionId field{... on ProjectV2FieldCommon{id name}}}}}}}}}}';
const read=()=>api('graphql',{query,variables:{id:project}}).data.node;
try {
 let board=read();if(board.public)throw Error('Private Project required');
 for(const name of ['구현 상태','검증 상태','병합 상태','배포 상태'])if(!board.fields.nodes.some(x=>x.name===name))api('graphql',{query:'mutation($id:ID!,$name:String!){createProjectV2Field(input:{projectId:$id,dataType:TEXT,name:$name}){projectV2Field{... on ProjectV2Field{id}}}}',variables:{id:project,name}});
 board=read();
 for(const [id,binding] of Object.entries(config.bindings))for(const [name,text] of [['구현 상태',id==='b'?'사용자 선택 대기':'완료'],['검증 상태',id==='b'?'대기':'테스트 범위 완료'],['병합 상태','미병합'],['배포 상태','미배포']])box.enqueue(`${id}-${board.fields.nodes.find(f=>f.name===name).id}`,{kind:'field',repo,project,content:binding.content,field:board.fields.nodes.find(f=>f.name===name).id,value:{text}});
 await box.flush();
 const a=config.bindings.a;const card={kind:'card',repo,project,content:a.content,field:a.field,option:a.options.running};box.enqueue('a-stabilization-running',card);await box.flush();const runningVerified=await transport.find('a-stabilization-running',card);
 const done={...card,option:a.options.done};box.enqueue('a-stabilization-done',done);await box.flush();const doneVerified=await transport.find('a-stabilization-done',done);
 const final=read(),updated=api(`repos/${repo}/pulls/4`),fieldsVerified=final.items.nodes.every(item=>['구현 상태','검증 상태','병합 상태','배포 상태'].every(name=>item.fieldValues.nodes.some(x=>x.field?.name===name&&typeof x.text==='string')));
 const evidence={at:new Date().toISOString(),kind:'ACTUAL_GITHUB_API',status:runningVerified&&doneVerified&&fieldsVerified?'PASS':'FAIL',pr:updated.html_url,prDraft:updated.draft,prMerged:updated.merged,sideBySideTable:updated.body.includes('| Before — 수정 전 | After — 수정 후 |'),runningVerified,doneVerified,fieldsVerified,board:final,actionsEnabled:false,independentReview:'User reports GitHub test artifacts independently inspected; full harness source approval pending'};
 writeFileSync('docs/stabilization/evidence/github-stages.json',JSON.stringify(evidence,null,2));console.log(JSON.stringify({status:evidence.status,runningVerified,doneVerified,fieldsVerified,sideBySideTable:evidence.sideBySideTable}));
 if(evidence.status!=='PASS')process.exitCode=1;
}finally{store.close();}
