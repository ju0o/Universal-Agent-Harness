# 후속 구조 및 실제 실행 계약

기준 [PRD](../PRD.md), [아키텍처](../ARCHITECTURE.md), [상태 DB](../schema.dbml)를 유지한다. 새 서비스나 운영 Controller를 설치하지 않았다.

```mermaid
flowchart LR
  S[SQLite 단일 Controller lease] --> C[프로젝트 우선순위·슬롯·작업 lease]
  C --> X[선택 컨텍스트 + 이전 Handoff]
  X --> A[명시적 격리 Agent Executor]
  A --> J[Windows native Job supervisor]
  J --> W[Provider CLI와 자식 프로세스]
  W --> R[JSONL 완료·실패·사용량 + 구조화 결과]
  R --> V[task / lease / role 검증]
  V --> D[결과 저장·ACK]
  J --> P[Job active=0 종료 증명]
  D --> K[소유 자원 반환 확인]
  P --> K
  K --> C
  C --> O[GitHub Outbox / 기본 쓰기 차단]
```

`agent-executor.ts`는 모델이 말한 비용 대신 Provider 이벤트의 사용량을 받는다. 끝났다는 이벤트만으로 성공하지 않고 역할·작업 ID·lease·결과 JSON을 검증한다. mock과 같은 Handoff 형식을 쓰지만 실제 Worker는 프로세스 exit, terminal event, 프로세스 트리 종료 증명이 모두 필요하다. 실제 이벤트를 흉내 낸 unit fixture는 실제 AI 검증이 아니다.

Codex agent_message/turn.completed, Claude result/structured_output, OpenCode text/step_finish를 각각 해석한다. OpenCode tool-calls만 받은 중간 단계는 완료가 아니다. 인증·timeout·취소·프로세스·protocol·cleanup 실패를 구분하고 해당 작업만 판단 대기로 보낸다. 이번 무료 한도 오류는 표준 출력에 전달되지 않아 런타임에서는 timeout으로 보였다. 원인은 격리 로그로 사후 확인했다. 이것은 남은 진단 기능이다.

일반 `run` 명령은 계속 mock만 허용한다. 실험용 Executor와 provider opt-in을 명시한 평가 코드에서만 실제 실행을 허용한다. opt-in 목록만 설정하고 기본 mock executor를 쓰면 실제 PASS가 되지 않는다. 공통 rules와 해당 role 파일을 선택하고 이전 결과를 전달한다.

Windows native host는 .NET 9로 로컬 빌드한다. 외부 NuGet 패키지는 없다. 컴파일 서버 재사용을 끄고 저장소 내부 .qa/dist 범위에 산출물을 만든다. Node가 종료되어도 보조 실행기는 owner의 retained handle을 관찰하여 Job을 회수하고 원자적 result.json을 쓴다. 재시작한 Controller는 marker+token+active=0 증거를 확인한 후 process resource를 반환한다. PID 재사용은 종료 근거로 사용하지 않는다. 증거가 없으면 recovering을 유지한다.

홈·로그는 검토 증거로 preserved 상태를 기록하고 재사용하지 않는다. 프로세스는 preserved로 풀 수 없다. 미커밋·미발행 worktree는 기존 cleanup 모듈이 보존한다. 이번 작업 자체에서는 새 worktree를 만들지 않았다.

Outbox는 호출 키뿐 아니라 Issue taskKey 또는 동일 내용, PR repo/head/base로 논리적 중복을 막는다. 동일 taskKey의 다른 payload는 조용히 새 Issue를 만들지 않고 명시적 조정을 요구한다. 원격 marker도 안정된 생성 identity를 기록한다. 응답이 불명확한 Issue/PR은 조회로만 해소하고 맹목적으로 재생성하지 않는다. 카드는 조회 후 원하는 상태로 다시 갱신할 수 있다. await 이후 sync lease를 확인하고 superseded 상태를 되살리지 않는다.

제한: 다중 독립 Controller의 별도 DB는 전역 중복을 막지 못한다. 반드시 하나의 논리적 Controller DB를 사용한다. 네트워크 SQLite 공유를 금지한다. 원격 SSH는 실기 미검증이다. Job/결과 파일은 동일 사용자 로컬 신뢰 경계에 있으며 악의적 워커가 파일을 조작하는 위협 모델까지 해결하지 않았다.
