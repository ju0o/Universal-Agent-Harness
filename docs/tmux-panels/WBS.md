# 실제 WBS

| ID | 결과 | 상태·근거 |
|---|---|---|
| P1 | 기존 SQLite 읽기 전용 snapshot, bounded 조회, 출처별 실행 metadata | 구현/검사 완료. DB 쓰기·새 Controller 없음 |
| P2 | 세 Graph, planned/live/history, 실제 ACK/다음 executor 분리 | 구현/실제 QA 루프 화면 완료. 미래 자식 명세·Provider 내부 자식은 추정하지 않음 |
| P3 | 전용 tmux Sidebar, 프로젝트 선택, 확장/축소, 로그·세션 안내 | 실제 두 프로젝트와 공개 panel/attach 확인. 공통 registry/닫힌 소켓 재시작 수정 |
| P4 | Cleanup 진단·선택·자동 정리, proof 재검사, dirty Worktree 보존 | Windows/Git 및 Linux 실제 검사 완료. 글로벌 PID 자동 종료 없음 |
| P5a | Codex 두 계정 격리·기본 선택 전환 | 실제 10회 PASS, 동시 실행·QA 수정 루프, 원래 default 복원 |
| P5b | OpenCode strict resume | 실제 1회 PASS. 이전 공백 FAIL·같은 엄격한 일치 조건 유지 |
| P5c | GitHub 답변 수신→Claude 재개 | 실제 PASS. 최초 유한 대기 종료 후 같은 DB Controller 재시작. 로컬 답 대입 없음 |
| P5d | 짧은 선택지 댓글 | 계약 검사 PASS. 실제 짧은 GitHub 답변은 미검증 |
| P5e | 원격 변경 커밋 반환·격리 통합 | ASUS/Mac PASS. 이전 실제 AI 변경을 별도 복제본에서 커밋·반환·검증 |
| P5f | 남은 원격 Claude/OpenCode | 인증/버전 제한으로 미완료. 사용자 로그인 요청 후 독립 작업 계속 |
| P6a | 실제 화면·성능·패널 종료 | TXT/CAST/PNG, CPU tick·RAM·조회 시간, 종료 PID 확인 |
| P6b | 전체 회귀·장애 | Windows 전체 PASS(플랫폼 제외 구분). WSL 시간/잠금 실패 4개 재현·미해결 |
| P6c | SSH 연결 불명·복구 | 관측 SSH 취소→unknown→재조회 observed. 물리 단절·모델 단절 재시험과 구분 |
| P7 | 전체 소스·증거 ZIP | 독립 검토 제출. PARTIAL_FOR_REVIEW, 운영 적용·push 없음 |

기존 [PRD](../PRD.md), [아키텍처](../ARCHITECTURE.md), [CLI 환경 구조](../cli-environment/ARCHITECTURE.md)를 유지합니다. 추가 구조는 기존 DB→Inspector→tmux Pane이며 실행 책임은 계속 Controller에 있습니다.
