# 최종 후보 검증표 — 실제 결과

실행 소스는 `8e913a63b60428e425d9fe5784dc7c5b8100817c`로 고정했습니다. 후속 문서·증거 커밋은 실행 소스와 구분합니다. [최종 보고](REPORT.md), [원본 TAP 집계](final-evidence/test-summary.json), [설치 SHA](final-evidence/installation.json), [정리 재조회](final-evidence/cleanup-postcheck.json)를 연결합니다. 아래 성공은 각 검증 범위에만 적용하며 전체 소스 독립 승인은 아닙니다.

| 검증 | 새 후보에서 확인할 내용 | 현재 근거/상태 |
|---|---|---|
| Windows 전체 | npm test 원본, 전체 pass/fail/skip 및 플랫폼 이유 | 221개: 186 PASS, 35 플랫폼 SKIP, 0 FAIL |
| WSL 전체 | 원래 제한 유지, 전체 회귀와 실제 tmux | 221개: 213 PASS, 8 Windows 전용 SKIP, 0 FAIL. 역사적 I/O 지연은 [Astra 분석](astra/REPORT.md)과 구분 |
| 기본 접속 | 새 PowerShell에서 plain wsl, 실제 배포판/사용자/Linux 경로 | 실제 PTY PASS, 비대화형은 env.sh 명시 필요 |
| 실제 두 프로젝트 | 실제 Provider 실행 중첩, 계정/Context 격리, QA 실패→수정→재검증 | 새 후보 실제 Codex 14회 PASS. 두 계정·두 프로젝트와 후속 Task 포함 |
| 다음 작업 | 완료→소유 자원 반환→의존 작업 자동 배정, 수동 추가 지시 여부 | 두 선행 Task cleanup 완료 뒤 next 시작 PASS. 로그인 후 E2E 추가 사용자 지시 0 |
| 실제 CLI | 프로젝트/에이전트/기존 세션 접근, 좁은 폭, Graph/Relay 사건 순서, 패널 닫기 | 실제 Codex DB 캡처 + 공개 CLI attach PASS. 좁은 Graph 긴 행 잘림은 제한으로 남김 |
| Cleanup | dirty/unmerged 보존, 외부 자원 무변경, 정상·실패 후 프로세스/잠금 반환 | 독립 리뷰 후 13개 표적 검사·14개 보존 재현, 전체 회귀, 최종 세 호스트 재조회 PASS |
| 원격 | ASUS/Mac 코드/커밋/ref push, 중앙 fetch와 격리 통합, stale 결과 차단 | 새 후보 실제 Codex 12회 PASS. ASUS push/fetch PASS; Mac bundle만 PASS. stale 결과는 기존 실제 SSH 증거+회귀 재사용 |
| GitHub 답변 | 실제 짧은 댓글 수신, 유일한 대기 요청만 반영, 다중 요청 거절·중복/재시작 안전성 | 실제 한 단어 답변 대기. 8개 단위 회귀 PASS. 실제 API+Mock 재개 대기와 기존 실제 Claude 재개를 구분 |
| Projects | 승인 Project 6의 기존 Issue 카드/필드 재조회, 중복·상태 복구 | 총 12개/UAH WBS 9개 재조회 PASS. 운영 Project 1 무변경 |
| 호스트 버전 | 최종 후보로 세 테스트 release 동기화, SHA/빌드 존재 | Main WSL·ASUS·Mac wrapper/build/SHA 일치 PASS |
| 최종 제출 | private review ref/개별 PR/통합 PR SHA, 실제 결과와 제한, 한 장 안내 | Draft PR #10/#14/#15/#16, PARTIAL_FOR_REVIEW. main 병합/배포 금지 |

## 실행 제약

- 과거 긴 ID GitHub→Claude 재개, 두 계정 로그인, OpenCode 엄격 재개는 소스 변경 영향이 없으면 불필요하게 반복하지 않는다.
- 실제 모델 검사는 기존 인증과 정상 사용 범위에서만 실행한다. 사용 한도·인증 실패는 기록하고 동일 실패를 반복 호출하지 않는다. 비용/횟수/추가 사용자 지시는 실제로 기록한다.
- SQLite 잠금/상태 전이 검증 중 동시 무거운 검사를 피하도록 작업자끼리 직접 조율한다. 느린 환경을 이유로 테스트를 SKIP하거나 시간 기준·내구성을 낮추지 않는다.
- GitHub에서 댓글을 읽었다는 사실, Controller가 답변을 확정했다는 사실, 다음 작업이 실제로 시작/완료됐다는 사실을 각각 확인한다.
- 외부 인증이 없는 원격 Provider는 미검증으로 남기며, SSH 연결이나 다른 Provider 성공으로 대체하여 통과 표시하지 않는다.
- 합성 테스트 Workspace/DB/프로세스만 사용한다. 기존 dirty 작업, 보존 파일 3개, Python 캐시, Orca와 운영 프로젝트는 유지한다.
- 모든 작업자 결과를 받은 뒤 자신의 Worker를 release하고 실제 종료를 확인한다. 검토가 진행 중인 Worktree/미병합 커밋은 보존한다.
