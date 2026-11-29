# 구조와 데이터 흐름

> **2026-11-29 제품 피벗 — Harness Manager (신규 정본).** 기존 공식 AI 업무 환경을 사람이 탐색·편집·관리하는 Native-first 로컬 도구로 전환한다. [신규 제품 정의](HARNESS_MANAGER_PRD.md) · [신규 WBS](HARNESS_MANAGER_WBS.md) · [Epic #27](https://github.com/ju0o/Universal-Agent-Harness/issues/27). 아래 내용은 이전 제품 방향 및 기존 구현 기록으로 보존한다. 이전 #18~#24의 자체 Passive 확장은 신규 기본 범위가 아니다. 기존 실행 자산은 독립 Orchestration에 보존한다. 첫 작업 #28. 이번 변경은 문서/계획 전환이며 코드 구현이나 병합·배포를 뜻하지 않는다.


> **기존 구현/검증 단계의 문서.** 2026-11-28 이후 신규 제품 방향은 [제품 정의](PRODUCT_DEFINITION.md)와 [Epic #18](https://github.com/ju0o/Universal-Agent-Harness/issues/18)이 기준이다. 아래 기존 범위·기술 계약·검증 부채를 보존하며 #19에서 재사용 여부를 분류한다. 신규 설계의 완료 상태로 해석하지 않는다.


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
