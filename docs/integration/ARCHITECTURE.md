# 실제 연동 구조 변경

기본 SQLite 단일 Controller, lease, 구조화 Handoff, Outbox, Windows Job 소유권 구조는 [기존 설계](../followup/ARCHITECTURE.md)를 유지합니다. 별도 서버·GUI·Actions를 추가하지 않았습니다.

```mermaid
flowchart LR
  CLI[CLI 목록·로그·제어] --> DB[(로컬 SQLite)]
  DB --> Controller
  Controller --> Planner
  Planner --> Builder
  Builder --> Evaluator
  Evaluator -- 실패 --> Builder
  Evaluator -- 통과 --> Finish
  Finish --> Cleanup
  Cleanup --> Next[다음 Issue]
  Controller --> Human[해당 작업만 판단 대기]
  Controller --> Outbox
  Outbox --> GH[승인된 GitHub 테스트 보드]
```

| 파일 | 책임 |
|---|---|
| `runtime/claude-isolated.ts` | 호출자가 명시한 유효 구독 access token만 자식 환경에 전달. 새 home/config, hook/MCP 차단, restricted 도구, 세션 미저장 |
| `runtime/handoff-schema.ts` | Claude 출력 JSON Schema. task/lease/role 고정, checks/decision 타입 강제. 기존 결과 검증을 완화하지 않음 |
| `runtime/agent-executor.ts` | Provider 출력 해석→실제 종료 확인→계약 검증. 실패/정리 증거를 Controller에 반환 |
| `runtime/isolated-run.ts` | 명시적 Windows 테스트 실행. 프로젝트 경로 등록 대조, 겹친 workspace 차단, 모든 편집 경로 밖에 credential/control/verifier 배치. verifier 해시 및 실제 종료값과 에이전트 판정 대조 |
| `runtime/inspection.ts` | Controller→task→execution 조회, 이전 relay 실행 연결, 소유 마커 확인 후 세션/로그 검색. PID 단독 종료 금지 |
| `runtime/github.ts` | 비동기 gh 호출로 Controller heartbeat 유지. Status와 사용자 필드를 각 field ID별로 supersede/reconcile. Issue/PR logical identity 중복 방지 |

실제 개발 검증은 편집 작업공간 밖의 Node verifier가 수행합니다. Builder가 자신의 검사 기준을 수정해 통과시킬 수 없도록 경로 및 해시를 확인합니다. 다른 프로젝트 workspace 안에 verifier를 두는 경우와 `..control`처럼 상위 경로로 오인하기 쉬운 하위 디렉터리도 차단합니다. 이는 신뢰된 동일 사용자 테스트 프로필의 실수 방지 장치이며 OS 보안 sandbox가 아닙니다.

SQLite는 한 Controller 호스트의 로컬 디스크에서만 사용합니다. 여러 PC가 같은 DB 파일을 네트워크 공유하는 설계가 아닙니다. 원격 SSH 개발 Worker는 이번 검증 범위 밖입니다.

작업 제어(pause/resume/cancel), 실제 검증(pass/fail), 판단 대기(human), 원격 카드 상태를 별도로 유지합니다. 사용자가 카드 상태를 바꿔도 자동으로 검증 통과가 되지 않습니다. 마지막 Controller 상태를 Outbox가 다시 확인하고 복구합니다.
