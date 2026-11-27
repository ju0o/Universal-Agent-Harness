# Terra 작업 폴더 정리 독립 검토 — 결함 수정 확인

1. **무슨 작업이었나.** 작업 폴더 정리가 미완료 작업과 보존 자료를 지키는지 독립 검토했다.
2. **사용자에게 무엇이 달라졌나.** 최초 후보에서는 실행 중인 작업 폴더가 직접 호출로 삭제됐으나, 담당자의 수정 후보는 이를 거부하고 소유 기록을 유지한다.
3. **직접 확인할 곳.** [검토 대상 PR #16](https://github.com/ju0o/Universal-Agent-Harness/pull/16)과 아래 재현 표·원본 기록을 확인할 수 있다. 시각 증거 미제공 — 코드 검토이며 미배포다.
4. **왜 그 판정을 했나.** Astra가 합성 삭제 두 경우를 재현해 수정 요청했고, 수정 후 같은 보존 조건과 추가 회귀를 실행하여 검토한 정리 경로의 통과를 확인했다.
5. **지금 실제 상태.** 수정은 Terra 개발 커밋에 있으며 이 검토는 소스를 바꾸지 않았다. 조정자의 통합·전체 제품 승인·배포를 대신하지 않는다.
6. **다음 단계와 내가 할 일.** 조정자가 수정 커밋과 이 검토를 통합 판단에 사용하고 Terra는 나머지 화면 검증을 이어간다. 사용자 할 일 없음 — 자동 진행.

<details>
<summary>기술 기록 · 대상과 소유권 · 판정 범위</summary>

- 검토 작업: `task_84bc420aa3e3`, Dispatch `ctx_c2882659ac77`, Astra 단독. 추가 agent 없음.
- 최초 대상: `859fc1b62a114ce1474f8cff2eafac99fa0f6045` — **REQUEST_CHANGES**, P1 한 건.
- Terra의 재검토 요청 `msg_f07d610238df`로 추가 확인한 수정 대상: `4ba222cc58094eb2cf0f38fa516894e4662f8eb5` — **검토한 Cleanup 범위 통과, P1 해소**.
- 수정 SHA의 `panel.ts`, 화면/PTY 변경 전체는 이 독립 검토 범위가 아니다. 최초 SHA의 결과를 수정 SHA 결과로 덮어쓰지 않는다.
- Worktree: `C:\Users\user\orca\workspaces\Universal-Agent-Harness\uah-final-astra-20261127`.
- branch: `ju0o/uah-final-astra-20261127`; 초기 HEAD: `ffa27b93619ccdc4455b3d9df60f82fecb0419e3`.
- 시작 상태: tracked/staged/untracked 깨끗함. 기존 ignored `.qa/`, `dist/`, `node_modules/` 보존.
- 공통 Git 디렉터리 `F:/Universal-Agent-Harness/.git`와 조정자 소유권 기록을 읽었으며 수정하지 않았다. 다른 Worktree에는 쓰지 않았다.
- 수정 소유 파일은 이 ASCII 이름의 문서 한 개뿐이다. 대상 소스는 `git show`로 읽고 새 ignored 합성 디렉터리에서만 실행했다.
- 환경: Windows, Node `v22.22.2`, Git `2.55.0.windows.3`; 최종 자원 확인 시각 `2026-11-27T21:24:51+09:00`.

</details>

<details open>
<summary>P1 근거와 수정 확인</summary>

최초 SHA의 [requireOwnership](https://github.com/ju0o/Universal-Agent-Harness/blob/859fc1b62a114ce1474f8cff2eafac99fa0f6045/runtime/cleanup.ts#L17)은 등록 resource의 task/lease/kind/path/identity와 현재 lease만 검사했다. [cleanupWorktree](https://github.com/ju0o/Universal-Agent-Harness/blob/859fc1b62a114ce1474f8cff2eafac99fa0f6045/runtime/cleanup.ts#L53)는 진입 시와 제거 전 이를 호출하지만 task 상태나 남은 owned process를 검사하지 않았다. [applyCleanup](https://github.com/ju0o/Universal-Agent-Harness/blob/859fc1b62a114ce1474f8cff2eafac99fa0f6045/runtime/cleanup-inspector.ts#L48)의 snapshot 검사만으로는 직접 API 호출을 보호할 수 없다.

완전 합성 저장소에 A→B 커밋을 만들고, 깨끗한 detached Worktree는 A, `refs/remotes/origin/main`은 B, `origin/HEAD`는 origin/main으로 설정했다. 현재 lease의 owned Worktree와 `reviewed=true`를 넘긴 직접 호출은 다음과 같았다.

| 직접 API 조건 | 최초 859fc1b | 수정 4ba222c |
|---|---|---|
| task=running, owned process 없음 | `released`, 폴더 사라짐 | `worktree task is not inactive for this lease`, 폴더 존재·resource=owned |
| task=cleanup, owned process 1개 남음 | `released`, 폴더 사라짐 | `owned task processes remain`, 폴더 존재·resource=owned |

두 번째 조건은 실행 중 `Store.own(process)`를 호출한 뒤 `Store.result(...)`로 cleanup에 진입하는 공개 API 순서로도 다시 재현했다. 실제 OS agent를 실행하지 않았고, 종료가 증명되지 않은 합성 process resource를 남겼다. 최초 진단 프로그램의 exit 0은 예상한 결함을 재현했다는 뜻이며 제품의 보존 성공이 아니다.

수정 SHA는 [requireInactiveWorktree](https://github.com/ju0o/Universal-Agent-Harness/blob/4ba222cc58094eb2cf0f38fa516894e4662f8eb5/runtime/cleanup.ts#L22)를 추가하여 같은 lease, cleanup/recovering 상태, task의 owned process 없음까지 검사한다. [진입부](https://github.com/ju0o/Universal-Agent-Harness/blob/4ba222cc58094eb2cf0f38fa516894e4662f8eb5/runtime/cleanup.ts#L58)와 [제거 전 재검사](https://github.com/ju0o/Universal-Agent-Harness/blob/4ba222cc58094eb2cf0f38fa516894e4662f8eb5/runtime/cleanup.ts#L73)에 모두 적용되며, 기존 소유권·HEAD·dirty·통합 기준 재확인을 유지한다. 별도 helper이므로 기존 temporary resource 정리 계약을 일괄 변경하지 않는다.

새 [직접 API 회귀](https://github.com/ju0o/Universal-Agent-Harness/blob/4ba222cc58094eb2cf0f38fa516894e4662f8eb5/evals/cleanup-inspector.test.ts#L18)는 running, owned process, 마지막 검사 시 state/lease 변경, 마지막 검사 시 process 추가를 검증한다. 상태 변경 주입은 합성 Store의 읽기 경계에 제한됐으며 실제 동시 운영 프로세스를 조작하지 않았다. 기존 core의 dirty fixture는 cleanup 상태로 진입하도록 조정했지만 파일 존재·preserved assertion을 유지한다.

기존 running wrapper 회귀에 대한 최초 메시지 설명을 정정했다. 해당 검사는 integrationRef가 없어도 `resource.status === 'owned'` assertion 때문에 wrapper guard 우회를 감지한다. 다만 직접 API의 유효한 통합 경로를 실행하지 않았으며, 수정 SHA는 wrapper에도 유효한 ref를 부여하고 직접 API 회귀를 별도로 추가했다.

- 수정 요청: Terra 활성 Dispatch `ctx_7a87b327122e`, `msg_23a178b41c28`.
- 기존 wrapper 검사 설명 정정: `msg_21c0d6456081`.
- 수정 SHA의 독립 재검증 결과 전달: `msg_55c42791dbf4`.

</details>

<details>
<summary>보존 조건별 실제 실행 결과와 통합 기준의 의미</summary>

아래는 같은 구조의 새 합성 fixture 14개를 각 SHA에서 실행한 결과다. 최초에는 보호 실패 2개와 보존 12개, 수정 후에는 14개 모두 폴더가 보존됐다. 정상 제거 경로는 별도의 기존 선택 회귀에서 확인했다.

| 조건 | 최초 859fc1b | 수정 4ba222c |
|---|---|---|
| running 직접 API | 삭제 — 결함 | 거부, owned 유지 |
| cleanup + owned process 직접 API | 삭제 — 결함 | 거부, owned 유지 |
| running wrapper | 보존, owned 유지 | 동일 |
| cleanup + owned process wrapper | 보존, owned 유지 | 동일 |
| tracked 파일 수정 | 보존, preserved | 동일 |
| untracked 파일 | 보존, preserved | 동일 |
| ignored 파일 | 보존, preserved | 동일 |
| origin/feature에만 게시된 미병합 커밋 | unmerged, 보존 | 동일 |
| 별도 clone의 common-dir | unknown, 보존 | 동일 |
| 명시적 integrationRef 없음 | unknown, 보존 | 동일 |
| origin/HEAD가 feature를 기본으로 지목 | unknown, 보존 | 동일 |
| 정리 대상이 local main 브랜치 | unknown, 보존 | 동일 |
| 진입 전 lease 교체 | 오류, 폴더·owned 유지 | 동일 |
| 제거 전 소유권 검사에서 lease 교체 | 오류, 폴더·owned 유지 | 동일 |

[worktreeIntegration](https://github.com/ju0o/Universal-Agent-Harness/blob/4ba222cc58094eb2cf0f38fa516894e4662f8eb5/runtime/cleanup.ts#L38)은 명시적 `refs/remotes/origin/main` 또는 `refs/remotes/origin/master`, 같은 canonical common-dir, 일치하는 local origin/HEAD, 기준 commit의 유효성, 소유 HEAD의 ancestry를 요구한다. HEAD나 feature ref를 직접 기준으로 넘기는 경우도 기존 회귀가 거부를 확인했다. origin의 임의 remote ref에 게시됐다는 사실만으로 제거하는 이전 문제는 이 조건들로 막힌다.

이 증거는 **로컬 원격 추적 ref를 신뢰할 수 있다는 전제**에 한정된다. 함수는 원격 서버를 조회하거나 fetch하지 않으므로 ref의 최신성, 실제 원격 기본 브랜치, 이미 승인된 통합 여부를 독립 증명하지 않는다. 강제 변경되거나 잘못 지정된 local ref를 신뢰해도 안전하다는 결론은 내리지 않는다. 이 제한은 대상 SHA의 Terra HANDOFF와 ONE-PAGE에도 명시돼 있다. master는 코드상 동일 허용 조건을 확인했으며, 이번 실행 fixture의 정상 기준은 main이다.

상태·lease·프로세스 재검사는 중요한 방어이나 여러 Git 명령과 SQLite 읽기 전체가 원자적 작업인 것은 아니다. 이번 결과는 주입한 재검사 경계와 정상 task/resource 계약을 확인한 것이며, 마지막 읽기 이후 외부 임의 쓰기에 대한 절대적인 동시성 증명은 아니다.

[CLI worktree 분기](https://github.com/ju0o/Universal-Agent-Harness/blob/4ba222cc58094eb2cf0f38fa516894e4662f8eb5/runtime/cli.ts#L44)는 `--inspect|--reviewed [--integrated-ref REF]` 형태를 제한한다. `--inspect`는 읽기 전용 snapshot을 출력하고, `--reviewed`는 wrapper를 거친다. 실제 CLI 회귀는 inspect 후 event 수와 owned 상태 불변, ref 없는 reviewed 보존, 유효 ref 있는 reviewed 제거를 확인했다. [help](https://github.com/ju0o/Universal-Agent-Harness/blob/4ba222cc58094eb2cf0f38fa516894e4662f8eb5/runtime/cli.ts#L70)도 같은 인자를 설명한다.

</details>

<details>
<summary>실행 명령 · 원본 결과 · 실행하지 않은 범위</summary>

원본 루트: `.qa/astra-terra-review-84bc420aa3e3/` (Astra Worktree 내부, ignored). 각 후보의 runtime 41개와 검사 3개를 해당 SHA의 `git show`로 읽고 TypeScript `transpileModule`로 새 디렉터리에 변환했다. 이 과정은 semantic typecheck나 전체 build를 대신하지 않는다.

| 실행 | 결과 | 원본 |
|---|---|---|
| 최초 SHA 선택 회귀 | 9 tests, pass 9, fail 0, skipped 0; 20,746 ms | `existing-tests.txt` |
| 최초 SHA 합성 조건 진단 | 14 조건 중 보존 실패 2 | `reproduction.json` |
| 최초 SHA 공개 API만 사용한 두 결함 재현 | 2건 모두 삭제, 진단 exit 0 | `public-api-reproduction.json` |
| 수정 SHA 선택 회귀 | 13 tests, pass 13, fail 0, skipped 0; exit 0; 40,792 ms | `fixed-4ba222c/existing-tests.txt` |
| 수정 SHA 합성 조건 재검증 | 14/14 폴더 보존, exit 0 | `fixed-4ba222c/reproduction.json` |

각 디렉터리의 `source.json`은 정확한 SHA와 추출 파일 목록을 기록한다. 선택식에 맞지 않는 검사는 실행하지 않았으며 skipped 0이 전체 suite 수행을 뜻하지 않는다. 기존 9개는 Cleanup 7개, core dirty 1개, followup 정상 정리 1개이고 수정 후보에는 직접 API 검사 4개가 추가됐다. SQLite experimental warning만 stderr에 있었고 실패로 숨긴 오류는 없다.

후보 추출 디렉터리에서 실행한 PowerShell 명령:

```powershell
$env:TEMP = (Join-Path (Get-Location).Path 'tmp')
$env:TMP = $env:TEMP
# 최초 SHA
node --test --test-concurrency=1 --test-name-pattern='worktree|integration|feature masquerading' dist/evals/cleanup-inspector.test.js dist/evals/core.test.js dist/evals/followup.test.js > existing-tests.txt 2>&1
# 수정 SHA의 별도 디렉터리
node --test --test-concurrency=1 --test-name-pattern='worktree|integration|feature masquerading|direct cleanup' dist/evals/cleanup-inspector.test.js dist/evals/core.test.js dist/evals/followup.test.js > existing-tests.txt 2>&1
```

두 후보의 TAP 종료 집계 요약(원문은 위 파일에 보존):

```text
859fc1b: tests 9 / pass 9 / fail 0 / cancelled 0 / skipped 0 / todo 0
4ba222c: tests 13 / pass 13 / fail 0 / cancelled 0 / skipped 0 / todo 0
```

전체 Windows/WSL suite, 실제 agent 모델 호출, 네트워크 GitHub/SSH, 배포, 전체 UI·PTY 검증은 실행하지 않았다. Terra가 보고한 76개 통과는 이 문서의 독립 실행 수에 합산하지 않는다.

</details>

<details>
<summary>재현용 소스 — 실제 실행한 수정 SHA 추출과 14조건 진단</summary>

아래 첫 프로그램은 Astra Worktree를 cwd로 `node --input-type=module`의 표준 입력에 전달했다. 이미 존재하는 출력 디렉터리는 덮어쓰지 않으므로 재실행 시 새 이름을 선택한다. 다음 프로그램은 생성된 디렉터리를 cwd로 같은 방식으로 실행했다. 두 프로그램은 새 합성 저장소만 사용한다.

```javascript
import fs from 'node:fs';
import path from 'node:path';
import cp from 'node:child_process';
import ts from 'typescript';
const sha='4ba222cc58094eb2cf0f38fa516894e4662f8eb5';
const out=path.resolve('.qa/astra-terra-review-84bc420aa3e3/fixed-4ba222c');
if(fs.existsSync(out))throw Error('new fixture path must be unused');
fs.mkdirSync(out,{recursive:true});
const git=(...args)=>cp.execFileSync('git',args,{encoding:'utf8',windowsHide:true});
const files=git('ls-tree','-r','--name-only',sha,'runtime').trim().split(/\r?\n/).filter(x=>x.endsWith('.ts'));
files.push('evals/cleanup-inspector.test.ts','evals/core.test.ts','evals/followup.test.ts');
for(const file of files){const source=git('show',sha+':'+file);const result=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022},fileName:file});const target=path.join(out,'dist',file.replace(/\.ts$/,'.js'));fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,result.outputText);}
fs.mkdirSync(path.join(out,'tmp'));fs.writeFileSync(path.join(out,'package.json'),JSON.stringify({type:'module',private:true}));
fs.writeFileSync(path.join(out,'source.json'),JSON.stringify({sha,files,method:'git show exact SHA + TypeScript transpileModule; no source edits'},null,2));
console.log(JSON.stringify({sha,out,modules:files.length}));
```

```javascript

import fs from "node:fs";
import path from "node:path";
import cp from "node:child_process";
import assert from "node:assert/strict";
import {Store} from "./dist/runtime/store.js";
import {cleanupWorktree,worktreeIntegration} from "./dist/runtime/cleanup.js";
import {applyCleanup} from "./dist/runtime/cleanup-inspector.js";
const fixtureRoot=path.resolve("tmp");
const rows=[];
function fixture(name){
 const root=fs.mkdtempSync(path.join(fixtureRoot,name+"-"));
 assert(path.resolve(root).startsWith(fixtureRoot+path.sep));
 const repo=path.join(root,"repo"),tree=path.join(root,"tree");
 const git=(cwd,...args)=>cp.execFileSync("git",["-c","core.hooksPath="+path.join(root,"no-hooks"),"-c","user.name=Synthetic Review","-c","user.email=review@invalid","-C",cwd,...args],{encoding:"utf8",windowsHide:true,stdio:["ignore","pipe","pipe"],env:{...process.env,GIT_CONFIG_NOSYSTEM:"1",GIT_CONFIG_GLOBAL:path.join(root,"no-config")}}).trim();
 fs.mkdirSync(repo);git(repo,"init","--quiet","-b","fixture-root");
 fs.writeFileSync(path.join(repo,"app.txt"),"baseline");fs.writeFileSync(path.join(repo,".gitignore"),"ignored.tmp\n");
 git(repo,"add","app.txt",".gitignore");git(repo,"commit","--quiet","--no-gpg-sign","-m","baseline");
 const head=git(repo,"rev-parse","HEAD");git(repo,"commit","--quiet","--allow-empty","--no-gpg-sign","-m","integrated");
 git(repo,"update-ref","refs/remotes/origin/main",git(repo,"rev-parse","HEAD"));git(repo,"symbolic-ref","refs/remotes/origin/HEAD","refs/remotes/origin/main");
 git(repo,"worktree","add","--quiet","--detach",tree,head);
 const store=new Store(path.join(root,"state.db"));store.project("p",repo);store.add({id:"t",project:"p",issue:"mock:review",prompt:"synthetic"});
 store.acquireController("synthetic-review");const task=store.claim("synthetic-review");
 let resource={id:"wt",task:"t",lease:task.lease,kind:"worktree",identity:head,path:tree,status:"owned"};store.own(resource);
 const done=()=>store.result({taskId:"t",lease:task.lease,role:task.role,outcome:"pass",changedFiles:[],commits:[],checks:[],failure:null,nextAction:"synthetic",cost:0,session:null});
 return {root,repo,tree,git,store,task,resource,done};
}
for(const name of ["running-core","cleanup-owned-process-core","running-wrapper","cleanup-owned-process-wrapper","dirty","untracked","ignored","unmerged","different-common","unknown","feature-default","local-main","changed-lease","lease-recheck"]){
 const f=fixture(name);let repo=f.repo,ref="refs/remotes/origin/main";
 try{
  if(name.includes("owned-process"))f.store.own({id:"active-process",task:"t",lease:f.task.lease,kind:"process",path:path.join(f.root,"process-proof"),identity:"synthetic-instance"});
  if(!name.startsWith("running"))f.done();
  if(name==="dirty")fs.writeFileSync(path.join(f.tree,"app.txt"),"unsaved user content");
  if(name==="untracked")fs.writeFileSync(path.join(f.tree,"new.txt"),"unsaved user content");
  if(name==="ignored")fs.writeFileSync(path.join(f.tree,"ignored.tmp"),"preserve ignored evidence");
  if(name==="unmerged"){
   fs.writeFileSync(path.join(f.tree,"app.txt"),"new feature");f.git(f.tree,"add","app.txt");f.git(f.tree,"commit","--quiet","--no-gpg-sign","-m","feature");
   const head=f.git(f.tree,"rev-parse","HEAD");f.git(f.repo,"update-ref","refs/remotes/origin/feature",head);
   f.store.db.prepare("UPDATE resources SET identity=? WHERE id=?").run(head,"wt");f.resource={...f.resource,identity:head};
  }
  if(name==="different-common"){
   repo=path.join(f.root,"separate");cp.execFileSync("git",["clone","--quiet","--no-hardlinks",f.repo,repo],{windowsHide:true,stdio:"pipe"});
  }
  if(name==="unknown")ref=undefined;
  if(name==="feature-default"){f.git(f.repo,"update-ref","refs/remotes/origin/feature",f.resource.identity);f.git(f.repo,"symbolic-ref","refs/remotes/origin/HEAD","refs/remotes/origin/feature");}
  if(name==="local-main")f.git(f.tree,"switch","--quiet","-c","main");
  if(name==="changed-lease")f.store.db.prepare("UPDATE tasks SET lease=? WHERE id=?").run("new-lease","t");
  if(name==="lease-recheck"){
   const original=f.store.task.bind(f.store);let reads=0;
   f.store.task=(id)=>{if(++reads===3)f.store.db.prepare("UPDATE tasks SET lease=? WHERE id=?").run("replacement-during-check","t");return original(id);};
  }
  const integration=worktreeIntegration(repo,f.tree,f.resource.identity,ref);
  let result,error;
  try{result=name.endsWith("wrapper")?applyCleanup(f.store.file,["wt"],{repository:repo,reviewed:true,integrationRef:ref}).actions[0].result:cleanupWorktree(f.store,f.resource,repo,true,ref);}catch(e){error=e.message;}
  const row={case:name,taskState:f.store.task("t").state,processOwned:f.store.resources().filter(x=>x.kind==="process"&&x.status==="owned").length,integration:integration.state,result:result??null,error:error??null,treeExists:fs.existsSync(f.tree),resourceStatus:f.store.resources().find(x=>x.id==="wt").status};
  rows.push(row);
 }finally{f.store.close();}
}
const report={sha:"4ba222cc58094eb2cf0f38fa516894e4662f8eb5",fixtureRoot,rows,cleanup:"All SQLite connections closed; synthetic fixtures preserved; no agent processes spawned"};
fs.writeFileSync("reproduction.json",JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
assert.equal(rows.filter(x=>!x.treeExists).length,0);

```

</details>

<details>
<summary>파일 변경과 자원 반환</summary>

- 제품 소스 변경: 없음. 제출 변경 파일: `docs/final-stabilization/astra/TERRA-REVIEW.md`만.
- 테스트 프로세스/DB handle: **DONE**. 새 후보의 두 실행 세션은 exit 0으로 종료했고 Store는 finally에서 닫혔다. 위 확인 시각에 원본 TAP의 Node PID 및 수정 재현 PID가 남지 않았고, 합성 루트를 인자로 가진 Node 프로세스도 없었다.
- 사용자·다른 작업자 Worktree, 기존 ignored 자료, 설치된 release, WSL, Docker, 전역 설정: 변경 없음.
- 합성 자료: 증거 보존. 본문에 기록한 새 `.qa` 하위의 fixture와 원본 출력은 제거하지 않았다. 최초 결함 재현 및 정상 경로 검사에서 제거한 작업 폴더는 모두 이 작업이 생성한 합성 Git Worktree다.
- 검토 Worktree와 문서 커밋: 보존 필요. 조정자의 후속 통합 판단과 이 Orca worker의 release는 조정자 단계로 남긴다. 사용자의 기존 blocked 3개 파일/Python cache는 건드리지 않았다.

</details>
