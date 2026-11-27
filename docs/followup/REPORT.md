# 후속 구현 제출 — PARTIAL_FOR_REVIEW

기준 검토 ZIP을 완성했고, 후속 브랜치에서 실제 Worker 계약·Windows 프로세스 회수·GitHub Outbox·병렬 격리를 보강했다. 기존 환경에 적용하지 않았다. 자체 검증 통과와 실제 AI·GitHub 연동의 미완료 항목을 아래에서 구분한다.

## 제출 위치와 기준

- 저장소: `F:\Universal-Agent-Harness`
- 기준 커밋: `70bf7ccc9204336b12fc36c0e5c98b03c10e14dd`
- 보존 브랜치: `impl/isolated-harness`
- 후속 브랜치: `followup/runtime-recovery-20261127`
- 검토 ZIP: `F:\Universal-Agent-Harness-Review.zip` — **기준 커밋 전용**, 후속 변경 미포함
- ZIP: 73,932 bytes, 파일 57개. SHA256 `D94BA2B436453414A935B075B69129443ACC4FDE184224324C1C1DAF2BF8B580`
- 최신 로컬 커밋은 최종 응답 및 `.git/codex-worktree-ownership.json`에 기록한다. 보고서가 자기 자신의 commit SHA를 포함하지는 않는다. push·원격 PR·배포는 하지 않았다.

ZIP의 source/는 `git archive`로 내보낸 기준 커밋 전체다. 원본 source-manifest에 있는 모든 해시가 일치한다. 기준 38/38 실행 원본은 `source/docs/evidence/tests-final.txt`, mock 작업 3개 실행은 `demo.txt`, `status.txt`, `sessions.txt`다. 원래 REPORT/REVIEW_REQUEST/PRD/WBS/아키텍처·설치·복구·실패 기록을 포함했다. 개인 전역 설정 원문·인증·개인 세션·.git/.qa/.harness/node_modules는 제외했다. 기준 커밋에는 AGENTS.md/JuTell 파일이 없어서 `review-context/AGENTS.md`에 대화로 제공된 지침의 검토용 요약을 별도 표시했다. [패키지 영수증](evidence/review-package.json)

원본 `docs/evidence/`와 `evals/core.test.ts`는 기준 커밋과 동일하다. 이번 테스트 결과는 `docs/followup/evidence/`에만 기록한다. 최종 회귀 소스와 검증 증거의 대응은 [소스 manifest](evidence/source-manifest.json)에 LF 정규화 SHA256으로 고정했다. 실제 OpenCode 기록은 후속 구현 중 수행된 별도 fixture 시험이다. 이후 추가한 종료·사용량·홈 소유권 보강을 포함한 최종 소스 전체를 실제 모델로 재검증한 것은 아니다.

## 실제 결과

| 구분 | 결과 | 입증 범위 |
|---|---|---|
| `npm test` | **57/57 PASS**, skip 0 | 기준 38개 유지 + 후속 13개 + Windows managed 6개. 실제 OS/Git와 mock 계약 검사가 섞여 있으며 전체가 실제 AI 검사는 아님 |
| OpenCode 한 파일 개발 | **실제 PASS** | 설치 CLI 1.19.6 + 원격 big-pickle 모델이 합성 sum.cjs를 수정. 실제 로컬 테스트 exit 1→0, Job active=0 |
| 실제 평가자→Builder→재평가 | **미완료/실패** | 첫 평가 호출에서 무료 사용 한도. timeout 뒤 해당 작업 waiting_human, 전체 프로세스 종료 확인. Builder 호출까지 도달하지 못함 |
| 합성 Provider 프로세스 릴레이 | **PASS** | 실제 Node/Windows Job 프로세스가 합성 JSONL을 반환. QA fail→Builder→QA pass→finish, 두 프로젝트 병렬, 다른 프로젝트 판단 대기 |
| Codex/Claude 실제 인증 | **미검증 유지** | 기존 실패 원인과 공식 격리 인증 방식 조사. 키·인증 파일 복사·전역 login 변경·동일 실패 호출 반복 없음 |
| GitHub 인증/API 조회 | **실제 read-only PASS** | project/repo scope 확인, Projects 수 조회 성공. 권한 값만 기록, 토큰 값 미출력 |
| GitHub Issue/PR/카드·미디어 쓰기 | **NOT_TESTED** | 명시적으로 승인된 테스트 repo/board 쌍 없음. mock 복구·중복 방지 검사만 수행 |
| 전역 환경 비교 | **12개 범주 동일** | 선택한 정책·CLI 설정·skills/hooks/agents/rules 트리의 내용 hash 일치. 전체 PC 모든 파일의 무변경을 뜻하지 않음 |
| 원격 PC/Ubuntu/macOS/WSL | **NOT_TESTED** | 접속·환경 변경 없음 |

실행 명령과 원본:

```text
npm test
  tests 57, pass 57, fail 0, skipped 0
node dist/evals/opencode-live.js
  실제 debug paths / models 조회: exit 0, allExited true
node dist/evals/opencode-task.js
  실제 한 파일 수정: before=1, agent=0, after=0, allExited=true
node dist/evals/opencode-relay.js
  exit 1, trace=[], taskState=waiting_human
gh api -i user (scope header만 추출)
gh api graphql -f 'query=query { viewer { projectsV2(first: 1) { totalCount } } }'
  실제 조회 exit 0; writes=false
pwsh -NoProfile -File evals/environment-audit.ps1 -Phase after
  -EvidenceDirectory docs/followup/evidence -PrivateDirectory .qa/followup-audit
  -BaselineFile .qa/environment-before.json
  12 categories unchanged
```

[회귀 원본](evidence/tests-final.txt), [OpenCode 격리 경로·모델 조회](evidence/opencode-discovery.json), [실제 OpenCode 수정](evidence/opencode-task.json), [실제 relay 실패](evidence/opencode-relay.json), [무료 한도 원인](evidence/opencode-relay-blocker.json), [GitHub 조회](evidence/github-readonly.json), [환경 비교](evidence/environment-comparison.json)

## 구현 변경과 확인된 동작

| 기능 | 변경 파일 | 상태 |
|---|---|---|
| 실제 Worker 결과 수집 | runtime/agent-executor.ts, providers.ts | provider별 최종 메시지·오류·비용 수집, task/lease/role 일치 검사, 불완전 사용량 null 유지 |
| Windows 프로세스 트리 | runtime/managed-process.ts, windows/UahJob.cs | suspend→Job 배정→resume. 정상/timeout/cancel/owner crash/출력 초과 종료. 결과 증명 없으면 자원 반환 차단 |
| 격리 OpenCode profile | runtime/opencode-isolated.ts | synthetic 전용 새 홈, plugin/MCP 미상속, shell·외부 접근 차단 설정. 일반 run에는 연결하지 않음 |
| Controller 복구 | runtime/controller.ts, cli.ts | 배정 시 lease로 heartbeat, 소유권 상실 시 중단. recover-jobs CLI로 durable Job 증명 대조 |
| GitHub Outbox | runtime/github.ts | 논리 Issue/PR 중복 차단, 네트워크 대기 후 sync fencing, 불명확한 생성 조회, 카드 drift 복구·superseded 보존 |
| 테스트·빌드 | evals/followup.test.ts, managed.test.ts, build-host.mjs | 기존 38개 유지, 실제 Windows/Git/합성 병렬 계약 추가. .NET native host 로컬 빌드 |
| 설정·문서 | AGENTS.md, docs/followup/* | 저장소 지침과 후속 검토 자료. 전역 파일 변경 없음 |

정상 작업 후 다음 작업 실행, 우선순위·프로젝트별 슬롯, Human Decision 대기 격리는 회귀와 실제 OS 프로세스+합성 응답 시험에서 확인했다. 실제 모델을 쓰는 여러 프로젝트 동시 개발까지 검증한 것은 아니다. 늦은 워커 결과와 교체 lease에 대한 오래된 heartbeat도 차단했다. GitHub의 네트워크 단절/재연결은 **mock** 장애 주입이다. 실제 네트워크 인터페이스나 기존 서비스를 중단하지 않았다.

## 구조·PRD·WBS

기준 [PRD](../PRD.md), [전체 WBS](../WBS.md), [기준 구조](../ARCHITECTURE.md), [실제 후속 WBS](WBS.md), [후속 구조](ARCHITECTURE.md), [인증/API 조사](AUTH-AND-API.md).

```text
agents/ skills/ rules/ workflows/ memory/ templates/  # 기존 공통 정본
runtime/
  controller.ts store.ts cli.ts context.ts cleanup.ts # 중앙 상태/컨텍스트/정리
  providers.ts agent-executor.ts opencode-isolated.ts
  managed-process.ts windows/{UahJob.cs,UahJob.csproj,NuGet.Config}
  github.ts process.ts transport.ts worker.ts types.ts
evals/
  core.test.ts                                      # 원본 38개 그대로
  followup.test.ts managed.test.ts
  opencode-live.ts opencode-task.ts opencode-relay.ts
  build-host.mjs followup-manifest.mjs environment-audit.ps1 probe.ts
docs/
  원본 문서와 evidence/                             # 기준 커밋 자료 유지
  followup/{REPORT,REVIEW_REQUEST,WBS,ARCHITECTURE,AUTH-AND-API,
            OPERATIONS,CLEANUP,FAILURES,HANDOFF}.md
  followup/evidence/                                # 새 검증 로그·manifest
```

## 한계와 다음 검토

1. 실제 3종 CLI 공통 개발 및 QA relay, 실제 session resume은 아직 완료되지 않았다. OpenCode free quota가 풀리거나 명시적인 테스트 인증이 준비되어야 실제 재검증이 가능하다.
2. Job은 수명 관리이며 파일/네트워크 보안 sandbox가 아니다. 동일 사용자 권한에서 결과 파일 조작까지 막는 신뢰 경계도 아직 없다. 일반 운영 실행은 계속 차단한다.
3. Codex/Claude의 격리 인증과 전체 자식 트리 시험, POSIX process-group 구현·원격 SSH 실기는 남아 있다.
4. GitHub 허가 대상이 없어 실제 중복·복구·이미지 업로드는 미검증. 카드 API는 100개 항목/필드 초과를 fail-closed하며 완전한 pagination이 없다. 확실하지 않은 Issue/PR 생성은 자동 재생성하지 않아 수동 확인이 필요할 수 있다.
5. 새 host는 Windows에서 기존 .NET 9 SDK/runtime을 요구한다. Node 단독 배포 및 다른 OS의 동일 기능은 아직 제공하지 않는다.
6. 기존 Orca와 시간·사용자 개입·메모리·비용을 공정하게 비교하는 benchmark는 수행하지 않았다. OpenCode 이벤트의 비용 0을 모든 작업의 무료 비용 보장으로 해석하지 않는다.

기존 BLOCKED 3개 파일은 [정리 기록](CLEANUP.md)에 정확한 경로·소유 출처·상태·차단 사유를 적었다. 재삭제는 하지 않았다. 실패한 보조 실행기의 기록과 실제 relay 실패도 [실패 이력](FAILURES.md)에 남겼다.

[설치·재현·복구](OPERATIONS.md), [독립 검토 요청](REVIEW_REQUEST.md), [인계](HANDOFF.md). 이번 종료 지점은 구현·증거 제출과 독립 검토 요청이다. 기존 Orca는 그대로이며 적용 승인 전 운영 변경은 하지 않는다.
