# 실제 후속 WBS

전체 상태: PARTIAL_FOR_REVIEW. PASS는 아래에 적힌 범위에만 해당한다.

| ID | 작업 | 구현·검증 결과 | 증거 |
|---|---|---|---|
| R0 | 기준 커밋 보존·검토 ZIP | 완료, git archive 원본 소스·38개 원본 결과·mock 3개 기록. 기존 manifest 전부 일치 | evidence/review-package.json |
| P0-A1 | Codex/Claude 인증 원인 | 완료: 격리 홈 인증 누락 / bare의 OAuth 미사용. 실제 인증 재실행 없음 | AUTH-AND-API.md |
| P0-A2 | OpenCode 실제 개발 | 실제 PASS: 덧셈 예제 실패→수정→테스트 통과 | evidence/opencode-task.json |
| P0-A3 | 실제 에이전트 릴레이 | 구현, 실제 시험 미완료: free quota→90초 timeout→자원 반환→판단 대기 | evidence/opencode-relay.json, opencode-relay-blocker.json |
| P0-A4 | 공통 Worker 결과 계약 | 3 CLI fixture 파싱, 종료·역할·lease·사용량 검증. 실제 모델 3종 공통 PASS 아님 | ../../evals/followup.test.ts |
| P0-G1 | GitHub 권한/API | 실제 read-only PASS, 쓰기 허가 대상 없음 | evidence/github-readonly.json |
| P0-G2 | 중복·outbox 복구 | mock PASS: 논리적 Issue/PR 중복, lost response, stale sync, 카드 drift/superseded | ../../evals/followup.test.ts |
| P0-G3 | 실제 이미지 첨부 | 미검증: 설치 gh에 --attach 없음, 승인된 대상 없음. 공식 지원 방법 조사 | AUTH-AND-API.md |
| P0-R1 | 정상·timeout·취소·고아 프로세스 | 실제 Windows Job PASS, owner crash 뒤 재시작 증명 확인 | ../../evals/managed.test.ts |
| P0-R2 | 미커밋 보존·worktree·슬롯 | 기존 dirty/unpublished 보존 검사 유지, 실제 로컬 Git clean fixture 제거·브랜치 보존 추가 | ../../evals/core.test.ts, ../../evals/followup.test.ts |
| P0-R3 | 오래된 결과/heartbeat 차단 | 기존 lease stale 결과 + 새 replacement heartbeat 검사 PASS | ../../evals/followup.test.ts |
| P1-M1 | 멀티 프로젝트·우선순위·슬롯 | mock Controller 및 실제 OS 프로세스+합성 provider stream 병렬 PASS | ../../evals/managed.test.ts |
| P1-M2 | 컨텍스트·판단 대기 격리 | 두 프로젝트 문서 분리, 한 작업 대기 중 다른 프로젝트·다음 작업 완료 PASS | ../../evals/followup.test.ts |
| P1-M3 | 원격 PC | 미검증. 기존 SSH 계약 유지, 원격 설정 변경 없음 | ../PHASE0.md |
| C0 | 기존 3개 잔여 파일 | 사용자 지시로 보존, 재삭제 없음. 개선 항목 CLEANUP-01 | CLEANUP.md |
| V0 | 회귀·최종 소스 매핑 | 38개 유지 + 신규 검사, 최종 원본 로그/소스 hash 제출 | evidence/tests-final.txt, source-manifest.json |

남은 P0는 실제 Codex/Claude 인증, 실제 AI 릴레이 재검증, 허가된 GitHub 테스트 대상의 쓰기·미디어, 보안 sandbox 및 플랫폼별 자원 회수다. 테스트 기준을 낮추거나 mock 결과를 실제 연동 성공으로 바꾸지 않는다.
