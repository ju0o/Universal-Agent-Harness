# Harness Manager — Workspace W1 보완 + W2 Git 상태 (V0.10.1, #40/#41)

기준: W1 코드 `445d351`, provenance `5cf38cb`. 이 문서는 V0.10.1에서 W1 남은 부분을 보완하고 W2(#41) Git 상태/관계를 구현한 기록이다. V0.10.0·V0.9.3 Portable은 보존한다.

## 1. W1 보완

- **CLI/GUI summary 일치**: 등록·경로 변경 시 `computeSummary`로 Registry `summary`(projects/by_status/checkouts/worktrees/dirty_paths/unpushed_paths)를 재계산해 같은 파일에 기록한다. GUI는 같은 계산을 표시하므로, `ws status`(파일 summary 출력)와 GUI가 등록/수정 이후 일치한다.
- **primary.path ↔ planned_path 구분**: 화면에 `실제 기준 경로(primary.path)`와 `계획 경로(planned_path · 실제 이동 아님)`를 분리 표시. 두 값이 다르면 안내 문구를 띄우고, 폴더 열기·Git 검사·실행은 **primary.path만** 사용한다. planned_path는 `applyPlannedPath`로 메타데이터만 바꾸고 `path_migrated=false`를 유지한다(실제 이동은 별도 작업).
- **동시 변경 보호**: `getState`가 Registry 파일 SHA-256(`registryHash`)을 반환한다. GUI는 이 해시를 등록/경로 변경에 `expectedHash`로 전달하고, main은 현재 파일 해시와 다르면 `registry-changed-externally`로 **쓰지 않고 거부**한다(CLI 등 외부 편집 덮어쓰기 방지). commit 내부에서도 read→write 사이 해시를 재확인한다.
- **백업/저널 실패를 성공으로 표시하지 않음**: 쓰기 순서는 ① 해시 일치 확인 → ② 백업(필수, 실패 시 중단) → ③ summary 재계산 → ④ tmp→replace → ⑤ journal append(필수). journal 실패 시 방금 만든 백업으로 파일을 되돌리고 `journal-failed`로 실패 반환한다. `backup-failed`/`write-failed`도 실패로 반환한다.

## 2. Native 실행 연결 (명시적 실행 전용)

프로젝트 상세에서 사용자가 직접 누를 때만 시작한다. 자체 터미널·오케스트레이션 엔진을 만들지 않고 기존 PowerShell/CLI를 프로젝트 폴더에서 띄운다.

- **폴더 열기**: OS 파일 관리자(`shell.openPath`, primary.path 검증).
- **터미널에서 열기 / Claude·Codex·OpenCode 실행**: `buildLaunchPlan`(순수)으로 실행 계획(cwd, 셸, 명령, env)을 만들고 `runLaunchPlan`이 detached로 시작. Windows는 `powershell.exe -NoExit -Command Set-Location ...; <provider>`.
- **Codex 계정 프로필 선택**: 기존 GUI의 Codex 프로필 목록에서 고른 `CODEX_HOME`만 env로 전달. 프로필이 없으면 기본 계정. 개인 별칭을 제품 기본값으로 강제하지 않는다.
- 실행 계획은 단위 테스트로 검증한다. 실제 터미널 프로세스 spawn은 자동 테스트에서 실행하지 않는다(불필요한 창/세션 방지) — **NOT_TESTED**로 표기한다. 사용자가 버튼을 누를 때만 동작한다.

## 3. W2 Git 상태 및 관계 (#41)

- **실시간 검사**: 프로젝트 상세 진입 시 선택한 프로젝트의 primary + checkout + worktree 경로(최대 20개)만 검사한다. 전체 스캔·상시 프로세스 없음. `다시 검사` 버튼으로 재실행.
- **기준 clone vs 연결 worktree**: `git rev-parse --absolute-git-dir`와 `--git-common-dir` 비교로 구분. worktree의 gitDir가 `<common>/.git/worktrees/*`면 연결 worktree.
- **상태**: `git status --porcelain=v2 --branch --show-stash`로 branch/HEAD/upstream, ahead/behind, dirty(변경/스테이징), untracked, stash를 파싱. `classifyGitStatus`가 clean/dirty/ahead/behind/no-upstream/detached로 분류.
- **실패·예외 구분**: path-missing, not-a-repo(git-failed), wsl-unavailable을 별도 클래스로 표시. Registry 기록(상태·last_verified_at·live_session)과 실시간 검사 결과(검사 시각)를 화면에서 분리 표시한다.
- **엔진 구분**: Windows 경로는 `git`, `/mnt/<letter>`는 네이티브 경로로 변환해 `git`, `/home`·`/mnt/wsl` 같은 WSL 내부 POSIX 경로는 `wsl git`으로 실행한다.
- 보호/Archive 상태는 Registry 표시를 그대로 유지하며, 검사는 읽기 전용이다.

## 4. 검증

| 확인 | 결과 |
|---|---|
| `npm test` | 181/181 — workspace-registry, workspace-launch(계획), git-status(파서/분류 + 실제 temp repo 통합) 추가 |
| `--workspace-test` (격리 Registry) | 10단계 pass: 탭/목록/검색/상세/**실시간 Git(base clone)**/**summary 일치**/등록(백업+저널)/planned_path 메타데이터/없는 경로 열기 거부/**동시 변경 거부** |
| 실제 Registry 읽기 전용 | CLI `ws status`와 GUI 요약 일치(projects 64 · checkouts 72 · worktrees 253). 쓰기/실행/Worktree 검증은 격리 환경에서만 수행 |
| `npm run build` | TypeScript + Vite 통과 |

## 5. 남은 제약 / NOT_TESTED

- 실제 터미널/CLI **spawn**은 구현했으나 자동 테스트에서 실행하지 않았다(NOT_TESTED). 사용자 명시 클릭 시에만 동작.
- WSL 내부 POSIX 경로의 `wsl git` 검사는 이 환경에서 통합 검증하지 않았다(코드 경로만 존재). Windows 네이티브/`/mnt/<letter>`는 실제 temp repo로 검증.
- 실시간 검사는 선택 프로젝트 상세 진입 범위(최대 20경로)로 제한한다.
- 실제 파일 이동·worktree 생성/정리는 W2 이후 별도(현재는 Git 상태/관계 조회만).
- 병합·공개·V1.0은 별도 판단.

## 6. 코드·Portable 대응

Portable `manager/release/Harness-Manager-0.10.1-portable.exe` (215,726,754 bytes, SHA-256 `EDDEEFAEECB77A2C252E62330A794636FB62594702DE1F753D3ACE535F5DA0FD`), `--smoke-gui` 종료 코드 0. 코드 커밋 `e9855d0f540a8feae84c2a75cfe899a25c850a14`. V0.10.0·0.9.3 Portable은 보존한다.
