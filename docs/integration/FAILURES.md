# 실패, 수정 및 미확정 항목

| 관찰 | 수정/처리 | 재검증 및 제한 |
|---|---|---|
| 이전 Codex 새 홈 401 | 새 홈에는 로그인 cache가 없었음. 이미 유효한 ChatGPT access/id cache를 임시 홈에 제한 사용, refresh token 제외 | 실제 sentinel 응답 성공. 임시 auth 제거, 원본 auth 해시 동일. 일반 개발/장시간 갱신은 미검증 |
| 이전 Claude bare 인증 실패 | bare의 OAuth 자동 읽기 제외와 명시 인증 부재. 비-bare safe/restricted + 명시 OAuth 자식 환경 사용 | 실제 sentinel 및 개발 릴레이 성공, 원본 credential 해시 동일 |
| Issue 3 생성 직후 재조회에 없음 | uncertain/sending을 유지하고 조회 지연을 허용, 재생성하지 않음 | 실제 Issue 3개만 존재. [원본 관찰](evidence/initial-consistency.json) |
| 실제 모델의 decision 누락/check 문자열 | 기존 검증기가 거부. CLI에 JSON Schema 추가 | 같은 검증 기준으로 structured 결과 통과. [최초 실패](evidence/live-relay-initial-failure.json) |
| 합성 app.js require 실패 | 상위 저장소의 type=module 영향. fixture에 type=commonjs 명시 | 실제 Node verifier 및 이미지 -1→5 확인 |
| 의도적 덧셈 오류 재주입 | 첫 Builder 뒤 테스트가 오류를 넣음 | 실제 Evaluator FAIL→Builder 수정→Evaluator PASS. 자연 발생 버그라고 주장하지 않음 |
| recovery 스크립트가 예상 오류에도 throw | 실제 invalid GraphQL 검사의 exit=1과 errors를 정상적인 음성 검사 결과로 수집하도록 테스트 helper 수정 | [실제 오류와 카드 복구](evidence/github-recovery.json) PASS |
| 새 경로 검사 테스트 준비 중 ID 중복 | fixture가 이미 등록한 p를 다시 등록함. 별도 r 프로젝트로 테스트 준비 수정 | [중간 TAP](evidence/tests-path-fixture-failure.txt) 63/64 → [최종](evidence/tests-final.txt) 64/64. 제품 성공 기준 완화 없음 |
| Codex config 2개 해시 불일치 | 원인 미확정. 파일 원문 반출·설정 복원·추측성 원인 확정 없음 | [메타데이터](evidence/config-drift-metadata.json): 04:25:42 UTC 수정, 작업 기록 04:12:15 UTC 이후. 환경 전체 미변경 PASS 불가 |
| 기존 Cleanup BLOCKED 파일 3개 | 사용자 보존 지시. 재삭제·정책 우회 없음 | 이전 [파일별 기록](../followup/evidence/legacy-cleanup.json), 이번 정리 영수증 |

원격 작업 #2의 실제 색상 판단은 미응답으로 유지합니다. 계약 오류를 수정하기 위한 기술 재시도에는 테스트 담당자임을 명시했고 사용자의 색상 결정을 대신 기록하지 않았습니다.

현재 제한: GitHub 로그인 웹 렌더링, Provider 세션 재개, Codex 개발 릴레이, 무료 한도 이후 OpenCode, 실제 네트워크 차단/재연결, WSL/macOS/Ubuntu/원격 PC, 기존 방식 대비 성능 및 실제 청구 비용은 미검증입니다. Projects 조회 100개를 넘는 범위는 거절하며 페이지 처리가 추가되기 전 대형 운영 보드에 적용할 수 없습니다.

공식 인증 참고: [Codex 인증](https://developers.openai.com/codex/auth), [Claude 인증](https://code.claude.com/docs/en/authentication), [Claude headless](https://code.claude.com/docs/en/headless). 설치 CLI 도움말과 실제 실행을 함께 확인했습니다. 이번 임시 Codex cache 준비 코드는 시험 방법이며 지속 운영용 인증 갱신 기능이 아닙니다.
