# 최종 통합 안정화 — 독립 검토 후보

**무슨 작업이었나:** 기존 작업 배정·진행 패널·인수인계·자원 정리를 안정화하고 비공개 GitHub에서 소스와 검증 근거를 함께 검토할 수 있도록 정리했습니다.

**사용자에게 무엇이 달라졌나:** 기본 Ubuntu 접속, 패널 페이지 전환·상태 표시, 보존이 필요한 작업 폴더 판정, GitHub 요청별 실패 격리를 수정했습니다.

**직접 확인할 곳:** [통합 Draft PR #10](https://github.com/ju0o/Universal-Agent-Harness/pull/10), [검토 브랜치](https://github.com/ju0o/Universal-Agent-Harness/tree/review/final-stabilization-20261127), [한 장 사용법](ONE-PAGE.ko.md). 미배포.

**왜 그 판정을 했나:** 원본 TAP, 실제 Windows/WSL 프로세스 검사, tmux PTY 캡처, 실제 GitHub API 및 원격 Git SHA 확인을 연결했습니다. 합성 실행과 실제 모델 실행은 아래에서 구분합니다.

**지금 실제 상태:** **PARTIAL_FOR_REVIEW**. 외부 전체 소스 독립 승인은 완료되지 않았습니다. 최종 후보 검사 결과는 아래 표에 기록하며 진행 중 항목을 PASS로 간주하지 않습니다.

**다음 단계와 내가 할 일:** 사용자 인증·짧은 댓글이 필요한 범위와 소스 독립 검토를 남깁니다. 운영 전환·main 병합·배포·GitHub Actions는 하지 않습니다.

## 소스와 검증 기준

- 보존 기준: `e4ab42e43adb73670b7dbef97ddcd338d89303ae`, 원격 `review/baseline-e4ab42e4`.
- **실행 소스 후보: `8e913a63b60428e425d9fe5784dc7c5b8100817c`**. 이 SHA를 Windows와 세 전용 CLI 테스트 환경에 사용합니다. 이후 문서·증거 전용 커밋은 이 소스에서 runtime/evals/package가 바뀌지 않았음을 별도 검증합니다.
- [Astra PR #14](https://github.com/ju0o/Universal-Agent-Harness/pull/14), [Sol PR #15](https://github.com/ju0o/Universal-Agent-Harness/pull/15), [Terra PR #16](https://github.com/ju0o/Universal-Agent-Harness/pull/16)를 통합했습니다. 각 PR의 base는 검토 기준이며 main이 아닙니다.
- [실제 변경 파일 전체](final-evidence/changed-files.txt), [원본 증거 해시 목록](final-evidence/manifest.json), [GitHub 제출 기록](final-evidence/github-delivery.json). 제출 기록은 최종 메타데이터 전용 커밋 직전의 원격 SHA이며, 최신 문서 SHA와 실행 소스 SHA를 혼동하지 않습니다.
- 배포 패키지를 새로 반복 생성하지 않습니다. 이 비공개 브랜치의 전체 소스·검사·원본 증거가 이번 검토 제출물입니다.

## 수정과 검토

| 구분 | 실제 변경 / 검증 근거 |
|---|---|
| WSL / Controller | `runtime/controller.ts`: 사람 응답 대기 예산을 단조 시계로 계산하고 남은 예산보다 긴 고정 sleep을 피합니다. 기존 시간 제한·fsync·잠금을 완화하지 않았습니다. [Astra 보고](astra/REPORT.md), [Bug #12](https://github.com/ju0o/Universal-Agent-Harness/issues/12) |
| 패널 | `runtime/panel.ts`: 페이지 변화가 본문에 반영되고 선택 변경 시 첫 페이지로 돌아갑니다. 접힌 Task에서도 연결 불명을 구분하며 좁은 한글 화면과 긴 접근 안내를 다듬었습니다. [Terra 인계](terra/HANDOFF.md), [Bug #11](https://github.com/ju0o/Universal-Agent-Harness/issues/11) |
| Cleanup | `runtime/cleanup.ts`, `cleanup-inspector.ts`, `cli.ts`: 게시된 브랜치를 병합 완료로 간주하지 않습니다. 기준 origin 기본 ref·조상 관계·소유 Git 디렉터리·dirty 상태를 확인합니다. 직접 API 경로도 활성 lease/소유 프로세스가 있으면 보존합니다. [독립 재검토](astra/TERRA-REVIEW.md), [수정 전후 원본](astra-review-evidence/README.md), [Bug #13](https://github.com/ju0o/Universal-Agent-Harness/issues/13) |
| GitHub 답변 | `runtime/github-decisions.ts`: 실제 요청 댓글의 Issue·ID·시각을 확인하고, 한 요청의 API 실패가 다른 요청 수신을 막지 않게 했습니다. 같은 batch의 결정 하나가 해결돼도 나머지 요청에 모호한 한 단어를 전달하지 않습니다. [후속 회귀](sol/FOLLOWUP.md), [Bug #17](https://github.com/ju0o/Universal-Agent-Harness/issues/17) |

Cleanup 기준 ref는 로컬 원격 추적 ref입니다. 최신성과 진위는 별도 확인이 필요하며 현재 main/master 외 기본 이름은 보수적으로 보존합니다. 이는 운영 자동 정리 승인이나 모든 제품 경로의 독립 승인이라는 뜻이 아닙니다.

## 후보 전체 검사와 실제 실행

| 명령 / 범위 | 실제 결과 | 증거 |
|---|---|---|
| Windows `npm test` | **221개: 186 PASS, 0 FAIL, 35 플랫폼 SKIP**, 57.12초 | [원본](final-evidence/windows-full.txt) |
| WSL `UAH_TMUX_LIVE=1 node --test --test-concurrency=1 dist/evals/*.test.js` | **221개: 213 PASS, 0 FAIL, 8 Windows 전용 SKIP**, 467.60초 | [원본](final-evidence/wsl-full.txt) |
| 세 테스트 호스트 동일 SHA 빌드 | Main WSL·ASUS·Mac 설치 스크립트 종료 0, wrapper/build/SHA 재조회 일치 | [동기화 원본](final-evidence/three-host-sync.txt), [실제 설치 확인](final-evidence/installation.json) |
| 실제 두 계정·두 프로젝트 + 후속 Task | **PASS: 14회 실제 Codex, 181.08초**, QA 실패→수정→재검증, 후속 Task 자동 실행 | [결과](final-evidence/local-native.json), [14개 native 영수증·21개 관리 작업 정리](final-evidence/local-native-receipts.json) |
| 실제 세 호스트 Codex 실행 | **PASS: 12회 실제 모델 호출·12개 Worker 영수증**, Controller 실행 구간 58.38초 | [호스트별 버전·수정 해시·외부 검증·정리](final-evidence/three-host-native.json) |

WSL 최초 비대화형 launch는 env.sh를 읽지 않아 `node: command not found`로 끝났습니다. 테스트가 시작되지 않은 [원본](final-evidence/wsl-launch-preflight.txt)을 보존하고, 환경 파일을 명시한 뒤 위 전체 검사를 실행했습니다. 대화형 `wsl`은 별도의 [실제 PowerShell PTY 확인](astra/bare-wsl-after.json)이 있습니다.

기준 `093edc88`의 기존 70개 검사 선언은 새 소스에 모두 남아 있습니다. [이름 비교](final-evidence/original-regression-preservation.json)는 선언 보존 증거이며 assertion 의미의 자동 동등성 증명은 아닙니다. 실제 전체 결과는 위 TAP를 기준으로 합니다.

기존 네 WSL 실패는 수정 전 단독 실행에서도 통과했습니다. USB 드라이브의 VHD에서 높은 fsync/SQLite 지연과 동시 I/O 압력을 측정했고, 별개의 100ms sleep 문제를 수정했습니다. **네 런타임 결함을 모두 영구 해결했다는 주장은 하지 않습니다.** 이번 제한을 유지한 전체 결과와 [원인·원본 비교](astra/REPORT.md#네-역사적-실패의-조사)를 함께 보세요. 무거운 I/O가 겹치면 절대 시간 조건을 다시 초과할 수 있습니다.

## 실제 UI·성능·원격·GitHub

- 이번 후보의 실제 Codex 실행 중 패널에서 두 프로젝트를 전환하고 부모 Task/실행·의존 대기를 관측했습니다. [실행 중 캡처](final-evidence/panel-live/terminal.cast), [공개 CLI attach 확인](final-evidence/public-cli-attach.json), [UI 종료 후에도 실행 중인 Controller](final-evidence/controller-after-ui-close.json). 완료 후 [실제 QA 복귀 그래프](final-evidence/panel-final/graph-alpha-history.txt), [릴레이의 ACK와 다음 실행](final-evidence/panel-final/relay.txt), [Cleanup 화면](final-evidence/panel-final/cleanup.txt), [완료 화면 녹화](final-evidence/panel-final/terminal.cast)를 저장했습니다. read-only 화면 관측기는 모델을 추가 호출하지 않습니다.
- 두 계정은 서로 다른 저장된 로그인 주체를 값 공개 없이 확인했고, 실행 중 기본 프로필 변경 전후 원래 인증 홈이 같았습니다. 기본 선택은 실행 종료 후 원래 상태로 복원했습니다. 다음 Task는 두 선행 Task의 `cleanup_complete(done)` 뒤에 시작됐고, 14회 종료 영수증·21개 관리 작업의 종료와 Controller 잠금 0·소유 자원 0을 확인했습니다. 합성 코드 변경은 보존했습니다. 실제 청구 비용은 측정되지 않았으며 Store의 spent 값은 예약/회계 추정값입니다.
- 세 호스트는 동일 후보에서 각 Planner→Builder→Evaluator→Finish를 실제 Codex로 실행했습니다. 각 `app.cjs`만 수정됐고, 고정된 외부 검증기의 해시·실제 종료·작업 잠금 반환을 확인했습니다. 새 코드 수정은 미커밋 상태로 보존합니다. 이 실행의 결과를 자동 commit/push까지 성공한 것으로 확대하지 않습니다. 호스트 간 순서는 중앙 시계의 배정·영수증 시각으로 비교했습니다.
- Terra의 실제 PTY 재접속과 동일 셸 유지, 비대화형 로그 monitor 매핑, 대기/완료/연결 불명 구분은 **실제 tmux + 합성 Mock 작업**입니다. [원본 녹화](terra/pty-performance/terminal.cast), [결과](terra/pty-performance/result.json). 모델 호출 0회이며 Provider 내부 subagent 상태를 만든 것이 아닙니다.
- 40개 사건의 표시 지연 p95 **753ms**, 최대 **1037ms**, 패널 평균 CPU 약 **0.336%**, RSS 약 **65.77MB**, DB 조회 평균 약 **0.935ms**, 최대 **1.757ms**를 측정했습니다. 이 제한된 표본은 전체 환경의 성능 보장이 아닙니다. Orca와 동일 조건 비교는 수행하지 않았습니다.
- 이번 실제 두 프로젝트 Controller의 RSS는 약 **63.23MB→70.82MB**였습니다. Windows 전체 CPU 표본은 24%→26%, free RAM은 약 8.37→8.83GiB였으나 다른 작업과 WSL 전체 검사까지 포함한 표본이므로 하네스 단독 증감으로 해석하지 않습니다. [이전 표본](final-evidence/windows-resources-before.json), [이후 표본](final-evidence/windows-resources-after.json). 세 호스트 종료 후 free RAM/load 평균은 [자원 재조회](final-evidence/cleanup-postcheck.json)에 있으며 macOS free와 available을 동일시하지 않습니다.
- ASUS 원격 결과는 실제 commit→허용 ref push→중앙 fetch→격리 통합을 통과했습니다. Mac은 commit→bundle 반환·통합까지 통과했고 **push는 전용 GitHub 로그인 대기**입니다. 기존 원격 AI 수정 결과를 재사용한 Git 반환 검사이므로 새 모델 개발 호출로 세지 않습니다. [원격 SHA·증거](sol/remote-return.json), [중앙 33개 검사](sol/central-targeted-tests.txt).
- 원격 Worker 장애·늦은 결과 차단은 기존 실제 SSH 취소/영수증 재조회 증거와 이번 전체 회귀로 확인합니다. 새 물리 네트워크 단절 시험을 했다고 표시하지 않습니다.
- [승인된 Project 6](https://github.com/users/ju0o/projects/6)에 기존 UAH WBS #1~#9와 테스트 Issue #1~#3, 총 12개 카드가 있습니다. 카드/WBS/상태 필드를 재조회했습니다. [원본](sol/project6.json), [최종 읽기 조회](final-evidence/project6-requery.json). WBS를 중복 등록하지 않았고 운영 Project 1은 변경하지 않았습니다.
- 최종 후보 보고 후 기존 WBS 카드 9개의 담당 역할·환경·구현·검증·병합·배포 54개 필드를 갱신하고 재조회했습니다. [실제 API 결과](final-evidence/project6-review-sync.json). Status는 `진행 중`, 병합은 `미병합`, 배포는 `미배포`이며 기존 테스트 카드 3개는 그대로입니다. 이는 명시적 검토 보고 API 갱신으로, 새 Controller가 GitHub 전체 흐름을 자동 구동했다는 증거로 사용하지 않습니다. 기존 Issue #2~#9의 완료 조건을 유지하며 상태를 갱신했습니다.
- [짧은 댓글 요청](https://github.com/ju0o/uah-integration-test-20261127/issues/2#issuecomment-7217507147)은 실제 사용자 답변 대기입니다. 자동 import·재개 시험은 **실제 GitHub API + Mock executor**로 설계돼 있습니다. 이전 긴 ID 답변→실제 Claude 재개 PASS와 혼동하지 않습니다. 다중 요청/중복/재시작/오류 격리는 [8개 단위 회귀](sol/FOLLOWUP.md)입니다.

[마지막 댓글 읽기 조회](final-evidence/short-reply-last-check.json)에서도 새 응답을 확인하지 못했습니다. 대기 중인 원본 DB·binding은 Sol 검토 Worktree의 `.qa/sol-short-choice-20261127-4d071803`에 보존돼 있습니다. 답변 후에는 그 Worktree에서 `node evals/sol-short-choice-live.mjs resume`로 이어야 하며, 다른 디렉터리에서 새 fixture를 만들지 않습니다.

## 보존·정리·제한

- [보존 확인](final-evidence/preservation.json): 정책 차단 파일 3개 해시 동일, Python 캐시 유지, 삭제 재시도 없음. 선택된 정책·Claude 설정 해시를 비교했고 Codex 설정 2개는 이전 단계 스냅샷과 다릅니다. 전체 변화·작성 주체는 미확정이며 강제 복원하지 않았습니다. 이전 [영향 분석](../cli-environment/evidence/config-investigation.json)의 신뢰/표시 설정 변경을 단순 사용량 갱신으로 축소하지 않습니다.
- 허용된 환경 변경은 전용 Ubuntu 기본 접속·대화형 env 연결 및 세 테스트 release wrapper입니다. 운영 프로젝트/Windows 개발 환경 전환·Orca 제거·main 병합·배포는 없습니다. [Actions 비활성 상태](final-evidence/actions-permissions.json)를 재조회했습니다.
- [저장소 재조회](final-evidence/repository-state.json)에서 비공개 상태와 보존 기준 브랜치를 확인했습니다. 검토 ref와 담당 개발 ref만 push했습니다. [전체 이력 패턴 검사](final-evidence/review-delivery-secret-scan.json)는 68개 commit/306개 tree/757개 blob에서 미해결 비밀 패턴 0건이며, 정확한 해시로 검토한 기존 합성 unit fixture 1건을 구분합니다. 패턴 검사는 모든 비밀의 부재를 증명하지 않으므로 제출 파일 목록도 대조했습니다.
- ASUS/Mac Claude 전용 프로필은 실제 native 확인에서 미인증, 원격 OpenCode는 미검증입니다. ASUS OpenCode 2.4.2는 현재 v1 adapter와 맞지 않아 실행하지 않았습니다. 인증 실패 모델을 반복 호출하거나 추가 결제를 하지 않습니다.
- 좁은 54열 화면의 Graph에서 긴 식별자/연결 설명 행은 잘릴 수 있습니다. 페이지 이동과 별도 `harness graph` JSON으로 전체 관계를 확인할 수 있으나, 모든 긴 그래프 행의 좁은 폭 가독성을 완성했다고 주장하지 않습니다.
- 현재 마친 작업자의 프로세스는 Orca release와 exited를 확인합니다. 소스 독립 검토 중인 Worktree, 원격 Git 시험 복제본, 사용자 답변 대기 DB, 합성 변경·원본 증거는 보존합니다. 프로세스 정리와 검토 자료 보존은 별도 상태로 보고합니다.
- **Cleanup DONE / 자료 보존:** [최종 세 호스트 재조회](final-evidence/cleanup-postcheck.json)에서 소유 경로를 참조하는 프로세스 0, 대상 `*.lock` 파일 0, 중앙 Controller/작업 lease/소유 자원 0입니다. 세 전용 UI의 세션은 closed, 서버는 unavailable입니다. Mac은 명령 경로 관측과 native 종료 영수증을 결합했으며 전체 OS에 어떤 프로세스도 없다는 뜻은 아닙니다. 관측 스크립트의 첫 시도는 DB 파일명을 잘못 지정해 실패했고 [원본](final-evidence/cleanup-postcheck-initial-path-error.txt)을 보존한 뒤 `controller.db`로 수정했습니다. 모델·제품 검사를 다시 실행한 것이 아닙니다.
- [작업자 상태](final-evidence/orca-workers.json)는 현재 후속 작업자 3개의 released/exited와 역사적인 실패 Dispatch를 함께 보존합니다. 과거 failed/unverifiable 행을 성공으로 재표기하지 않았습니다. [검토용 Worktree 목록](final-evidence/preserved-worktrees.txt)은 삭제하지 않았습니다.
- [설치·중단·제거·복구](../cli-environment/INSTALL-RECOVERY.md), [한 장 설명서](ONE-PAGE.ko.md). 최종 운영 적용은 ChatGPT 독립 검토와 사용자 승인이 필요합니다.
