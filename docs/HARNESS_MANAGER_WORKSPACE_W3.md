# Harness Manager — W3 Tasks & Session (V0.11.0, #42)

기준: W2 코드 `e9855d0`, provenance `af99826`. 이 문서는 V0.11.0에서 W3 Tasks(#42)와 W1/W2 잔여 보완을 구현한 기록이다. V0.10.1·0.10.0·0.9.3 Portable은 보존한다.

## 1. W1/W2 잔여 보완

- **실행 실패 상태**: 실행 전 필수 실행 파일을 확인한다(provider CLI, powershell, wsl, tmux). 없으면 `provider-not-found`/`powershell-not-found`/`wsl-unavailable`로 **실패를 반환**하고 성공으로 표시하지 않는다. spawn은 예외 시 `spawn-failed`.
- **WSL/tmux 연결**: 실행 모드 `wsl-tmux` 추가. 세션명 검증(`[A-Za-z0-9_-]{1,40}`), Windows는 `wsl.exe -e bash -lc "exec tmux new-session -A -s <session> -c <path>"`, POSIX는 `tmux new-session -A`. WSL 미설치 시 실패로 반환.
- **Host/Provider/Account/경로 일치**: Task 생성 시 `workspacePath`가 해당 프로젝트의 실제 primary.path와 같아야 하며 다르면 `workspace-path-mismatch`. Codex 계정은 기존 프로필의 `CODEX_HOME`만 전달하고 존재하지 않으면 `codex-home-missing`.
- **20개 초과 Worktree**: `gitStatusForProject`에 offset/limit 페이징 추가. UI `더 보기`로 20개씩 추가 조회(total/hasMore 표시).
- **동시 쓰기 보호(정직한 계약)**: GUI 쓰기는 공통 advisory lock(`Registry/.lock`, O_EXCL, 60초 stale 회수)을 잡고 파일 해시로 외부 변경을 감지한다. **기존 ws CLI는 이 락을 잡지 않으므로 완전한 상호 배제가 아니다** — 완전한 동시 쓰기 보호를 주장하지 않는다. journal 실패 시 백업 복구 성공/실패를 `journal-failed`/`journal-restore-failed`로 구분한다.

## 2. W3 Tasks

### 데이터 계약
- Task는 **같은 Registry 루트**의 `<root>/Registry/tasks.json`에 저장하고, 모든 변경을 기존 `journal.jsonl`에 append한다. 프로젝트 Registry를 중복 생성하지 않는다. 동일 락·백업·원자적 쓰기·해시 검사를 재사용한다.
- 필드: id, title, role, status, projectId, workspacePath(실제 기준 경로), worktreePath, host, provider, accountId, nativeSession, tmuxSession, tmuxPane, startedAt, endedAt, lastCheckedAt, ownership{processes, worktreePath, tempAssets, tmuxSession, tmuxPane}, result, handoff, createdAt, updatedAt.
- 상태: `registered`(요청) / `started`(프로세스 시작·미검증) / `running`(검증됨) / `completed` / `failed` / `unknown`. **확인 불가는 실행 중·완료로 추정하지 않는다.**

### A. Manager에서 실행 + Task 등록
Workspace 상세의 `Task 등록 + 실행`: Task를 `registered`로 만들고, 사용자가 고른 provider(Claude/Codex/OpenCode)를 명시적으로 실행한다. 실행 성공 시 `started`, 실패 시 `failed`. 실제 세션 검증은 아래 소유권 검증으로 분리한다.

### B. 외부 시작 작업 수동 등록
Tasks 탭 `수동 등록`: 외부 터미널에서 이미 시작한 Agent를 기존 프로젝트에 연결한다. 기본 상태 `registered`. tmux 세션/pane을 기록할 수 있다.

### 소유권 검증
`소유권 검증`은 저장된 프로세스 PID에 대해 실제 OS 증거(생성 시각·명령·실행 파일)를 조회하고, provider 명령과 일치할 때만 verified로 인정한다. PID만으로 소유권을 확정하지 않는다. tmux 세션은 `has-session`으로 확인한다. 검증에서 살아있는 소유 프로세스/tmux가 없으면 상태는 `unknown`이며 `completed`로 바꾸지 않는다.

### 세션/종료 구분
- 요청(registered) → 시작(started) → 소유권 검증(running) → 완료(completed, result/handoff + endedAt)를 분리 기록.
- 종료된 세션·미확인(`unknown`)·실패(`failed`)를 구분.
- 앱은 외부 세션을 종료하지 않는다(Manager 종료가 외부 작업에 영향 없음).

### W4 Maintenance 데이터 계약
`ownedResources(task)`가 확인된 소유 프로세스, worktree 경로, 임시 자료, tmux 세션/pane을 반환한다. W3에서는 자동 삭제를 하지 않는다.

## 3. UI/UX

기존 Compact UI 유지. `Tasks` 탭: 목록, 프로젝트/Host/Provider/상태 필터, 상세(경로·세션·시각·소유 프로세스), 수동 등록, 소유권 검증, Workspace 열기, 완료+인수인계, W4 소유 자원 보기. Workspace 상세에서 `Task 등록+실행`, `WSL/tmux에서 열기`, Git `더 보기` 추가.

## 4. 검증

| 확인 | 결과 |
|---|---|
| `npm test` | 191/191 — tasks 모델, process-verify(실제 격리 프로세스 시작·검증·종료), registry-lock(경쟁/stale), workspace-launch(wsl-tmux 계획), git-status |
| `--tasks-test` (격리 Registry) | 7단계 pass: 탭 → 수동 등록(프로젝트 기준 경로+journal) → 소유권 미확인=`unknown` → 한 프로젝트 다중 Task 구분 → 완료+결과/인수인계 → W4 소유 자원 계약 → 파일 지속 |
| `--workspace-test` 회귀 | 10단계 pass 유지(실시간 Git·summary 일치·동시 변경 거부) |
| 실제 Registry | 읽기 전용. 쓰기/프로세스/세션 검증은 격리 환경에서만 |
| `npm run build` | TypeScript + Vite 통과 |

## 5. NOT_TESTED / 남은 제약

- 실제 대화형 터미널/CLI 창 spawn과 tmux 세션의 사람 대상 연결은 자동 테스트에서 실행하지 않았다(NOT_TESTED, 창/세션 방지). 계획·필요 실행 파일 확인·단일 격리 프로세스 시작/검증/종료는 검증함.
- WSL `wsl git`/tmux 통합은 WSL/GUI 환경에서 통합 검증하지 않았다(코드 경로/계획만).
- 기존 ws CLI는 advisory lock을 잡지 않는다 → 완전한 동시 쓰기 상호 배제 아님(해시로 외부 변경 감지).
- 실제 worktree 생성/정리·자동 삭제는 하지 않는다(W4 이후).
- 병합·공개·V1.0은 별도 판단.

## 6. 코드·Portable 대응

Portable `manager/release/Harness-Manager-0.11.0-portable.exe` (215,738,556 bytes, SHA-256 `B7C9FC0A35067226D38911EE75A6369B8C600CDE84E035849FF9EEB363793A33`), `--smoke-gui` 종료 코드 0. 코드 커밋 `ce290ed1ad5839273698bc9bbe39b2da0cb71713`. V0.10.1·0.10.0·0.9.3 Portable은 보존한다.
