import {readFileSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {runManaged} from '../dist/runtime/managed-process.js';
import {Store} from '../dist/runtime/store.js';
import {GitHubOutbox,GhTransport} from '../dist/runtime/github.js';
const fixture=JSON.parse(readFileSync('.qa/integration-live.json','utf8')),config=JSON.parse(readFileSync('.qa/github-live/config.json','utf8'));
const relay=JSON.parse(readFileSync('docs/integration/evidence/live-relay.json','utf8'));if(relay.status!=='PASS')throw Error('Actual relay must pass before publishing completion evidence');
const repo=config.repo;if(repo!=='ju0o/uah-integration-test-20261127')throw Error('Test scope mismatch');
const api=(endpoint,method='GET',body)=>{const r=spawnSync('gh',['api',endpoint,'--method',method,...(body?['--input','-']:[])],{input:body?JSON.stringify(body):undefined,encoding:'utf8',windowsHide:true,timeout:30000});if(r.status!==0)throw Error('GitHub request failed: '+endpoint);return r.stdout?JSON.parse(r.stdout):{};};
if(!api(`repos/${repo}`).private||api(`repos/${repo}/actions/permissions`).enabled)throw Error('Privacy / Actions check failed');
const evidence=resolve('docs/integration/evidence');
const capture=await runManaged(process.execPath,[resolve('evals/capture-fixture.mjs'),fixture.workspaces.alpha,join(evidence,'after.png'),'5'],{cwd:fixture.root,controlRoot:join(fixture.root,'capture-jobs'),env:{...process.env,UAH_PLAYWRIGHT_MODULE:'C:/Users/user/.agents/skills/program-explainer-motion/node_modules/playwright-core'},timeoutMs:30000});
if(capture.exitCode!==0||!capture.allExited)throw Error('After screenshot failed');
const after={...JSON.parse(capture.stdout),allExited:capture.allExited,sha256:createHash('sha256').update(readFileSync(join(evidence,'after.png'))).digest('hex')};
writeFileSync(join(evidence,'after-capture.json'),JSON.stringify(after,null,2));
const initial=api(`repos/${repo}/contents/README.md`,'PUT',{message:'독립 연동 테스트 저장소를 준비한다',content:Buffer.from('# UAH 비공개 연동 시험\n\n사용자가 승인한 합성 테스트입니다. 운영 적용·Actions·배포는 하지 않습니다.\n').toString('base64')}).commit.sha;
const commitFiles=(parent,files,message)=>{
  const tree=files.map(([path,content])=>({path,mode:'100644',type:'blob',sha:api(`repos/${repo}/git/blobs`,'POST',{content:Buffer.from(content).toString('base64'),encoding:'base64'}).sha}));
  const base=api(`repos/${repo}/git/commits/${parent}`).tree.sha;
  const madeTree=api(`repos/${repo}/git/trees`,'POST',{base_tree:base,tree}).sha;
  return api(`repos/${repo}/git/commits`,'POST',{message,tree:madeTree,parents:[parent]}).sha;
};
const main=commitFiles(initial,[['app.js',fixture.broken],['index.html',readFileSync(join(fixture.workspaces.alpha,'index.html'))],['package.json','{"private":true,"type":"commonjs"}'],['evidence/before.png',readFileSync(join(evidence,'before.png'))]],'수정 전 합계 예제와 실제 화면을 기록한다');
api(`repos/${repo}/git/refs/heads/main`,'PATCH',{sha:main,force:false});
const head=commitFiles(main,[['app.js',readFileSync(join(fixture.workspaces.alpha,'app.js'))],['evidence/after.png',readFileSync(join(evidence,'after.png'))],['evidence/verification.json',JSON.stringify({kind:relay.kind,status:relay.status,trace:relay.trace,peakConcurrent:relay.peakConcurrent,duplicateAssignmentRejected:relay.duplicateAssignmentRejected,controlledFaultInjected:relay.controlledFaultInjected,after},null,2)]],'합계 오류를 수정하고 실제 릴레이 검증 증거를 추가한다');
api(`repos/${repo}/git/refs`,'POST',{ref:'refs/heads/test/integration-fix',sha:head});
writeFileSync('.qa/github-live/published-commits.json',JSON.stringify({repo,main,head},null,2));
const beforeUrl=`https://github.com/${repo}/blob/${head}/evidence/before.png?raw=true`,afterUrl=`https://github.com/${repo}/blob/${head}/evidence/after.png?raw=true`;
const body=`**무슨 작업이었나.** 독립 테스트에서 합계 오류와 역할 릴레이를 검증했습니다.\n**사용자에게 무엇이 달라졌나.** 2 + 3의 표시가 -1에서 5로 바뀌고, 실제 검사 결과가 카드와 연결됩니다.\n**직접 확인할 곳.** 아래 전후 이미지와 검증 기록을 확인하세요. 미배포입니다.\n**왜 그 판정을 했나.** 구현자의 실제 Claude 실행·불변 검증기·프로세스 회수 증거로 테스트 범위 통과를 확인했습니다. 독립 검토는 별도입니다.\n**지금 실제 상태.** 테스트 전용 Draft PR이며 병합·운영 적용은 하지 않았습니다.\n**다음 단계와 내가 할 일.** ChatGPT 독립 검토 후 지적을 수정합니다.\n\n## 무엇이 달라졌는가?\n합계를 바로잡고 QA 실패→Builder 수정→재검증→Cleanup→다음 Issue 흐름을 확인했습니다. QA 실패는 코드 경계에서 명시적으로 주입한 합성 결함으로 유발했습니다.\n\n## Before / After\n조건: 960×640, 배율 1, ko-KR, 동일 입력 2와 3, 동일 HTML·headless Chromium 153.0.8010.12.\n\n![수정 전 실제 화면](${beforeUrl})\n\n![수정 후 실제 화면](${afterUrl})\n\n## 직접 사용해 볼 Preview URL\n미배포. 이 비공개 저장소의 예제와 이미지를 확인할 수 있습니다.\n\n## 실제 검증 결과\n기획→구현→QA 실패→재구현→QA 통과→정리→다음 Issue 완료. 다른 프로젝트는 의도된 사용자 판단 대기 상태입니다. [실제 기록](https://github.com/${repo}/blob/${head}/evidence/verification.json).\n\n## 사용자가 확인하거나 결정할 것\n운영 적용은 별도 승인 대상입니다. 이 PR은 자동 병합하지 않습니다.\n\nCloses #${config.issues.a.number}\nCloses #${config.issues.c.number}\n\n<details><summary>기술 검증 기록</summary>\n테스트 head: ${head}. 실제 모델과 실제 API를 사용했으며 인증값·개인 세션은 게시하지 않았습니다.\n</details>`;
const store=new Store('.qa/github-live/state.db'),transport=new GhTransport(config.policy),box=new GitHubOutbox(store,config.policy,transport);
try {
  const operation={kind:'pr',repo,title:'합계 오류 수정과 실제 역할 릴레이를 확인한다',body,head:'test/integration-fix',base:'main',issue:config.issues.a.number};
  box.enqueue('live-pr-one',operation);await box.flush();await delay(1200);await box.flush();
  if(box.enqueue('live-pr-new-key',operation)!=='live-pr-one')throw Error('Logical PR dedupe failed');
  const issue=JSON.parse(store.db.prepare("SELECT payload FROM outbox WHERE id='live-issue-a'").get().payload);if(box.enqueue('live-issue-new-key',issue)!=='live-issue-a')throw Error('Logical Issue dedupe failed');
  await box.flush();
  const prs=api(`repos/${repo}/pulls?state=all`);if(prs.length!==1||!prs[0].draft)throw Error('Expected exactly one Draft PR');
  const images=[];for(const name of ['before','after']){const remote=api(`repos/${repo}/contents/evidence/${name}.png?ref=${head}`);const bytes=Buffer.from(remote.content,'base64'),local=readFileSync(join(evidence,`${name}.png`));if(!bytes.equals(local))throw Error('Uploaded image differs');images.push({name,sha256:createHash('sha256').update(bytes).digest('hex'),bytes:bytes.length,url:name==='before'?beforeUrl:afterUrl});}
  writeFileSync(join(evidence,'github-pr-media.json'),JSON.stringify({at:new Date().toISOString(),status:'PASS',repo,main,head,pr:prs[0].html_url,draft:true,prCount:prs.length,images,method:'actual headless screenshots committed to approved private repo and embedded in PR Markdown; authenticated Contents API byte match verified',githubWebImageRendering:'NOT_TESTED: no authenticated isolated browser session; API registration and bytes verified',duplicateIssueAndPrPrevented:true},null,2));
  console.log(JSON.stringify({status:'PASS',pr:prs[0].html_url,head,images:images.map(x=>({name:x.name,bytes:x.bytes}))}));
} finally {store.close();}
