---
name: orchestration
description: 필요할 때만 여러 CLI 에이전트를 소통·협업시키는 독립 스킬. 명시 요청·승인 없이 추가 작업자를 실행하지 않는다.
---

# Active Orchestration Skill

사용자가 "오케스트레이션으로 진행해"라고 말하거나, 복잡한 작업에서 제안을 승인했을 때만 동작한다.
Passive Harness가 설치되지 않은 환경에서도 실행된다.
본 세션 자체가 자연어 요청("오케스트레이션으로 진행" 취지)으로 이 스킬 절차에 따라 실행된 예다.

## 하지 않는 일

- 사용자 요청·승인 없이 작업자를 생성하지 않는다.
- 고정 Planner→Builder→Evaluator→Finish를 모든 작업에 강제하지 않는다.
- ACK를 단순 DB 기록이나 업무 완료와 혼동하지 않는다.
- 예산·권한·실제 제공자 한도를 자동으로 우회하지 않는다.

## 하는 일

1. 작업 분배: `outbox/<task>.json`에 수신자·의존성·마감(lease)·프롬프트를 기록한다.
2. 직접 메시지: 작업자는 `inbox/<task>.json`을 읽는다. 모든 중간 메시지를 supervisor에 강제 보고하지 않는다.
3. 실제 수신 확인: 수신자는 `ack/<task>.json`에 수신 시각·후속 실행 조건을 기록한다. ACK 없는 handoff는 완료로 주장하지 않는다.
4. 업무 인계: 선행 결과가 `inbox`에 있고 ACK가 확인된 뒤에만 후속 작업을 실행한다.
5. 병렬 실행: 승인 범위 안에서 독립 작업을 병렬로 실행하고, 같은 파일 writer 충돌을 방지한다.
6. 실패 복구: 실패·전달 재시도·중복 방지를 기록한다.
7. 정리: 소유 프로세스·임시 자원만 정리하고 미커밋·미병합·불명 자원을 보존한다.

## 실행 도구

`relay/run.mjs`가 최소 계약을 구현한다. 전체 SQLite Controller 모드가 필요하면
`runtime/store.ts`·`runtime/controller.ts`·`runtime/transport.ts` 재사용 후보를 별도 승인 후 연결한다.
