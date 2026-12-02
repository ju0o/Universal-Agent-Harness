# Harness Manager — V0.12.1 Native Orchestration Integration

기준 V0.12.0 코드 `c34bdee`, provenance `1761319`. 기존 기능을 유지하고 Orchestration을 **기존 runtime/harness CLI에 실제 연결**했다. 새 엔진은 만들지 않았다.

## 1. 실제 연동 방식

- 기존 `runtime/cli.ts`(Controller·Worker·Store·tmux, `node:sqlite`)를 CLI로 호출한다. 엔진 코드를 복제·재작성하지 않는다.
- 실행 엔진 설치/가용성 확인: `orchestrationStatus()`가 CLI 경로·state 디렉터리·node provider를 확인하고 `node <cli> help` 성공 여부로 사용 가능을 판정한다. 캐시 10초.
- CLI 경로 해석: 설정값 > `UAH_ORCH_CLI` > 패키지 포함본(`resources/orchestration/dist/runtime/cli.js`) > 개발 저장소(`../dist/runtime/cli.js`).
- State: 설정값 > `UAH_ORCH_STATE` > 앱 사용자 데이터 `orchestration-state`(로컬). 기존 사용자 인증/환경은 건드리지 않는다.
- 실행 주체: 시스템 `node`가 있으면 사용, 없으면 `ELECTRON_RUN_AS_NODE=1`로 Electron을 Node로 실행(패키지 환경). `node:sqlite` 동작 확인.
- 패키지 포함: `extraResources`로 `dist/`, `rules/`, `agents/`, `skills/`, `workflows/`를 `resources/orchestration/`에 번들. 컨텍스트 루트(`../../`)가 이를 찾는다. 패키지에서 CLI `help` exit 0, mock task `run`이 `state: done`으로 완료됨을 확인.

## 2. GUI 기능 (Tasks → Orchestration)

- **프로젝트 연결**: 선택한 Task의 Workspace 프로젝트(실제 primary 경로)를 `project-add`로 기존 Orchestration에 연결.
- **지원 워크플로우 선택**: 표준 고정 워크플로우(planner→builder→evaluator→finish, 실패 경로 builder/planner/pm, 한도 3)만 지원. 임의 그래프는 미지원으로 표시.
- **Provider 선택 + 명시적 실행 시작**: mock/claude/codex/opencode 중 선택, 목표 입력 후 사용자가 `실행 시작`을 눌러야 `task` + `run`이 실행된다. 결과 task id와 run 결과를 표시.
  - **mock**: 모델 호출 없이 엔진이 실제로 완료(`done`).
  - **claude/codex/opencode**: 엔진의 human decision 게이트에서 멈춘다. 이 브리지는 자동 승인하거나 유료 호출을 만들지 않는다.
- **진행 상태/관계**: `status`, `workers`, `tree`로 Task·역할·Provider·부모/자식(previousId)·세션·진행 상태를 표시.
- **사용자 결정**: `decisions`의 옵션을 버튼으로 표시하고 `decide <id> <choice> <actor>` 기록.
- **pause/resume/cancel**: `pause`/`resume`/`cancel <task>` 연결.
- **결과·Handoff**: `delivery` 조회.
- **Task 연결**: Worker/Task의 engine task id를 현재 Task에 `orchestrationTaskId`로 저장(수동 문자열만으로 연결 표시하지 않고, 엔진에서 조회한 실제 id를 저장).
- **완료 → Maintenance**: Task 완료 후 기존 Maintenance 후보로 연결(기존 흐름 유지).

## 3. 제외/미지원 (지원으로 표시하지 않음)

- 작업별 Model/Account 선택(기존 CLI `accounts` 프로필에서 관리), 임의 커스텀 그래프 편집기, GUI live provider 자동 승인/유료 실행, Worker 로그 실시간 스트리밍, 상시 감시 프로그램.
- SSH/원격 Devices는 V0.12.0대로 제외. 기존 SSH 타깃이 저장돼 있어도 UI는 로컬 환경만 노출.
- Maintenance 미검증 정리 유형은 조회 전용 유지.

## 4. 검증 (격리 환경, 유료 모델 호출 없음)

| 확인 | 결과 |
|---|---|
| `npm test` | 195/195 |
| `--tasks-test` | 9단계 pass — runtime 가용성, 프로젝트 연결, **mock run 완료(done)**, engine task↔Task 연결, **claude는 human 게이트에서 멈춤 → decide + cancel 기록** |
| `--workspace-test` / `--maintenance-test` | 회귀 pass (10 / 4단계) |
| 패키지 runtime | `resources/orchestration` 포함 확인, CLI `help` exit 0, mock task `run` `state: done` |
| 실제 사용자 자원 | SSH/인증/Registry 미변경, Registry 읽기 전용. 유료 모델 호출 없음 |

## 5. 남은 제약 / NOT_TESTED

- 실제 claude/codex/opencode 모델 실행은 하지 않는다(엔진 human 게이트에서 멈춤, 비용 없음). 실제 provider 완료·세션 재개는 기존 CLI/isolated 절차가 필요하며 이 GUI 범위 밖이다.
- 작업별 Model/Account 선택, GUI 그래프 편집, 로그 스트리밍은 미지원.
- 실제 대화형 터미널/tmux 사람 대상 연결, WSL `wsl git`/tmux 통합은 이전과 동일하게 NOT_TESTED.
- 병합·공개·V1.0은 별도 판단.

## 6. 코드·Portable 대응

Portable `manager/release/Harness-Manager-0.12.1-portable.exe` (215,906,218 bytes, SHA-256 `763190DCE9CA717368B34A7A1637BAA300980987A70E125C2D42A38AD18F0B70`), `--smoke-gui` 종료 코드 0. 코드 커밋 `d0be093125fbfb25861221ea315644f87a13ae70`. V0.12.0 이하 Portable은 보존한다.
