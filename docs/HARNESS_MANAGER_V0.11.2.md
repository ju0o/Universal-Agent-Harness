# Harness Manager — V0.11.2 Personal Beta Stabilization

기준 코드 `3088c20`, provenance `bff3076`. 신규 기능 없이 **실제 자원 정리 안전 결함만** 수정했다. 기존 사용자 프로젝트·에이전트는 건드리지 않았다.

## 수정 항목과 구현

1. **임시 자료 소유권(경로 범위만 불인정)** — `taskTempRoot(taskId)`(`<OS temp>/harness-manager-tasks/<taskId>`)를 도입하고 `classifyTempAsset`가 이 루트 **내부(대소문자·구분자 정규화, realpath)** 이면서 다음이 아닐 때만 허용: Task temp 루트 자체, OS temp 루트, 프로젝트 루트, `.git` 메타데이터, 다른 프로젝트 경로, realpath 이탈(symlink/junction). 그 외는 사유와 함께 보존.
2. **보호/Archive 전 유형 적용** — `protected`/`PROTECTED`/`archived` 프로젝트의 Worktree·프로세스·임시 자료를 모두 보존(`protected-project`/`archived-project`).
3. **다른 활성 Task 공유 자원 보존** — `registered/started/running/unknown` 다른 Task가 같은 PID·경로·Worktree·temp를 참조하면 `shared-with-active-task`로 보존.
4. **merged ≠ clean+pushed** — Worktree는 `git merge-base --is-ancestor <branch> HEAD`로 **실제 병합**을 확인하고, ignored 파일이 0이며 clean+upstream+ahead0일 때만 안전. 병합 미확인/미병합은 `merge-status-unknown`/`unmerged-branch`로 **조회·검토 전용(보존)**.
5. **프로세스 종료 엄격화** — `verifyCleanupOwnership`가 Host 일치, 기록된 시작 시각과 현재 시작 시각의 **±1.5초** 일치(2분 허용 없음), **실행 파일 경로 정확 일치**를 모두 요구. 명령어 부분 일치는 사용하지 않는다. 확인 불가(시간/실행파일/host 불일치)는 보존.
6. **공통 락 RMW 전체 적용** — Registry/Tasks의 read-modify-write 전체를 `Registry/.lock`으로 감싼다. stale 회수는 60초→**10분**으로 늘려 git worktree remove·프로세스 종료 같은 느린 작업 중 회수되지 않게 했다.
7. **조용한 누락 금지** — 실행 직전 미리보기를 다시 계산하고, 선택 항목이 안전 후보/보존 후보 어디에도 없으면 `not-a-candidate-at-execution`(또는 변경 사유)로 **결과에 기록**한다.

## 검증 (격리 환경만)

| 확인 | 결과 |
|---|---|
| `npm test` | 195/195 — maintenance 안전규칙(merged 필수, ignored, task temp root, other-project/project-root/git-metadata/temp-root), process strict(host/±1.5s/executable, 2분 드리프트 거부), lock(경쟁/stale 10분), tasks, git-status |
| `--maintenance-test` | 4단계 pass — **병합된** Task A worktree+task temp만 안전, Task B·dirty(untracked)·non-task-temp 외부·protected-project 보존, 부분 완료 기록, Task→Maintenance 연결 |
| `--workspace-test` / `--tasks-test` | 회귀 10/7단계 pass (RMW 락 변경 후) |
| 실제 Registry | 읽기 전용. 이전/정리 미재실행 |

정리 유형별 안전성: Worktree=병합+clean+upstream+ahead0+ignored0만 실행(그 외 보존/조회), 프로세스=Host+시작시각+실행파일 정확 일치만 실행(그 외 보존), 임시=Task temp root 내부만 실행(그 외 보존). 확인되지 않은 유형은 조회 전용으로 표시되고 다른 기능 사용을 막지 않는다.

## NOT_TESTED / 남은 제약

- 실제 대화형 터미널/CLI 창·tmux 사람 대상 연결, WSL `wsl git`/tmux 통합은 자동 검증하지 않았다.
- symlink/junction은 realpath 경계와 `lstat`로 보존하지만, Windows junction 생성 케이스의 실제 fixture는 만들지 않았다(코드 경로 존재).
- 자동 Hook 등록·상시 감시·무조건 자동 삭제는 없다.
- 병합·공개·V1.0은 하지 않는다. 신규 개발을 종료하고 실제 사용 피드백을 기다린다.

## 코드·Portable 대응

Portable `manager/release/Harness-Manager-0.11.2-portable.exe` (215,747,211 bytes, SHA-256 `8F1CECD77802AE899531404B5FDCDFB1792F09BEF5AE4A35DEC42CB832705414`), `--smoke-gui` 종료 코드 0. 코드 커밋 `69b57a70193d2212d06017ee0e65d660c9dfab74`(workspace RMW 락 누락분 보완 포함). 이전 0.11.2 빌드는 `release/backup/`에 보존. V0.11.1·0.11.0·0.10.x·0.9.3 Portable도 보존한다.
