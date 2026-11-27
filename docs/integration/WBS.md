# 실제 수행 WBS

| 작업 | 구현/증거 | 판정 |
|---|---|---|
| I-01 ebfaee70 ZIP과 기존 ZIP 보존 | git archive, 47개 source hash, 원본 57 TAP, 변경 diff, 영수증 | 완료 |
| I-02 후속 브랜치·소유권 기록 | followup/live-integration-20261127, common Git sidecar | 완료 |
| I-03 테스트 대상 일괄 승인·비공개 생성 | 사용자 명시 승인, repo/Project 6, Actions disabled | 실제 완료 |
| I-04 Issue·카드·사용자 필드·PR 연결 | Issue 1/2/3, Draft PR 4, custom field transport | 실제 완료 |
| I-05 중복·API 오류·상태 복구 | logical dedupe, visibility reconciliation, drift repair | 실제 완료; 물리적 네트워크 장애는 mock |
| I-06 실제 이미지 생성·등록 | 동일 headless 브라우저 Before/After와 API 바이트 확인 | 등록 완료; GitHub 웹 렌더 미검증 |
| I-07 Codex/Claude 인증 원인 해결 | 새 설정 홈 + 기존 유효 구독, 전역 credential 해시 확인 | 실제 인증 완료 |
| I-08 실제 역할·QA 실패 릴레이 | Claude strict handoff, 실제 Node verifier, 수정→재검증 | 실제 완료 |
| I-09 두 프로젝트 병렬·격리 | peak 2, beta 판단 대기, alpha 다음 Issue | 실제 완료 |
| I-10 CLI 탐색·로그·제어 | projects/workers/tree/session/worker-logs/run-isolated | 실제 완료; Provider resume 제외 |
| I-11 기존 57 회귀 + 신규 7 | 64/64, Windows 실제 Job 종료/장애 포함 | 완료 |
| I-12 환경 및 보존 확인 | 10/12 설정 동일, Codex 설정 2개 불일치, 기존 3파일 보존 | 부분 확인 |
| I-13 독립 검토 제출 | 최신 보고서·요청·커밋·증거·ZIP | 제출 대상 |
| I-14 사용자 승인 후 적용 | 기존 Orca/운영 환경 변경 없음 | 범위 밖 |

실패를 다른 독립 작업의 중단 사유로 사용하지 않았습니다. 실제 작업의 역할 병렬 실행은 Controller가 수행했습니다. 기존 38/57 결과와 실패 기록은 수정하지 않았습니다.
