# Harness Manager WBS

## DOGFOODING 동결 및 후속 배포 로드맵 (2026-12-03)

기준: V0.13.2 코드 `2653ae2`, provenance `e32d91a`, 최종 기록 `b3c6da1`. 개인 실사용 동결. 자율 개발·반복 QA·신규 빌드는 중단하며 아래 항목은 **BACKLOG / 계획 전용**이다. 사용자 별도 지시 시에만 착수한다.

| WBS | Issue | 범위 | 선행 | 상태 |
|---|---|---|---|---|
| CB-01 | [#45](https://github.com/ju0o/Universal-Agent-Harness/issues/45) | 초기 환경 탐지/선택, 공존 정책, 설정·계정 경계 | 별도 착수 승인 | BACKLOG |
| CB-02 | [#46](https://github.com/ju0o/Universal-Agent-Harness/issues/46) | Native CLI/tmux/Orca/Herdr 실제 호환성, 외부 자원 보호, 발견 결함 최소 수정 | CB-01 정책 | BACKLOG |
| CB-03 | [#47](https://github.com/ju0o/Universal-Agent-Harness/issues/47) | 클린 Windows 배포 검증, 라이선스/서명/설치·복구, 제한 베타 및 피드백 | CB-01/02 합격 | BACKLOG |

잠정 버전: V0.14.0 Closed Beta(3~5명) → V0.15.0 Public Beta → V1.0. 버전·출시일·공개는 별도 결정하며 기존 V0.13.2 산출물은 보존한다. Mac/Linux 배포는 각 Native 환경 실제 패키지 검증 이후 별도로 판단한다. 기존 Project 6에 CB-01~03을 BACKLOG로 연결할 때 중복 카드를 만들지 않는다. 이번 계획 등록에서는 보드 변경 미수행.

Master Epic #27. 제품 정의: [HARNESS_MANAGER_PRD.md](HARNESS_MANAGER_PRD.md).

## Workspace 통합 — 승인된 후속 범위 (2026-12-01)

V0.9.3 번역 엔진 후보(코드 `6afccba`, provenance `effaa38`)와 실행 파일을 보존한다. 이번 통합은 기존 기능 개발 종료 방침에 대한 사용자 승인 범위 확장이며, 신규 버전의 실제 구현/검증이나 V1.0 출시를 의미하지 않는다.

| 단계 | Issue | 목표 |
|---|---|---|
| V0.10 W1 | #40 | 기존 Registry/ws CLI 인수, 프로젝트 조회·검색·등록·기준 경로 확인/변경, Native CLI/tmux 열기 |
| V0.10 W2 | #41 | Git 실시간 상태, Clone/Common dir/Worktree 관계, 보호·Archive·기록과 실측 분리 |
| V0.11 W3 | #42 | 수동/자동 Task 등록, Agent/Host/Session/Workspace 소유권 연결 |
| V0.11 W4 | #43 | 기존 Janitor·종료 규칙 재사용, 정리 후보·사용자 실행·이력 |
| V0.12 W5 (제외) | #44 | SSH 원격·다중 호스트 원격 관리는 V0.12 제품 범위에서 제외. 각 컴퓨터 독립 설치/사용. SSH 자산은 Git 이력 보존 |

위 버전 배치는 계획이며 로컬 핵심 W1–W4를 우선한다. V0.12에서 W5(SSH/다중 호스트 원격 관리)는 제품 범위에서 제외한다. Shared Environment #32는 선택 확장, Orchestration #33은 Tasks의 선택적 영역으로 기존 엔진을 재사용한다. 제품은 각 컴퓨터에 독립 설치해 사용한다. V1.0 출시와 병합·공개 전환은 별도 판단이다.

### 실행 기준

W1(#40) → W2(#41) → W3(#42) → W4(#43), W5(#44)는 독립 선택 확장. W1은 기존 실제 자산 확인·GUI/CLI 데이터 일치 및 실제 Registry 읽기 전용 검증부터 시작한다. 구현 단위별 격리 fixture, 변경 파일, 확인 범위, 남은 제약, Portable 대응을 기록한다. GitHub Projects 카드 연결은 기존 보드(Project 6) 확인 후 #40~#44를 중복 없이 수행했다. V0.9.3 이전 기록과 검증은 역사 증거로 유지하며 이전 신규 기능 동결은 이번 사용자 승인 범위에서만 해제한다.

### W1(#40) 구현 기록 — 2026-12-01

[W1 구현 기록](HARNESS_MANAGER_WORKSPACE_W1.md). 기존 `Registry/projects.json`/`journal.jsonl`을 정본으로 재사용하고 GUI 전용 중복 DB를 만들지 않았다. Workspace 탭에서 조회·요약·검색·상세, 같은 파일 등록(백업+원자적 쓰기+저널), planned_path 메타데이터 변경(실제 이동 분리), OS 파일 관리자 열기(경로 없음·WSL 내부 POSIX 거부)를 구현했다. Registry 루트는 사용자 선택 > `WS_ROOT` > 없음 순으로 해석하며 개인 절대경로를 기본값으로 강제하지 않는다. 검증: 단위 173/173(workspace 9 추가), `--workspace-test` GUI 7단계 pass, 실제 Registry 읽기 전용 CLI/GUI 요약 일치(projects 64·checkouts 72·worktrees 253), build 통과. W1 범위 밖: 실제 이동·worktree·실시간 Git(W2), Tasks(W3), Janitor(W4), 다중 호스트(W5), Native CLI/tmux 자동 실행(미구현, OS 파일 관리자로 열기만).

### W1 보완 + W2(#41) 구현 기록 — 2026-12-01 (V0.10.1)

[W1 보완+W2 기록](HARNESS_MANAGER_WORKSPACE_W2.md). W1 보완: 등록·수정 시 summary 재계산·기록으로 CLI(`ws status`)와 GUI 일치, primary.path/planned_path 분리(열기·검사·실행은 primary만, planned는 메타데이터), Registry 파일 해시 기반 동시 변경 거부(외부 CLI 편집 덮어쓰기 방지), 백업/저널 실패를 성공으로 표시하지 않고 journal 실패 시 백업 복원. Native 실행: 사용자 명시 클릭 시에만 기존 PowerShell/CLI를 프로젝트 폴더에서 시작(자체 터미널/오케스트레이션 없음), Codex 프로필 CODEX_HOME 선택. W2: 선택 프로젝트 상세 진입 시 primary+checkout+worktree(≤20)만 실시간 Git 검사, 기준 clone vs 연결 worktree(git-dir/common-dir), branch/HEAD/upstream/ahead/behind/dirty/untracked/stash, 실패·경로없음·비저장소·WSL 내부 경로 구분, Registry 기록과 검사 시각 분리, Windows/`/mnt`/WSL git 엔진 구분. 검증: `npm test` 181/181, `--workspace-test` 10단계 pass(실시간 Git·summary 일치·동시 변경 거부 포함), 실제 Registry 읽기 전용 요약 일치, build 통과. NOT_TESTED: 실제 터미널/CLI spawn, WSL 내부 POSIX `wsl git` 통합. 다음: W3 #42.

### W3(#42) Tasks & Session 구현 기록 — 2026-12-01 (V0.11.0)

[W3 기록](HARNESS_MANAGER_WORKSPACE_W3.md). 잔여 보완: 실행 전 필수 실행 파일 확인(없으면 실패 반환), WSL/tmux 실행 모드(wsl.exe+tmux, 세션명 검증, WSL 미설치 실패), Host/Provider/Account/실제 경로 일치(경로 불일치·CODEX_HOME 부재 거부), Worktree 20개 초과 페이징(더 보기), advisory lock+파일 해시 동시 쓰기 보완(ws CLI는 락 미사용이라 완전 상호배제 아님을 명시), journal 복구 실패 구분. W3: 같은 Registry 루트 `tasks.json`+`journal.jsonl`에 Task 저장(프로젝트 Registry 중복 없음), 상태 registered/started/running/completed/failed/unknown 분리, A) Manager 실행+Task 등록, B) 외부 작업 수동 등록, 소유권 검증(OS 증거+provider 명령 일치, PID 단독 확정 금지, tmux has-session), 확인 불가=unknown(추정 금지), W4 ownedResources 데이터 계약(자동 삭제 없음), Manager 종료가 외부 세션 미종료. 검증: `npm test` 191/191(tasks·process-verify 실제 격리 프로세스 시작/검증/종료·registry-lock·launch wsl-tmux), `--tasks-test` 7단계 pass, `--workspace-test` 10단계 회귀 유지, build 통과. NOT_TESTED: 실제 대화형 터미널/CLI 창·tmux 사람 대상 연결, WSL wsl git/tmux 통합. 다음: W4 #43.

### W4(#43) Maintenance & Janitor 구현 기록 — 2026-12-02 (V0.11.1)

[W4 기록](HARNESS_MANAGER_WORKSPACE_W4.md). W3 보완: 기록된 시작 시각·명령·실행 파일 대조(PID 재사용 거부, WMI 시간 파싱), 수동 vs 검증 구분, tmux pane 경로로 소유권 확인(세션 존재만 불가), 완료 상태와 생존 분리(liveState), 최초 읽기 해시 기준 쓰기 거부, GUI/ws CLI 공통 `Registry/.lock`(ws.py 백업 후 save에 적용, 임시 Registry 호환성·락 충돌 검증). W4: 완료 Task 소유 자원만 후보(worktree=clean+upstream+ahead0+무변경만 안전, 프로세스=시작시각/명령 일치만, temp=temp/워크스페이스 범위만, tmux/보호/Archive 보존), 예상 디스크·메모리, 미리보기·선택 실행, 실행 직전 재검증, removed/terminated/preserved/failed/partial + journal, 프로젝트 전체 삭제·WSL 전체 종료·무관 프로세스 종료 금지, Task→Maintenance 연결. 검증: `npm test` 194/194, `--maintenance-test` 4단계(실제 temp git worktree/프로세스, Task A만 정리·B/dirty/outside 보존·부분 완료), ws CLI 호환(exit 0, 락 충돌 차단), build. NOT_TESTED: 대화형 터미널/tmux 사람 대상 연결, WSL 통합, worktree remove 강제 실패 주입. 다음: 실제 사용 단계.

### V0.11.2 Personal Beta Stabilization — 2026-12-02

[V0.11.2 기록](HARNESS_MANAGER_V0.11.2.md). 신규 기능 없이 정리 안전 결함만 수정: ①임시 자료는 경로 범위가 아니라 Task temp root 내부(realpath, symlink/junction, 프로젝트/temp 루트/.git/타 프로젝트 이탈 거부)일 때만 소유 인정 ②보호/Archive를 worktree·프로세스·temp 전체에 적용 ③다른 활성 Task가 공유하는 자원 보존 ④clean+pushed를 merged로 간주하지 않고 `merge-base --is-ancestor` + ignored0으로만 안전, 미병합/미확인은 조회·검토 전용 ⑤프로세스 종료는 Host+기록 시작시각±1.5초+실행파일 정확 일치만(2분 허용·명령 부분일치 금지), 불가는 보존 ⑥공통 락을 RMW 전체에 적용하고 stale 10분 ⑦실행 직전 비후보/변경 항목을 사유와 함께 결과 기록. 검증: `npm test` 195/195, `--maintenance-test` 4단계(병합된 A만 정리·B/dirty/비-task-temp/protected 보존·부분 완료), `--workspace-test`/`--tasks-test` 회귀, 실제 Registry 읽기 전용. NOT_TESTED: 대화형 터미널/tmux 사람 대상·WSL 통합·Windows junction fixture. 신규 개발 종료, 실제 사용 피드백 대기. 병합·공개·V1.0 없음.

### V0.12.0 Product Integration — 2026-12-02 (V0.12.0)

[V0.12.0 기록](HARNESS_MANAGER_V0.12.0.md). 메인 메뉴를 **Harness·Workspace·Tasks·Maintenance** 4개 섹션으로 확정하고 중복 메뉴(별도 Projects, 실행환경)를 통합. SSH/원격 컴퓨터 관리를 제품 범위에서 제외하고(W5 #44 제외, 로컬 Windows/WSL/macOS/Linux 유지, SSH 자산 Git 이력 보존), UI에서 SSH 타깃/등록을 숨김. Tasks에 **기존 Orchestration 자산 재사용** 선택 영역 추가: 고정 워크플로우(planner→builder→evaluator→finish)·역할·지원/미지원 범위 표시, 기존 Task↔Orchestration 기록 ID 연결(저장). 실행·중지·개입은 기존 harness CLI에서 수행하며 GUI 실행 제어는 미지원으로 표시. Maintenance/Harness 기존 기능 유지. 검증: `npm test` 195/195, `--workspace-test` 10단계, `--tasks-test` 8단계(Orchestration 연결 포함), `--maintenance-test` 4단계, build. 미지원: GUI Orchestration 실행·중지·개입, 임의 그래프 편집, Worker 로그 스트리밍.

### V0.12.1 Native Orchestration Integration — 2026-12-02 (V0.12.1)

[V0.12.1 기록](HARNESS_MANAGER_V0.12.1.md). 기존 `runtime/cli.ts`를 CLI로 실제 호출(새 엔진 아님): 가용성 확인(cli/state/node), Workspace 프로젝트 `project-add` 연결, Provider 선택 후 명시적 실행 시작(`task`+`run`; mock은 모델 호출 없이 `done`, live는 human 게이트에서 정지), `status`/`workers`/`tree`/`decisions`/`delivery` 조회, `decide`·`pause`/`resume`/`cancel` 연결, 엔진 task id를 Task에 저장. 패키지에 `dist/rules/agents/skills/workflows`를 `resources/orchestration`으로 번들하고 시스템 node 또는 Electron-as-node(`node:sqlite`)로 실행. 검증: `npm test` 195/195, `--tasks-test` 9단계(runtime 가용성·연결·mock done·engine↔Task 연결·claude human 게이트 decide+cancel), workspace 10/maintenance 4 회귀, 패키지 CLI `help` exit 0 + mock `done`. 미지원: 작업별 Model/Account GUI 선택, 임의 그래프 편집, live 자동 승인/유료 실행, Worker 로그 스트리밍, 상시 감시. NOT_TESTED: 실제 live provider 완료·세션 재개, WSL/tmux 사람 대상 연결. 병합·공개·V1.0 없음.

### V0.12.2 Live Orchestration Completion — 2026-12-02 (V0.12.2)

[V0.12.2 기록](HARNESS_MANAGER_V0.12.2.md). V0.12.1 브리지를 비동기 실행으로 보완하고 **기존 isolated live 계약 경로**를 노출. `run`을 spawn job으로 실행해 `orchestrationJob`으로 종료 코드·tail을 폴링하고, 프로젝트별 state(`stateRoot/projects/<project>`)로 큐를 분리. decisions/delivery/control/decide를 project 범위로 조회·제어. `orchestrationLiveCheck`(POSIX/WSL/사유)와 `orchestrationStartLive`가 기존 `start <config>`를 검증 후 실행하며, Windows Manager는 `live-requires-posix-manager`로 거부. 엔진 decision을 `실행기 미연결(AI 실행 안 됨)`과 `사용자 승인 대기`로 구분 표시하고 자동 승인은 하지 않음. UI는 기본 흐름(연결→목표→Provider→실행→진행)과 고급 설정(CLI/State), Live 접힘으로 정리. 검증: `npm test` 195/195, `--tasks-test` 10단계(비동기 job exited + mock done, Windows live 거부 사유, claude human 게이트 decide+cancel), workspace/maintenance 회귀. NOT_TESTED: 실제 claude/codex/opencode AI 완료, POSIX live `start` 성공·세션 재개. 병합·공개·V1.0 없음.

### V0.12.3 Native User-Project Execution — 2026-12-02 (V0.12.3)

[V0.12.3 기록](HARNESS_MANAGER_V0.12.3.md). 테스트 전용 `profile-executor`(POSIX+synthetic workspace)와 분리해 **실제 사용자 프로젝트용 Native Executor**를 기존 Controller/Worker/Store/Workflow/Handoff에 연결. `runtime/native-executor.ts` + `run-native <config>`: Windows/macOS/Linux, synthetic marker 미요구(마커 workspace는 거부), 실제 Workspace 경로만 실행, workspace/control 겹침 거부, 기존 process containment(`UahJob`/POSIX supervisor)로 소유권·receipt 기록. Task `plan` 컬럼으로 **역할별 Provider/Account/Model** 선택(plan→config roles→기본 provider), 계정은 기존 인증 상속 또는 등록 profile 사용. Claude/Codex/OpenCode 네이티브 CLI 인증·설정 사용, Claude 무인은 명시적 `allowUnattended`에서만 허용. Manager: native check/plan(파일만 생성)/start(비동기 job, 사용량 확인 대화상자), UI 역할별 선택, 기존 Mock/isolated 보존. 검증: native unit 5/5, runtime 177 pass/0 fail/35 platform skip, manager 195/195, `--tasks-test` 11단계(실제 workspace plan 생성, AI 미실행), `run-native` empty-queue smoke exit 0. NOT_TESTED: 실제 모델 호출 성공·과금, 세션 재개, Windows 등록 profile/POSIX 경로, WSL/tmux 사람 대상 연결. 병합·공개·V1.0 없음.

### V0.13.0 Master Stabilization (Stabilized Beta) — 2026-12-02 (V0.13.0)

[V0.13.0 기록](HARNESS_MANAGER_STABILIZATION_V0.13.0.md). V0.12.3 기준 전 제품 안정화. **실제 Claude E2E 검증**: `F:\Development\Projects\uah-add-native-test`에서 planner→builder→evaluator→finish가 실제 Claude CLI로 실행되어 `done`(attempt 4, failures 0), `src/add.js`·`test/add.test.js` 생성, 직접 `node --test` exit 0(3 pass), evaluator/finish 독립 verifier exit 0, 각 역할 process exit 0. 수정: Registry lock 소유권/touch/60초, WSL tmux 경로·spawn 실패, WSL git 경로, UNC/CRLF/summary/중복경로/폴더 열기, Task 시작시각·연결실패·liveState·verified 소유권, Native timeout(최대 30분)·독립 verifier·job 정리/종료/파일 pruning·polling 정리, Maintenance temp root hash·symlink·kill 재검증·lock touch·O(n²) 제거·journal 부분결과·UI 확인, Experience Loop의 완료 Task 결과 연결, Local AI dispose await·다운로드 timeout·설치 무결성·sentinel 오류, fixture userData 격리, WSL 탐색 캐시. 검증: manager 199/199, runtime 177 pass/0 fail/35 skip, tasks 11·workspace 10·maintenance 4 단계 pass. NOT_TESTED: POSIX strict cleanup, WSL/macOS/Linux 실제 실행, Codex/OpenCode E2E, 세션 재개, 성능 정량 측정, Native job의 Maintenance 소유권 등록. 병합·공개·V1.0 없음.

### V0.13.1 Final Core Stabilization — 2026-12-03 (V0.13.1)

[V0.13.1 기록](HARNESS_MANAGER_V0.13.1.md). V0.13.0 실제 Claude E2E 보존. P0-01: Experience Loop가 완료 Task를 무조건 포함하지 않고 사용자가 불러온 뒤 체크한 Task만 분석. Advisor Claude 직접/Codex·OpenCode 수동 경계 유지, 실제 Advisor E2E는 NOT_TESTED. P0-02: Native 시작 시 Manager Task 생성·`orchestrationTaskId` 연결, 종료 시 엔진 `task-record`로 상태/result/handoff/process 동기화(새 DB 없음), 실행 중 확인된 PID만 소유권 기록. 실제 Manager-연결 AI 실행은 NOT_TESTED. P0-03: Manager 종료가 외부 Agent를 죽이지 않도록 quit kill 제거, job `jobs.json`/로그 영속화·재연결, 프로젝트당 중복 실행 거부, `tasks:[id]`로 선택 Task만 실행(단위 테스트). P1: Claude 경로 유지, Codex/OpenCode 실제 E2E·WSL·POSIX·세션 재개 NOT_TESTED, 고급 JSON 유지, WSL 탐색 캐시. 검증: manager 199/199, runtime 178 pass/0 fail/35 skip, native 6/6, tasks 12·workspace 10·maintenance 4 pass. 성능은 측정값만 기록. 병합·공개·V1.0 없음.

### V0.13.2 Remaining Stabilization — 2026-12-03 (V0.13.2)

[V0.13.2 기록](HARNESS_MANAGER_V0.13.2.md). V0.13.1 보존. AI Advisor: Codex `exec --sandbox read-only --ignore-user-config`·OpenCode `run --pure` + permission deny 직접 분석 adapter와 Provider/Model UI 연결, Claude 기존 safe-mode 경로 유지. 실제 모델 분석 E2E는 NOT_TESTED(최소 승인 계획 별도). 수명주기: `--lifecycle-test` 3/3(저장 job 재연결, 외부 프로세스 비종료, 종료 후 exited 조정). 측정: unpacked smoke 3,606ms / Portable smoke 23,752ms(추출 약 20.1초 차이), Idle 328.3MB 기준선, Windows CLI 6종 확인, WSL Ubuntu/tmux 3.4 확인(실행 NOT_TESTED), Local AI RAM NOT_TESTED. 검증: manager 201/201, runtime 178 pass/0 fail/35 skip, tasks 12·workspace 10·maintenance 4 pass. 남은 사용자 검증 8개 단일 목록. 보완: Codex 다중 CODEX_HOME 전달, Claude --model, CLI --version preflight, **실제 두 Manager 프로세스 재시작** --lifecycle-restart-test 2/2, 실제 첫 화면 unpacked 443ms/FCP 544ms·Portable 18.7s, unpacked zip 배포. Closeout: OpenCode 전용 advisor agent로 write/edit/bash/webfetch/patch 비활성(실제 거부 확인), Local AI 격리 설치·한국어 번역·피크 660.6MB·dispose·제거 성공, WSL 실제 tmux 세션 cwd 확인 후 해당 세션만 종료, 완료 Manager Task Maintenance 연결 확인. manager 202/202. 병합·공개·V1.0 없음.

## Master Roadmap — Local-first (2026-12-01)

V0.5 Inspector는 [Epic #27](https://github.com/ju0o/Universal-Agent-Harness/issues/27), [Issue #36](https://github.com/ju0o/Universal-Agent-Harness/issues/36), PR #35에 연결한다. V0.6 실행 안전 실험은 [Issue #37](https://github.com/ju0o/Universal-Agent-Harness/issues/37)에서 추적한다. 아래 기존 버전별 구현·검증 증거는 변경하지 않고 보존한다.

| 단계 | WBS / Issue | 목표 및 완료 기준 | 순서 |
|---|---|---|---|
| V0.5 Harness Inspector | HM-07 / #36 | 실제 발견된 Context·Memory·Skills·Hooks·Roles·Rules·Tools·Settings의 참조 관계, 전역/계정/프로젝트 범위 및 공급자별 우선순위 표시. 중복·명시적 충돌·끊긴 참조·오래된 설정·관련성 낮은 Hook/Plugin 후보를 근거·영향 범위·확신 수준·해결 방법과 함께 제시. 발견/예상 적용/세션 검증을 분리. 정적 검사에서는 파일을 수정하거나 CLI/Hook/MCP/Plugin을 실행하지 않음. | P0 |
| V0.6 Native AI Advisor | HM-08 / #37 | 실제 CLI 버전과 공식 문서 기준으로 비대화형 실행 및 부작용 제어 가능성을 검토. 한 공급자의 명시적 점검 요청에서 자료 범위 미리보기, 기존 인증 재사용, 결과 파싱, 취소·timeout·프로세스 정리까지 최소 검증. 안전 제어를 입증하지 못한 공급자는 보류. 사용량 소비와 제한을 표시. | P1, V0.5 분석 모델 뒤 |
| V0.7 Harness Improvement | HM-09 / 신규 Issue 연결 예정 | Inspector/Advisor 결과를 Context·Skill·Rule·Role 등 변경 제안으로 바꾸고 diff·범위를 검토. 승인한 변경만 기존 백업·충돌 방지·복구 로직으로 저장. 자동 수정은 하지 않음. | P1 |
| V0.8 Experience Loop | HM-10 / #38 | 사용자가 선택한 Memory·작업 실패·피드백으로 수동 개선 후보를 생성하고 검증 전역 승격을 막음. 선택적 Harness Review Skill은 별도 승인·검토 대상으로 다룸. | P2 |
| V0.9 Release Candidate | RC-01 / #39 | 새 기능 확장 없이 AI 초안 작성·자료 일관성·공급자 제한 기록·UI 통합·사용 문서를 다듬어 V1.0 출시 후보를 만듦. V0.9.1에서 AI 초안 envelope 파싱 결함을 수정하고 검증 방법을 기록했다. 병합·공개 전환은 별도 승인. | P0 |
| V0.9.2 한국어 열람 | RC-01 / #39 | 문서 상세에 원본·한국어 번역·쉬운 설명 탭을 추가한다. 하네스 파일은 번역 결과로 바뀌지 않는다. 마스킹 원본 보존, 호출 전 원본 확인, 개별 Memory 선택, 복사-이후-변경 가져오기 거부를 실제 경로에 연결한다. 병합·공개 전환은 별도 승인. | P0 |
| V0.9.3 선택형 번역 엔진 | RC-01 / #39 | Local AI(무료 오프라인 ONNX)·My AI(기존 인증)·Disabled 3택. 설정 저장, 캐시에 엔진·모델 버전 스코프, Local 모델 설치(호환성·용량 안내·다운로드·SHA-256 무결성·실행 테스트·제거·유휴 메모리 해제), 코드·경로·설정 보존. 모델은 Portable에 미포함. 병합·공개 전환은 별도 승인. | P0 |
| V0.10 Workspace | W1 #40 / W2 #41 | Registry/ws 인수 및 실제 프로젝트 조회·검색·열기, Git·Clone·Worktree 상태 구분 | P0 |
| V0.11 Tasks & Maintenance | W3 #42 / W4 #43 | 수동 Task 및 Session·Workspace 소유권 등록과 기존 Janitor 정리 연결 | P1 |
| V0.12 Devices Workspace (제외) | W5 #44 | SSH/다중 호스트 원격 관리는 제외. 로컬 Windows/WSL/macOS/Linux만 지원. 각 컴퓨터 독립 설치 | 제외 |
| V1.0 Local-first Harness Manager | HM-11 / 신규 Issue 연결 예정 | 기존 Harness 핵심 흐름과 로컬 W1–W4 실제 사용 검증. 다중 호스트·공유·Orchestration은 출시 필수 아님. | 출시 기준 |
| Optional Extensions | #32 Shared Environment, #33 Orchestration | 기존 기능·자산을 보존하며 선택 확장으로 재분류. V1.0 출시 의존성에서 제외. V0.4 SSH 원격 관리도 이 선택 확장군에 포함. | 선택 |

현재 구현 상태, 실행 안전 실험과 남은 범위: [V0.5.0 구현 기록](HARNESS_MANAGER_V0.5.0.md), [V0.6.0 실제 점검 기록](HARNESS_MANAGER_V0.6.0.md), [V0.7.0 개선 기록](HARNESS_MANAGER_V0.7.0.md), [V0.8.0 경험 루프 기록](HARNESS_MANAGER_V0.8.0.md), [V0.9.0 출시 후보 기록](HARNESS_MANAGER_V0.9.0.md), [V0.9.1 최종 안정화 기록](HARNESS_MANAGER_V0.9.1.md), [한국어 열람 기록](HARNESS_MANAGER_TRANSLATION_KO.md), [선택형 번역 엔진 기록](HARNESS_MANAGER_TRANSLATION_ENGINE.md), [비용·AI 사용 정책](HARNESS_MANAGER_AI_COST_POLICY.md). Issue #36/#37/#38/#39는 기존 PR #35 및 Epic #27과 함께 추적한다. #32/#33은 Open 상태를 보존하면서 선택 확장으로 재분류했다.

## V0.9.3 — 선택형 번역 엔진 (2026-12-01)

문서 상세 번역 탭에 엔진 선택(Local AI / My AI / Disabled)을 추가하고 사용자 데이터에 저장한다. Local AI는 검증된 ONNX INT8 모델(`teamwon/opus-mt-en-ko-onnx`, base Helsinki opus-mt-tc-big-en-ko, CC-BY-4.0)을 설치할 때 호환성 확인·용량 안내·다운로드·SHA-256 무결성 검사·실행 테스트 후에만 활성화하며, 제거와 90초 유휴 메모리 해제를 지원한다. sepvoc 모델이라 출력은 별도 target 토크나이저로 디코딩한다. 구조 보존: frontmatter·코드 펜스·인라인 코드·링크·URL 원문 유지. 캐시는 엔진·모델 버전 스코프를 포함한다. 모델은 Portable에 포함하지 않으며 미설치 상태에서도 프로그램은 정상 동작한다.

검증: `npm test` 164/164, build 통과. `--translation-test` 12단계 통과(엔진 선택기·미설치 설치 CTA·Disabled 탭 숨김 포함). `--local-mt-install-test` pass(실제 다운로드·무결성·설치·자기검증), `--local-mt-dispose-test` pass(유휴 해제 시 ONNX 파일 잠금 해제), `--local-mt-test` pass(한글 생성·코드 펜스 보존). 재설치 안전은 `install-swap` 단위 테스트로 확인. 측정(이 PC, CPU): 로드 약 1.3초, 문장당 약 90–150ms. 코드 커밋 `6afccba`, Portable `Harness-Manager-0.9.3-portable.exe`(215,715,786 bytes, SHA-256 `84E57259EE29D6CB32FD996F4795083BAA00AC84704326458F3F31E3F4553600`). 병합·공개 전환은 별도 승인. 실제 사용 피드백 전까지 신규 기능 개발 종료.

## V0.9.2 — 한국어 열람 (2026-12-01)

문서 상세 화면에 종류별 한국어 보기 탭을 추가한다. Context·Memory·Skills·Roles·Rules는 `원본 · 한국어 번역 · 쉬운 설명`, Hooks·Tools·Settings(MCP 포함)는 `원본 · 쉬운 설명`이다. 직접 실행은 Claude Code Windows 네이티브 + 명시적 확인에서만 모델을 호출하고, Codex·OpenCode는 수동 프롬프트 복사·가져오기 흐름만 제공한다. 번역 캐시는 앱 사용자 데이터의 `translation-cache.json`(최대 200개)에 표시용으로만 저장하며 원본 파일에 절대 쓰지 않는다. 프롬프트 복사 시점의 원본 해시를 기록하고, 복사 이후 원본이 바뀌면 가져오기를 `translation-import-stale`로 거부한다.

검증: `npm test` 148/148, TypeScript 및 Vite production build 통과. 격리 fixture의 실제 Electron GUI에서 탭 표시→기본값 저장→캐시 표시→요청 버튼 비활성→공급자·경로 가드→수정 후 갱신 표시→수동 가져오기 저장→stale 가져오기 거부→설명 전용 탭까지 9단계 통과. 실제 모델 호출 없음(직접 번역 요청 버튼을 누르지 않음). AI 초안 적용 경로는 마킹 표시 잔존 차단에 더해 마스킹된 원본값 전수 존재 검사를 통과해야 하며, Experience에서 선택한 Memory 경로 외 스캔 Memory는 읽지 않는다.

Portable: `manager/release/Harness-Manager-0.9.2-portable.exe` (Windows x64, 94,406,957 bytes, SHA-256 `339374A7686D064F8B82FCCBB015F0FCEEB9A4D3D909EA5ED7DB7BF347AF76C8`). Packaged `--smoke-gui` 종료 코드 0. 기존 0.9.1 이하 Portable은 그대로 보존한다. 코드 서명·전용 아이콘이 없어 SmartScreen 경고 가능. Draft PR #35는 미병합이며 Portable은 로컬 개인용 후보다.

### V0.5 분석 하위 작업

| 하위 ID | 작업 | 통과 기준 |
|---|---|---|
| HM-07A | 정적 참조 그래프 | 스캔된 파일에서 문법을 이해하는 parser 기반 참조만 연결하고 실제 존재/부재를 검사. 텍스트 우연 일치를 명시적 참조로 만들지 않음 |
| HM-07B | 적용 범위와 우선순위 | 공급자 공식 규칙 및 기존 설치 버전에 근거한 사용자/계정/프로젝트 계층을 표시. 지원 근거가 없으면 unknown/unsupported |
| HM-07C | 충돌·중복 후보 | exact duplicate와 의미상 유사 후보를 구분. 자동 삭제, 자동 병합, 사용 안 함 단정 금지 |
| HM-07D | Hook·Plugin 위험/관련성 후보 | 선언된 이벤트·조건·범위와 명시적 공급자 필드로 판단. 프로젝트/호스트 무관성은 근거가 있는 경우에만 후보로 표현 |
| HM-07E | 설명 UI와 재확인 | 각 진단에 실제 파일 근거, 범위, 상태(발견/적용 예상/실제 검증), 영향, 확신, 사용자 해결 경로를 표시. 파일 변경 없는 검사 확인 |

| 순위 | Issue | 목표 | 현재 구현/증거 | 남은 완료 기준 |
|---|---|---|---|---|
| M0 | #27 | 제품 정의·구 자산 보존·WBS | PRD/WBS와 Draft PR #35 존재 | 범위·상태 동기화; 미병합·미배포 |
| P0 · M1 | #28 HM-01 | Windows/WSL/macOS/Linux 실행환경 구분, 공급자 설정 경로, 실제 CLI 연결 | Windows GUI의 Windows Native, WSL Native, `WSL → Windows CLI wrapper`를 유지. V0.4.0은 기존 OpenSSH Host alias 등록·상태 확인 및 macOS/Linux Native 스캔을 추가. 실제 Mac에서 Claude/Codex/OpenCode 설정 탐색과 원격 CLI 경로 stat 확인, Electron GUI 공급자/계정 전환 통과. CLI는 실행하지 않음. | Mac Native GUI 탐색 완료. MainPC Windows/WSL 기존 경로 유지. ASUS는 이전 bounded SSH timeout 이후 오프라인 보류; Linux Native 실제 호스트 검증 미완료. 원격 설정 우선순위 전체 분석은 미지원 |
| P0 · M2 | #29 HM-02 | 공식 파일 편집/생성/검증/복구 | 격리 GUI에서 열람→diff→저장→재열람→복구. 사용자/프로젝트 범위 생성·삭제·백업 복구와 동시 변경 거절을 검증. V0.4.0은 동일 원격 파일 allowlist, SHA-256 비교, 원격 백업 및 복구를 추가하고 Mac의 task-owned fixture에서 CRUD/restore를 검증. 원격 write는 atomically replace. 실제 사용자 설정은 변경하지 않음. |
| P1 · M3 | #30 HM-03 | 실제 적용 범위와 충돌 분석 | Claude 설정 레이어 우선순위/충돌 진단 유지; Windows GUI의 WSL 설정 레이어 읽기는 worker에서 수행 | Claude Native 실제 적용 미확인. Codex/OpenCode 우선순위와 충돌은 확인되지 않은 상태로 남기며 공식 근거가 생긴 범위만 구현 |
| P0 · HM-04 | #31 | Codex 다중 `CODEX_HOME` 발견·등록·전환·설정 관리, OpenCode 지원 및 OS 경로 검증 | Windows GUI의 다중 홈 탐색에 더해 실제 WSL `codex1/2/3` 래퍼에서 각각 선언한 Windows `CODEX_HOME`을 별칭으로 연결. 세 별칭 모두 각기 다른 설정 루트와 인증 파일 존재 확인. 인증 파일 내용과 모델 호출은 금지/미수행. 사용자 설정 탐색/편집/복구·Codex2/3 전환 흐름 통과 | OpenCode 전용 계정 탐지 여부와 macOS/Linux Native UI는 미검증. Windows/WSL wrapper 외 계정 등록/삭제는 Manager 메타데이터만 관리. WSL Native Codex 인증은 별도 |
| Optional | #32 HM-05 | 선택적 공유 자산 및 Identity | 기존 공유 자산·설계 보존, 기본 local-first 흐름과 분리 | V1.0 필수 아님; 사용자가 명시적으로 선택하는 경우에만 공유 범위·해제·프로젝트 격리를 검증 |
| Optional | #33 HM-06 | 독립 Orchestration 선택 연결 | 기존 실행 자산 보존, Manager 연결은 선택 확장 | V1.0 필수 아님; 기존 Orchestration 단독 동작을 유지하고 필요 시 연결 관계만 안전하게 표현 |

2026-11-30 갱신: MainPC Windows GUI에서 Windows Native, WSL Native, 실제 셸 정의로 탐지한 WSL→Windows wrapper를 각각 표시한다. wrapper 모드에서는 Windows 사용자 설정 경로를 사용하며 WSL Native HOME과 섞지 않는다. `codex1/2/3` 별칭·실행 파일·세 CODEX_HOME 매핑을 현재 `.bash_aliases`에서 읽기 전용 확인했고, GUI 프로필 선택에서 각 설정 루트로 전환했다. Codex 인증 파일은 세 경로에서 존재 여부만 확인했으며 내용은 열지 않았다. Claude/OpenCode wrapper 설정 경로 역시 실제 GUI의 홈 화면에 표시했다. CLI, hook, MCP 서버는 실행하지 않았다.

UI fixture에서 설정 편집·저장·재열람·백업 복구, 프로젝트 Skill 생성·지원되는 자동 호출 비활성화/활성화·삭제·복구까지 검증했다. 실제 사용자 설정은 변경하지 않았다. 기능별 생성/삭제 지원은 provider-scope에 제한되어 있으며 Hooks/MCP/Settings의 전용 구조 편집, 전체 provider matrix, 적용·충돌 진단, macOS/Linux Native Manager, remote hosts, 선택적 공유 자산, orchestration lineage는 미완료다. ASUS는 보류한다. tmux는 변경하지 않았다. 앱은 세션·창·Pane이나 AI를 자동 생성하지 않는다. PR #35는 Draft이며 병합·배포하지 않는다.

2026-11-30 개인용 V0.1 후보: `manager/release/Harness-Manager-0.1.0-portable.exe` (Windows x64, 94,326,031 bytes; SHA-256 `0221831850DE823B4546DF62C4DD1840374906132CB69FA9F74028067868ACEB`). Electron Builder Portable 산출 및 패키지 내부 앱 `--smoke-gui` 종료 코드 0. ASAR 130개 항목 검사에서 로컬 인수인계 문서/인증 파일 경로 패턴 0건. 72/72 단위·통합 테스트, Claude Hook/MCP GUI CRUD, Codex Agent 생성 GUI, OpenCode project MCP JSON GUI CRUD 검증. 코드 서명·전용 아이콘이 없어 SmartScreen 경고 가능. P1은 부분 완료: Codex MCP 전용 CRUD, Codex/OpenCode Hooks 관리, OpenCode 역할, 구조화 Settings 완성, 전 공급자 Memory 관리, Mac/Linux Native 및 원격·충돌·공유·Orchestration 후속 기능은 남아 있다. 개인용 실행 후보이며 공개 배포나 P1 전체 완료를 뜻하지 않는다.

2026-11-30 P1 추가: Hooks는 Claude Code 명령 Hook의 사용자/프로젝트 설정에서 event/matcher/command/timeout 생성·수정·제거를 지원(명령 미실행, 격리 GUI 검증). Tools는 Claude 프로젝트 `.mcp.json`의 stdio/HTTP/SSE 항목 추가·편집·제거, OpenCode JSON 파일의 `mcp.servers` local/remote 항목 추가·편집·제거 및 disabled 전환을 지원한다. 비밀 필드는 편집 화면에서 노출하지 않고 연결 상태는 미확인으로 표시(각각 격리 GUI CRUD 통과, 서버 미실행). JSONC 설정은 주석 보존을 위해 구조화 저장을 제공하지 않고 원본 편집을 사용한다. Roles는 Claude Markdown 흐름을 유지하고 Codex 사용자/프로젝트 `.codex/agents/<id>.toml` 생성 UI를 추가; 필수 `name`, `description`, `developer_instructions` 직렬화 및 격리 `CODEX_HOME` GUI 생성 통과. 전용 Codex 기존 Agent 편집은 원본 TOML 편집을 사용한다. Codex MCP 전용 CRUD, Codex/OpenCode Hooks 관리, OpenCode 역할, 구조화 Settings 전체 입력 UI, 모든 공급자의 Memory 관리, Mac/Linux Native·원격·충돌·공유·Orchestration 기능은 여전히 미완료/미검증이다.

2026-11-30 UI/UX 0.2.0: 기본 진입을 8개 기능의 2열 대시보드로 바꾸고 AI 공급자와 실행 환경을 상단으로 이동했다. WSL 홈 연결 관리는 별도 화면으로 옮겼고 `docker-desktop` 대신 `UAH-Ubuntu-24.04`를 기본 선택한다. Projects는 native 폴더 선택, 검색, 최근 프로젝트 로컬 기록을 제공한다. Agents 중복 탭을 제거하고 Roles 기능으로 통합했다. 기능 목록은 검색·키보드 접근이 가능한 간결한 행으로 표시하고 긴 원본 경로는 상세로 옮겼다. CLI 발견/설정 발견/적용 검증을 분리했으며 Windows GUI의 오래된 PATH를 보완하도록 Claude의 사용자 설치 경로 fallback을 추가했다. `npm test` 72/72, production build, Electron renderer 화면 캡처(기능·프로젝트·WSL 연결 설정), Windows Portable 0.2.0 빌드 및 packaged `--smoke-gui` 종료 코드 0. 캡처는 자동화된 hidden-window renderer 증거다. macOS/WSL Native/ASUS와 실제 적용 여부는 이번에 검증하지 않았다. 증거와 실행 파일 경로는 [UIUX 0.2.0 기록](HARNESS_MANAGER_UIUX_0.2.0.md). Portable 0.1.0은 기존 SHA-256으로 보존했다.

2026-11-30 UI/UX 0.2.1: 메인 2열 대시보드와 공급자 전환을 유지하면서 본문 가독성, 대비, 줄 간격, Markdown 상세 표시를 보완하고 SVG 아이콘 체계에서 이모지 혼용을 제거했다. Context 상세는 파일을 `settings`로 잘못 분류하던 목록 라우팅을 수정해 지침 Markdown을 렌더링하고, 코드 예시를 제외한 명시적 `@*.md` 참조와 스캔 범위의 파일 대상을 구분해 표시한다. 세션 로딩 및 외부 가져오기 승인은 Manager에서 확인하지 않았다고 명시한다. AGENTS.md 설명을 Claude Code 공식 문서의 조건부 fallback 규칙에 맞추고, 없는 선택 파일은 오류가 아닌 선택 추가로 표시한다. Memory는 인덱스 제목/파일명만 보이던 상세 흐름을 고쳐 topic 파일 본문을 읽고 Markdown으로 표시하며, 발견된 등록 프로젝트와 slug가 정확히 대응할 때만 프로젝트 이름을 붙인다. 미확인 프로젝트 소속은 추정하지 않는다. 프로젝트 필터, 본문 검색, 메모리 항목별 상세를 추가했다. Hooks는 이벤트별로 그룹화하고 Hook 순번·조건·명령·범위·제한 시간을 표시한다. matcher가 없으면 명령 내부 조건까지 검사하지 않았음을 보여주며, 명령에 Paseo/Orca/Herdr 문자열이 있을 때만 해당 근거를 표시한다. Skills/Roles/Rules/Settings의 미분류 파일명과 JSON 키는 사용자용 명칭으로 대체하고 경로/키/명령은 고급 정보로 이동했다. Projects는 폴더 선택·검색·최근 등록 항목을 우선하고 직접 경로 입력은 고급 섹션에 둔다. `npm test` 72/72, production build, Windows x64 Portable 0.2.1 패키징 및 `--smoke-gui` 종료 코드 0. 실제 설정 파일 편집/저장은 이번 UI 개선 QA에서 수행하지 않았다. 실제 Hook 실행 및 AI의 지침 적용 여부도 검증하지 않았다. 기존 0.2.0/0.1.0 실행 파일 해시를 확인해 보존했다. 세부 증거와 제한은 [UIUX 0.2.1 기록](HARNESS_MANAGER_UIUX_0.2.1.md). Draft PR #35는 미병합이며 Portable은 로컬 개인용 후보다.

## V0.4.0 — Multi-host Native Environment (2026-12-01)

Windows GUI에서 기존 OpenSSH 설정의 alias를 등록하고 실행환경 상단 메뉴로 선택한다. 연결 상태는 online/offline, timeout, SSH 인증 필요, 원격 권한 부족, 원격 Node 미설치를 구분한다. macOS/Linux 요청은 기존 `ssh` 실행 파일과 사용자 OpenSSH 설정만 사용하며 요청마다 제한 시간이 있는 프로세스를 실행한다. 서버, daemon, relay, 터미널은 추가하지 않았다.

원격 탐색은 Claude/Codex/OpenCode의 허용된 설정 파일만 제한된 스냅샷으로 가져와 기존 스캐너/UI에 전달한다. 인증·세션·SQLite·JSONL 파일은 스캔/편집에서 제외하며, CLI는 경로 존재만 확인한다. 원격 설정 파일의 읽기/생성/편집/삭제/백업/복구는 최신 스캔 allowlist, 원격 루트·심볼릭 링크 검사, 1 MiB 파일 제한, 형식 검사, 변경 hash, 같은 디렉터리 백업을 통과해야 한다. 스냅샷 임시 디렉터리는 요청 종료 시 지운다. 원격 프로젝트 경로는 대상 호스트마다 따로 저장한다.

검증: `npm test` 93/93, TypeScript 및 Vite production build 통과. 격리 `UAH_TEST_USERDATA`의 실제 Electron GUI에서 `mac` alias 등록→SSH 상태 확인→Claude/Codex/OpenCode 전환 및 원격 경로 렌더링을 통과했다. 원격 Mac의 별도 `/tmp` fixture에서 지침 파일 생성→편집/백업→정확한 원문 복구를 확인하고 fixture 및 테스트 Manager 데이터/캡처를 제거했다. 사용자 설정은 변경하지 않았다.

제한: MainPC Windows Native, WSL Native 및 WSL→Windows wrapper 코드는 유지했으며 이번 원격 GUI 테스트는 Mac SSH 경로에서 수행했다. ASUS는 기존 확인에서 SSH timeout이었으며 재시도하지 않았다. Linux Native 실제 호스트, 전체 설정 precedence 진단, 원격 프로젝트 폴더 탐색기, 대형 스냅샷은 미검증/미지원이다. SSH alias 등록은 현재 Windows 사용자 `.ssh/config`의 Host 항목을 요구한다. OpenSSH 연결 시 원격 Node.js가 필요하다. CLI/Hooks/MCP/plugin/model은 실행하지 않는다.

Portable 경로·SHA-256과 packaged GUI 결과는 [V0.4.0 검증 보고서](HARNESS_MANAGER_V0.4.0.md)에 기록한다. 기존 버전은 보존한다.

V0.2.1 시각 검증: 합성 기억 자료와 격리 `CLAUDE_CONFIG_DIR`를 사용해 Electron hidden renderer에서 Memory 목록·상세를 캡처했다. 본문 Markdown, 확인되지 않은 프로젝트 표시, 저장 파일 경로 고급 영역을 확인했다. 캡처는 [UIUX 0.2.1 기록](HARNESS_MANAGER_UIUX_0.2.1.md)에 포함한다. 물리 데스크톱 입력이나 실제 AI 적용 검증은 아니다.

## V0.3.0 — Native Harness Management (2026-11-30)

V0.3.0 reuses the existing 8-function UI and guarded file/backup infrastructure. Provider-specific management now includes Codex `config.toml` MCP entries, `hooks.json` command hooks, plugin enable state and structured root settings; OpenCode `mcp.servers` JSONC entries, plugin references and project/global Agent Markdown roles; and Claude topic Memory read/edit/delete/backup-restore. Codex and OpenCode hook/plugin inspection is static and never invokes handlers, connects MCP servers, installs packages, or calls a model. OpenCode's native agent name is derived from the file name; MCP disable uses the provider's `disabled` field. OpenCode has no separate declarative Hook config in this implementation; plugin-code hooks remain read-only plugin behavior.

Validation: `npm test` 88/88; Electron hidden-window GUI CRUD for Codex MCP + command Hook + Agent/settings, OpenCode JSONC MCP + plugin reference + Agent role create/edit/delete/restore, and isolated Claude Memory body/edit/delete/restore. App smoke and Portable package are reported separately below. User configuration/authentication were not edited or read for content. No CLI, Hook, MCP transport, or model execution was used. Memory UI GUI test found and fixed a restore allowlist gap: a removed topic can be restored only within a discovered Claude `memory/` directory and only as a non-index Markdown topic.

Portable: `manager/release/Harness-Manager-0.3.0-portable.exe` (Windows x64). This personal candidate is unsigned and retains Electron's default icon; macOS/Linux Native GUI, real provider application behavior, OpenCode runtime hooks, and orchestration lineage remain unverified/out of scope for this version. Previous portable artifacts remain in `manager/release`.

V0.3.0 packaging result: `manager/release/Harness-Manager-0.3.0-portable.exe`, Windows x64, 94,351,754 bytes, SHA-256 `D29DEE81E72B53ACE0051C7138DC441C63F3FAD923E24D4D09012AD34F2B1421`. Packaged `--smoke-gui` exit code 0. The previous 0.1.0/0.2.0/0.2.1 Portable artifacts remain alongside it. Detailed scope and limits: [V0.3.0 report](HARNESS_MANAGER_V0.3.0.md).
