# 데모 릴레이 경험

- project: demo
- role: builder
- scope: 파일 기반 outbox/inbox 릴레이의 최소 동작 확인
- verified: true
- evidence: `orchestration/.orchestration/` 메시지·ACK 파일, `node orchestration/relay/run.mjs` 실행 출력
- claim: 두 작업자 디렉터리 사이에 JSON 메시지·ACK·handoff를 주고받아 후속 실행 조건을 증명했다.
- reuse: Active 최소 릴레이를 검증할 때 먼저 읽는다. 실제 모델 호출 검증에는 쓰지 않는다.
