# 구조와 데이터 흐름

## 2026-12-03 계획 — 외부 실행 환경과의 공존 경계

CB-01 #45 / CB-02 #46 / CB-03 #47의 후속 계획이며 현재 구현 완료를 뜻하지 않는다. V0.13.2 개인 실사용 동결을 유지한다.

- 기존 Native CLI, tmux, Orca, Herdr를 별도 실행 주체로 취급한다. 기존 프로그램의 제거, 인증 이동, Hook 자동 주입 또는 전용 연동을 요구하지 않는다.
- 탐지/등록/제어 권한 분리: 외부 자원과 불명 소유권은 조회 전용; Manager 생성 자원이라도 실제 OS·프로세스 시작시각·세션·Git canonical/common-dir·공유 여부를 확인한다. 다른 활성 작업, 보호/미병합/고유 자료는 정리 제외.
- 공유 설정은 원문 hash 및 변경 감지, diff/백업/복구 계약을 재사용한다. 다른 프로그램이 공통 lock을 사용한다고 가정하지 않는다. 저장 직전 변경을 재확인하고 충돌 시 사용자 재검토.
- 분석·설정 전용 모드는 backend에서 실행/정리 요청을 거부하고, Advisor는 기존 인증과 선택 자료 전송 범위를 지킨다. 공존 모드는 자체 소유 작업만 제어한다. 별도 상주 daemon/터미널/새 엔진/SSH는 추가하지 않는다.
- 실제 공존 테스트 및 클린 배포 검증은 별도 착수 승인 이후 실시한다. 현재 보유한 격리 검증이나 단일 환경 성공을 외부 도구 호환 완료로 해석하지 않는다.

> **2026-12-01 현재 아키텍처 정본:** Harness Manager는 현재 컴퓨터의 공식 공급자 설정을 먼저 로컬에서 정적으로 검사하고, 선택적 Advisor와 사용자 승인 기반 편집으로 연결한다. 제품 범위와 버전별 완료 조건은 [Harness Manager PRD](HARNESS_MANAGER_PRD.md)와 [Master WBS](HARNESS_MANAGER_WBS.md)를 따른다. 이 파일 아래의 기존 Passive/Active 아키텍처는 이전 Orchestration 구현의 기술 증거로 보존한다.


> **역사 기록.** 아래 Passive Harness / Active Orchestration 구조와 기술 계약은 기존 독립 협업 도구의 증거다. 현재 제품 방향과 신규 로드맵은 위 Harness Manager PRD/WBS를 따른다. 이 기록을 현재 Manager 구현 완료 상태로 해석하지 않는다.


## 현재 Harness Manager 흐름

핵심 제품은 Windows/macOS/Linux의 로컬 Electron 앱이다. 현재 OS의 HOME과 공급자별 공식 경로 override를 이용해 자산을 찾는다. V0.5 첫 Inspector slice는 Claude Markdown의 명시적 `@path` 참조, 정확히 같은 지침 문단, 오래된 파일 및 Hook/Plugin 관련성의 검토 후보를 정적으로 표시한다. 참조 대상이 탐색에 없더라도 현재는 탐색 범위 밖일 수 있어 후보로 남긴다. 공급자별 전체 참조 그래프, 모든 범위의 우선순위 진단, 명시적 충돌과 완전한 누락 판정은 아직 미완료다. 결과에는 근거와 확신 수준을 포함하고 발견 상태와 실제 AI 세션 적용 증거를 분리한다. Inspector는 Hook, MCP, Plugin 또는 AI CLI를 실행하지 않는다. 현재 구현 범위와 테스트는 [V0.5.0 기록](HARNESS_MANAGER_V0.5.0.md)에 적었다.

V0.6 Advisor는 사용자가 명시적으로 선택했을 때 기존 인증을 가진 공식 CLI에 제한된 자료를 전달한다. 전송 범위 미리보기, 비밀·무관 데이터 제외, 제한 시간·취소·오류 상태를 제공한다. 공급자별 공식 실행 방식에서 인증을 재사용하면서 부작용을 제한하는 근거가 확보되지 않으면 그 어댑터만 보류한다. 결과는 제안 데이터로만 들어오며 실행 권한을 갖지 않는다.

V0.7 Improvement는 제안을 기존의 guarded file manager로 넘긴다. Manager는 diff와 범위를 보여주고 명시적으로 승인된 변경만 검증·백업·저장한다. 동시 수정 감지와 복구 경로를 유지한다. V0.8은 사용자가 선택한 경험에서만 제안 후보를 생성하고 자동 승격하지 않는다.

```mermaid
flowchart LR
  S[로컬 공식 설정 탐색] --> I[정적 Inspector]
  I --> E[근거·범위·확신 표시]
  E --> U{사용자 점검 요청?}
  U -->|아니오| D[로컬에서 종료]
  U -->|예| P[자료 범위 확인]
  P --> A[기존 인증 공식 CLI Advisor]
  A --> R[구조화된 제안]
  R --> H{사용자 변경 승인?}
  H -->|보류/반려| D
  H -->|승인| F[검증·백업·diff 기반 파일 적용]
```

SSH V0.4, Shared Environment #32, Orchestration #33은 기존 코드와 증거를 보존하는 선택 확장이다. 기본 local scanner/Inspector/Advisor 흐름은 원격 연결이나 Worker, 데몬, relay에 의존하지 않는다.

## Workspace / Tasks 통합 아키텍처 (계획, #40–#44)

기존 Electron main/preload/React 경계를 유지한다. Registry/ws/Janitor의 실제 계약을 먼저 읽고 최소 adapter만 추가한다. 기존 제품과 CLI를 다시 구현하거나 전체 이전을 재실행하지 않는다.

```mermaid
flowchart TD
  UI[Harness Manager UI] --> H[기존 Harness 기능]
  UI --> W[Workspace]
  UI --> T[Tasks]
  UI --> M[Maintenance]
  D[Devices / 기존 SSH] --> W
  D --> T
  W --> A[Workspace adapter]
  T --> A
  M --> A
  A --> R[(기존 Registry 및 journal)]
  A --> G[대상 OS의 Git 및 ws CLI]
  A --> N[Native CLI / tmux]
  M --> J[기존 Janitor]
  O[선택 Orchestration] -. Task 연결 .-> T
```

- Registry가 프로젝트 등록·기준 경로·보호·Archive·이력의 공통 정본이다. GUI 전용 프로젝트 복제 DB를 만들지 않는다. 변경은 기존 ws 계약 또는 검증된 단일 writer를 재사용하며 동시 변경/백업을 검증한다.
- 실시간 검사 결과는 관측 시각/host/runtime/명령 성공 여부와 함께 별도로 취급한다. 빈 origin, dirty, unpushed, dangling, active session은 서로 독립 상태다. Git 오류는 clean이 아니다.
- ID/관계 모델은 실제 Registry 스키마 확인 후 확정한다: host → project → checkout/common-dir → worktree, Task → provider/account/session/workspace → 명시적 소유 자원. Windows Native/WSL Native/remote path 및 Git 실행 경계 분리.
- Task 수동 등록과 Orchestration 연동은 별도 진입점으로 동일 Task 계약을 사용한다. PID만으로 자원 소유를 확정하지 않는다. 프로세스 시작 시각과 세션/경로 등 근거를 검증한다. 앱 종료 시 외부 세션을 종료하지 않는다.
- Maintenance는 기존 Janitor 후보/실행 계약 및 journal을 재사용한다. 정리는 명시적 사용자 선택과 최신 검사 후 진행하고 보호/고유 자료/다른 작업/WSL 전체를 건드리지 않는다. 자동 Hook 설치나 상시 실행은 기본값이 아니다.
- W1 읽기 전용 실제 Registry 확인을 시작으로 W2 Git, W3 Task, W4 Maintenance를 구현한다. W5는 호스트별 기존 SSH 경로에서 독립 검증하며 원격 장애가 로컬 작업을 차단하지 않는다. 미설치 Registry/CLI는 안내하며 기본 Harness는 정상 동작한다.
- 개인 Registry·실제 경로·인증/세션 원문은 제품에 번들하거나 GitHub에 올리지 않는다. 익명화 fixture와 실제 로컬 검증 기록을 분리한다.

### V0.12 제품 경계와 Orchestration 재사용

메인 UI는 Harness·Workspace·Tasks·Maintenance 4개 섹션이다. SSH/원격 컴퓨터 관리는 제품 범위에서 제외하며(로컬 Windows/WSL/macOS/Linux만 유지), SSH 자산은 Git 이력에 보존하고 UI에서 노출하지 않는다. Tasks의 선택적 Orchestration 영역은 기존 `runtime/` 엔진(Controller·Worker·역할·Store·tmux)과 `workflows/standard.json`, `agents/roles.json`의 계약을 **재사용**하며 새 실행 엔진을 만들지 않는다. V0.12.1부터 GUI는 기존 `runtime/cli.js`를 CLI로 호출해 프로젝트 연결(`project-add`), 명시적 실행(`task`+`run`), `status`/`workers`/`tree`/`decisions`/`delivery` 조회, `decide`/`pause`/`resume`/`cancel`, 엔진 task↔Task 연결을 수행한다. mock 실행은 모델 호출 없이 완료되고 live provider는 엔진 human 게이트에서 멈춘다. 패키지는 `dist/rules/agents/skills/workflows`를 `resources/orchestration`으로 번들하고 시스템 node 또는 Electron-as-node로 실행한다. V0.12.2는 실행을 비동기 job으로 전환해 `orchestrationJob`으로 종료 코드·tail을 폴링하고, `stateRoot/projects/<project>`로 프로젝트별 큐를 분리한다. 기존 isolated live 계약(`start <config>`)은 `orchestrationLiveCheck`/`orchestrationStartLive`로 노출하되 Windows Manager는 `live-requires-posix-manager`로 거부한다. V0.12.3은 테스트 전용 `profile-executor`를 보존한 채 `runtime/native-executor.ts`의 `run-native`를 추가한다. 실제 Workspace 경로에서 synthetic marker 없이 실행하고, Task `plan`으로 역할별 Provider/Account/Model을 선택하며, 기존 `runManaged` 프로세스 격리와 Controller·Handoff·중지/재개/취소를 재사용한다. V0.13.0은 실제 Claude E2E와 독립 verifier로 Native 경로를 검증하고, Registry lock 소유권·WSL 경로·Task 소유권·Maintenance 안전·Local AI 수명주기를 보완한다. GUI가 실제로 지원하지 않는 제어(임의 그래프, 자동 verifier 생성, 로그 스트리밍)는 지원으로 표시하지 않는다.

## 이전 Orchestration 아키텍처 기록

다음 내용은 별도 협업 도구의 기존 구현/검증 근거로 남긴다. 현재 Harness Manager의 로컬 설정 관리 구조나 V1.0 완료 조건으로 해석하지 않는다.

Node.js 22.22+ / TypeScript / 내장 SQLite / Git / gh / 선택적 SSH를 사용한다. 런타임 npm 의존성은 없고 개발 의존성만 TypeScript와 Node 타입이다. Node 22의 SQLite experimental 경고는 알려진 제약이다.

```mermaid
flowchart LR
  CLI[경량 CLI] --> DB[(중앙 로컬 SQLite)]
  C[Controller] --> DB
  C --> Q[슬롯·의존성·리스 검사]
  Q --> W[mock / stdio Worker]
  W --> H[구조화된 Handoff]
  H --> R[결과와 ACK 저장]
  R --> X[소유 자원 정리 확인]
  X --> Q
  R --> D[Human Decision]
  DB --> O[GitHub Outbox 모듈]
  O --> G[gh REST / GraphQL]
  A[Provider Adapter 후보] -. 실개발 실행 차단 .-> W
```

`Store`의 BEGIN IMMEDIATE 트랜잭션은 프로젝트 슬롯과 전체 슬롯을 함께 검사한다. 중앙 Controller 리스는 다른 Controller의 배정을 막는다. 워커 리스는 매 배정마다 UUID를 발급한다. 재시작 Controller는 만료된 작업을 격리하며 숫자 PID만으로 종료하거나 재실행하지 않는다.

작업 전이: ready → running → cleanup → 다음 역할의 ready 또는 done. 실패는 원인별 builder/planner/pm으로 직접 돌아간다. human은 cleanup 후 waiting_human, 만료는 recovering이다. 결과는 lease별 유일하며 동일 재전송은 ACK, 내용이 다른 재전송은 오류다. 저장된 ACK와 검증 상태는 사용자 제어와 구분된다.

현재 고정 릴레이는 Planner → Builder → Evaluator → Finish다. 큰 작업은 의존성 DAG로 분리할 수 있지만 PM/Frontend/Backend/Reviewer/QA/E2E/Deploy 전체의 임의 그래프 로더는 아직 없다. `workflows/standard.json`은 현재 전이 설명이며 실행 설정으로 오인하지 않는다.

Context는 scope/project/task 선택과 실제 경로 검증, 바이트 상한, SHA256을 지원한다. Controller는 선택 문서와 같은 작업의 이전 handoff를 합성하고 사용한 파일·hash를 기록한다. CLI 기본 주입은 짧은 rules/common.md다. provider별 지속 세션 연결은 미완료다. 메모리는 검증 필드를 검사하는 모듈이며 자동 공통 규칙 변경은 없다.

GitHub는 typed operation과 allowlist를 쓰는 Outbox 모듈이다. Issue/PR은 숨겨진 idempotency marker로 조회 후 생성한다. 카드 변경은 Issue 저장소와 프로젝트 필드·선택값을 확인한다. 생성 응답이 유실되면 uncertain으로 두고 조회만 한다. 발견되지 않는 uncertain 요청은 자동 재생성하지 않는다. 대형 보드(100개 초과)는 안전하게 중단한다. Controller는 명시적 binding이 있을 때 검증 상태를 Outbox로 보내고 최신 상태만 남긴다. 동기화 잠금으로 쓰기를 직렬화하며 이후 sync에서 카드 상태 불일치를 복구한다. GitHub에서 사용자 명령을 수신하는 기능은 후속이다.

SSH worker에는 DB를 복사하지 않는다. 중앙에서 lease를 포함한 JSON 한 건을 전송하고 결과 한 건을 받는다. SSH 키·known_hosts를 변경하지 않고 strict host key/BatchMode를 강제한다. 로컬 stdio 실제 실행은 검증, 실제 SSH/WSL/macOS/Ubuntu는 미검증이다. 원격 단절 시 외부 프로세스 종료 증명이 없는 재실행은 허용하지 않아야 한다.

ProcessRunner는 shell을 사용하지 않고 직접 자식 핸들을 종료한다. 자식이 종료해도 후손이 파이프를 들고 있으면 drain timeout 후 그 사실을 반환한다. 이것은 전체 트리 회수를 보장하지 않는다. Windows Job Object / POSIX process group과 원격 Supervisor가 검증되기 전 실제 개발 워커 실행은 차단한다.
