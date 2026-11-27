# Sol 후속 결함 격리 — 2026-11-27

**무슨 작업이었나:** GitHub 요청 댓글 한 건의 오류가 다른 Issue 답변까지 막는 결함과 같은 Issue 다중 결정의 짧은 답 오배정을 고쳤습니다.

**사용자에게 무엇이 달라졌나:** 오류가 난 요청은 대기로 남고, 독립된 정상 답변은 계속 수신할 수 있습니다.

**직접 확인할 곳:** [Bug Issue #17](https://github.com/ju0o/Universal-Agent-Harness/issues/17), [Draft PR #15](https://github.com/ju0o/Universal-Agent-Harness/pull/15). 화면 변경 없음, 미배포.

**왜 그 판정을 했나:** 수정 전 두 합성 재현은 0/2였고, 수정 후 GitHub 결정 검사 8/8이 통과했습니다.

**지금 실제 상태:** 코드 변경은 검토 중입니다. 실제 사용자 한 단어 답변과 Mac 전용 GitHub 로그인은 아직 도착하지 않아 원래 두 항목은 대기 상태입니다.

**다음 단계와 내가 할 일:** 조정자가 정확한 통합 SHA에서 전체 회귀·독립 검토를 마친 뒤 결과를 판정합니다.

## 소유권과 시작 상태

- 새 배치 `task_b2001a568bdf`, Orca 세션 `12b98a09-6417-4dbb-848a-92e7f1314dcb`.
- 경로 `C:\Users\user\orca\workspaces\Universal-Agent-Harness\uah-final-sol-20261127`, 브랜치 `ju0o/uah-final-sol-20261127`, 시작 HEAD `13b854ba4f9b638863d4491782eb1eb5f2822cbd`.
- 시작 `git status --short --branch`는 브랜치 이름만 표시, 새 변경 0개. 공통 Git sidecar·다른 작업자 파일은 수정하지 않았습니다.
- 수정 소유 파일 `runtime/github-decisions.ts`, `evals/github-decisions.test.ts`, `docs/final-stabilization/sol/**`. `.qa/sol-old-regression.mjs`는 ignored 재현 도구로 보존합니다.

## 실패 재현과 수정

| 경우 | 수정 전 (`13b854ba`) | 수정 후 |
|---|---|---|
| Issue #2 요청 댓글 누락/조회 불가, Issue #3 요청·답변 정상 | 전체 import 예외로 뒤 Issue 답변 미처리 | 첫 결정 `request-unverified-preserved` 또는 `request-unavailable-preserved`, 뒤 결정 `answered`; 첫 작업 `waiting_human`, 둘째 `ready`, 후자 source event 1개 |
| 같은 Issue에 pending binding 두 개, 첫 ID 포함 답 뒤 둘째 plain 답 | 루프 중 `unique`가 2→1로 바뀌어 둘째 답을 처리하려다 `task not waiting` 예외 | import 시작 시점 pending 수 2를 고정해 둘째 plain 답 거절; 첫 답만 원자적으로 수신, 둘째 pending 보존 |

수정 전 코드를 `git show HEAD:runtime/github-decisions.ts`에서 별도 ignored 빌드 산출물로 옮겨 새 회귀 2개를 실행한 [실패 원본](github-decisions-before-fix.txt)은 **0 PASS/2 FAIL**입니다. 수정 후 `npm run build` PASS 및 `node --test dist/evals/github-decisions.test.js`의 [원본 TAP](github-decisions-followup-windows.txt)은 **8 PASS/0 FAIL/0 SKIP**입니다. 테스트 환경은 MainPC Windows Node 22입니다. 이 로그는 실제 GitHub 사용자 댓글이나 실제 AI 호출이 아닌 합성 Store/Transport 검사입니다.

push된 수정 커밋 `865f8401f65b98135540a947f596d102b3ab1bf8`을 MainPC WSL `UAH-Ubuntu-24.04`의 새 `/home/uah/.local/share/uah/tests/sol-gh-followup-b2001a568bdf/repo`에 복제해 `npm ci --ignore-scripts`, `npm run build`, 동일한 표적 검사를 실행했습니다. [WSL 원본 TAP](github-decisions-followup-wsl.txt)은 **8 PASS/0 FAIL/0 SKIP**, 복제본은 clean, 모델 호출 0회입니다. 재현 명령은 `bash evals/sol-followup-wsl.sh`이며 설치된 e4ab release를 교체하지 않았습니다.

요청 댓글의 ID·시각·Issue URL 일치, 허용된 사용자 숫자 ID·`User` 유형, 요청 이후 댓글, 정확한 선택지, 결정과 작업의 Issue 연결, `Store.decide`의 원자적 source event는 유지합니다. 응답 URL은 binding에서 다시 만들고 임의 댓글 링크는 채택하지 않습니다. 다른 Issue 정상 답변을 위해 실패한 요청을 임의 복구하거나 답을 추정하지 않습니다.

## 실제 연동과 잔여 범위

- 기존 실제 짧은 답 요청 [댓글 7217507147](https://github.com/ju0o/uah-integration-test-20261127/issues/2#issuecomment-7217507147) 뒤 새 사용자 댓글 0개를 이 배치 시작 때 확인했습니다. 원래 DB는 `waiting_human`이며 재실행·가짜 답변·모델 호출을 하지 않았습니다.
- Mac 전용 `github-personal` 로그인 응답은 아직 없습니다. Mac push/fetch는 여전히 NOT_TESTED이며 기존 bundle을 push로 주장하지 않습니다.
- Astra의 WSL 200 PASS/8 SKIP 및 Windows 173 PASS/35 SKIP은 Astra 코드 기준입니다. 이번 Sol 변경이 합쳐진 최종 전체 후보의 PASS는 별도 조정자 검증 전까지 주장하지 않습니다.
- 전역 설정/인증, 운영 Project 1, main, Actions, 다른 작업자 Worktree와 기존 dirty 자료를 변경하지 않았습니다. 새 상주 프로세스는 없고 ignored 재현 도구와 로그만 검토를 위해 보존합니다.
