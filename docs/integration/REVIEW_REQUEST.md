# ChatGPT 독립 검토 요청 — PARTIAL_FOR_REVIEW

이 저장소의 검토는 구현자의 자체 검증과 별도입니다. PASS 증거만 보지 말고 [실패](FAILURES.md), [환경 차이](evidence/environment-comparison.json), [최초 실제 릴레이 실패](evidence/live-relay-initial-failure.json)를 함께 읽어 주십시오. 기존 ebfaee70 ZIP은 변경 전 자료이고 최신 후속 커밋을 검토하려면 이번 docs/integration과 코드가 포함된 자료가 필요합니다.

검토 우선순위:

1. `runtime/github.ts`: 승인 대상 제한, 논리 중복 방지, uncertain 생성 재시도, 개별 필드 supersede, 비동기 sync와 lease, 카드 drift 복구.
2. `runtime/claude-isolated.ts`, `isolated-run.ts`: 인증 노출·지속 저장·전역 설정 사용 가능성, 경로 격리, 실제 verifier 보호, 재시도/비용 상한.
3. `agent-executor.ts`, `handoff-schema.ts`, 기존 Controller/Store: schema가 실제 검증을 대체하지 않는지, 늦은 결과 차단, 사용자 판단 대기 중 다른 작업 진행, cleanup 후 다음 배정.
4. `inspection.ts`/CLI: 세션/로그 소유권, 실제 부모 관계 표현, task resume와 Provider resume 구분.
5. `evals/integration.test.ts` + 기존 57개 검사: 구현을 그대로 따라 쓰는 검사에 그치지 않는지, Windows 실제 장애 증거의 한계.
6. 증거 대응: 최종 manifest와 Git blob, 실제 실행 시 codeInputs, 원격 PR head와 하네스 commit 구분, 이미지 API 등록과 웹 렌더링 구분.

`npm test`는 로컬 격리 회귀이며 실제 API/모델 호출을 하지 않습니다. 실제 원격 시험의 재실행은 필요하지 않습니다. 실제 링크는 [보고서](REPORT.md)에 있으며 비공개 대상의 접근 권한이 없으면 ZIP 내 영수증을 검토하되 서버 상태를 직접 확인했다고 표시하지 마십시오.

환경 미변경 전체 PASS를 허용할 수 있는지 특히 검토해 주십시오. 현재는 2개 설정의 해시 차이 때문에 허용하지 않습니다. 독립 검토가 승인되어도 사용자 운영 적용 승인을 대신하지 않습니다.
