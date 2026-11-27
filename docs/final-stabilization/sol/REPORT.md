# Sol GPT-6 최종 안정화 보고 — 검토 중

후속 요청별 실패 격리 및 같은 Issue 다중 결정 회귀는 [FOLLOWUP.md](FOLLOWUP.md)에 기록했습니다. Bug Issue [#17](https://github.com/ju0o/Universal-Agent-Harness/issues/17)을 Draft PR #15에 연결합니다.

**무슨 작업이었나:** 원격 실제 AI 수정 결과의 push·중앙 fetch, 짧은 GitHub 선택 응답, 테스트 Project 6 카드 동기화를 남은 범위에서 확인했습니다.

**사용자에게 무엇이 달라졌나:** ASUS의 원격 결과를 중앙에서 가져와 격리 통합했고, Project 6에서 UAH WBS #1~#9를 볼 수 있습니다.

**직접 확인할 곳:** [Draft PR #15](https://github.com/ju0o/Universal-Agent-Harness/pull/15), [Project 6](https://github.com/users/ju0o/projects/6), [짧은 선택 요청](https://github.com/ju0o/uah-integration-test-20261127/issues/2#issuecomment-7217507147), [ASUS 결과 브랜치](https://github.com/ju0o/Universal-Agent-Harness/tree/review/remote-asus-20261127-4d071803). 미배포.

**왜 그 판정을 했나:** 원격 Git SHA 재조회, 중앙 fetch, 깨끗한 격리 통합 복제본, 실제 GitHub API 재조회와 제한된 회귀 검사 원본을 남겼습니다.

**지금 실제 상태:** `PARTIAL_FOR_REVIEW`. ASUS push는 PASS, Mac은 별도 커밋·bundle 반환까지만 PASS입니다. 실제 짧은 사용자 답과 Mac 전용 GitHub 로그인은 대기 중입니다.

**다음 단계와 내가 할 일:** 실제 답변이 도착하면 동일 DB에서 자동 수신·재개·중복 방지를 확인합니다. Mac 로그인 후 그 호스트에서만 원격 push를 검증합니다. 운영 병합·배포·Actions는 하지 않습니다.

## 범위와 소유권

- 작업 ID `task_4d071803483a`; 경로·브랜치·시작 상태는 [HANDOFF.md](HANDOFF.md)에 기록했습니다.
- 기준 `e4ab42e43adb73670b7dbef97ddcd338d89303ae`, 시작 HEAD `a350297d0295f435a46a62349119b280e1941ee1`. 기존 추적 변경은 없었고 조정자 공통 Git sidecar는 수정하지 않았습니다.
- 변경을 승인된 `ju0o/uah-final-sol-20261127`에 push하고 [Draft PR #15](https://github.com/ju0o/Universal-Agent-Harness/pull/15)를 기준 `review/baseline-e4ab42e4`로 열었습니다. 개발 커밋 `02fa2d3368e80a2b8d1472e79c54d7ab8de3a90d` 및 후속 인계 커밋은 [HANDOFF.md](HANDOFF.md)에 적었습니다. [Issue #8 결과 댓글](https://github.com/ju0o/Universal-Agent-Harness/issues/8#issuecomment-7217860611)을 남겼습니다. PR의 정확한 최신 SHA는 PR head에서 재조회합니다.
- 원격 기존 AI 수정의 원본은 [이전 bundle 검증](../../tmux-panels/remote-commit-return.json)입니다. 이번 모델 호출은 0회입니다. 이 커밋을 새 시험 복제본에만 옮겨 검증 파일로 만들었고 원본 `M app.cjs`는 두 호스트에서 그대로 확인했습니다.

## 실제 결과와 제한

| 대상 | 실제 결과 | 증거·남은 일 |
|---|---|---|
| ASUS 원격 | **PASS**: 새 `review/remote-asus-20261127-4d071803`에 실제 push, 원격 `ls-remote` SHA `e8602a66d93483da8305a6891ee5c82eacd350b9` | [원격·중앙 원본 요약](remote-return.json). 호스트 시험 복제본만 변경 |
| Mac 원격 | **PARTIAL**: `42ff0436869506d935f670f2bcca4b939473b620` 커밋 및 bundle 반환. **push 미실시** | 전용 `github-personal` 프로필은 등록됐으나 인증되지 않았습니다. 전역 gh 프로필의 기존 invalid 결과는 이 프로필의 결과가 아닙니다 |
| 중앙 통합 | **PASS**: MainPC WSL 새 복제본에서 ASUS 원격 fetch SHA 확인, Mac bundle fetch 후 양쪽 cherry-pick, 합성 합계 검사, build, 33/33 표적 검사, 깨끗한 상태. 통합 SHA `3d93362ccfbf9286c8af4cdde344b84a621ca0f3` | [빌드 원본](central-build.txt), [TAP 원본](central-targeted-tests.txt). Mac 결과는 bundle 경로이며 원격 push 증거가 아닙니다 |
| GitHub 짧은 답 | **WAITING_USER**: 새 요청 댓글 `7217507147`, 별도 DB의 결정 `090cbdc1-f9b9-48f2-961f-75e838789dda` 대기. 실제 사용자가 한 단어로 답해야 합니다 | [요청 API 기록](short-choice-request.json), [현재 수신 상태](short-choice-result.json). 실행 후속 작업은 명시적 Mock입니다. 이전 긴 ID→실제 Claude PASS는 반복하지 않았습니다 |
| Project 6 | **PASS**: 비공개 Project `PVT_kwHODH5ExM4Btah1`에 정확히 UAH 기존 Issue #1~#9를 추가, 카드 ID·`WBS ID`·`진행 중`을 재조회. 기존 테스트 Issue #1~#3 유지, 총 12개 | [API 재조회 원본](project6.json). 운영 Project 1은 변경하지 않았습니다 |
| GitHub 결정 회귀 | **PASS**: Windows 새 코드에서 6/6. 단일 짧은 답, 다른 사용자/Bot/과거 댓글, 다중 대기 결정, 충돌 답, 요청 원본 댓글·시간·Issue 변조 거절 | [TAP 원본](github-decisions-windows.txt). 전체 회귀는 조정자의 정확한 통합 SHA 검증 전까지 미확인 |
| 원격 장애·늦은 결과 | **이전 증거 재사용**: SSH 취소 후 `unknown`→receipt 재조회와 늦은 handoff 미반영 경로는 변경하지 않았습니다. 중앙 시험의 기존 remote-worker 표적 검사는 PASS | [이전 정리 원본](../../tmux-panels/cleanup-final.json), [이번 TAP](central-targeted-tests.txt). 새 실제 물리 네트워크 단절을 주장하지 않습니다 |

## 인증 상태와 필요한 사용자 행동

[비밀값 없는 인증 관측](auth-status.json)에 명령·버전·상태를 남겼습니다. 원격 비대화형 SSH의 첫 `accounts check`는 호스트 `env.sh`를 불러오지 않아 `claude` 실행 파일이 PATH에 없었고 `unknown`이었습니다. 이후 각 호스트의 전용 `env.sh`와 전용 프로필로 다시 검사한 `claude auth status --json`은 exit 1, `loggedIn=false`, 전용 config 경로 일치였습니다. AccountManager도 양쪽 `unauthenticated`로 확인했습니다. 첫 Mac `gh auth status`의 invalid 결과는 기존 전역 프로필 관측이며, 전역 설정은 변경하지 않았습니다.

사용자가 원격 Claude 실제 검증을 원하면 ASUS/Mac 본인 터미널에서 전용 `claude-personal`을 각각 대화형 로그인해야 합니다. Mac 실제 Git push에는 등록된 Harness 전용 `github-personal` 로그인도 필요합니다. 조정자에게 정확한 경로와 명령을 전달했습니다. ASUS OpenCode 2.4.2는 현재 v1 adapter로 실행하지 않았고 원격 두 OpenCode의 인증은 `unknown`으로 남겼습니다. 로그인 복사, 반복 모델 실패, 결제·자동 충전은 없었습니다.

Mac의 해당 한 줄은 `source /Users/codeit/.local/share/uah/env.sh && node /Users/codeit/.local/share/uah/releases/e4ab42e43adb73670b7dbef97ddcd338d89303ae/dist/runtime/cli.js accounts login github-personal`입니다. 그 로그인 전 원격 GitHub push는 시도하지 않습니다. Git 인증 연결도 전역 `gh auth setup-git` 없이 전용 `GH_CONFIG_DIR`와 Git 호출 한정 credential helper를 사용할 계획입니다.

## 재현 명령과 원본 결과

| 명령/절차 | 원본 결과 |
|---|---|
| `node evals/sol-project6.mjs` (Windows, `gh` GraphQL) | 첫 실행 #1~#9 추가; 재실행 추가 0개, 9개 ID·WBS·Status 재조회. [JSON](project6.json) |
| `node evals/sol-short-choice-live.mjs prepare` | 실제 테스트 저장소 요청 댓글, Mock 대기 DB 생성. [JSON](short-choice-request.json) |
| `node evals/sol-short-choice-live.mjs resume` | 답변 전 `waiting_human`, import 0, 소유 자원 0. [JSON](short-choice-result.json) |
| `bash evals/sol-remote-push.sh asus … push …` (ASUS, SSH) | commit·push·원격 ls-remote 동일 SHA. [JSON](remote-return.json) |
| `bash evals/sol-remote-push.sh mac … bundle …` (Mac, SSH) | commit·bundle, push는 인증 대기. [JSON](remote-return.json) |
| `bash evals/sol-central-integrate.sh …` (MainPC WSL) | ASUS fetch와 Mac bundle 통합, build PASS, 33 PASS/0 FAIL/0 SKIP. [원본 TAP](central-targeted-tests.txt) |
| `npm run build`; `node --test dist/evals/github-decisions.test.js` (Windows) | build PASS; 6 PASS/0 FAIL/0 SKIP. [원본 TAP](github-decisions-windows.txt) |

중앙 통합 시험의 초기 세 시도는 각각 Windows 링크 Worktree 경로를 POSIX Git이 해석하지 못한 문제(두 번)와 MainPC 전용 `GH_CONFIG_DIR` 누락으로 실패했습니다. 원인을 반영한 네 번째 전용 복제본에서 통과했으며 실패 복제본을 성공으로 재표기하지 않았습니다. 설치된 e4ab release는 교체하지 않았습니다.

## 소스와 증거 연결

| 소스/프로브 | 확인하는 내용 |
|---|---|
| `runtime/github-decisions.ts`, `evals/github-decisions.test.ts` | 요청 댓글 원본·시각·Issue binding 확인과 짧은 선택·다중 대기 거절 |
| `evals/sol-short-choice-live.mjs` | 실제 GitHub 댓글 API→별도 Controller/Store의 Mock 작업 재개 및 재시작 중복 확인. 사용자 답 전 결과는 대기 |
| `evals/sol-project6.mjs` | 정확한 비공개 Project 6/Issue #1~#9만 멱등 등록하고 카드 ID·필드 재조회 |
| `evals/sol-remote-push.sh`, `evals/sol-central-integrate.sh` | 호스트별 실제 push/bundle과 중앙 fetch/통합을 구분 |

## 정리

- **DONE:** 실행한 일회성 SSH/Node/Git 프로세스는 명령 종료로 반환됐고, Model 작업·백그라운드 Controller는 남기지 않았습니다. 새 GitHub 요청은 답변 대기 상태이므로 독립 DB를 보존합니다.
- **PRESERVED FOR REVIEW:** ASUS/Mac의 별도 `tests/sol-remote-return-4d071803`, MainPC WSL 통합 복제본과 첫 실패 복제본, Mac bundle, 로컬 `.qa/sol-short-choice-20261127-4d071803`을 보존합니다. 기존 원본 dirty worktree, 캐시, 차단 파일, 다른 작업자 Worktree는 건드리지 않았습니다.
- **NOT TESTED:** Mac 실제 push, 사용자 짧은 답변 이후 자동 재개, 전체 70개 이상/최종 통합 SHA 회귀, 운영 적용. 이 상태로 Issue 완료·병합·배포를 하지 않습니다.
