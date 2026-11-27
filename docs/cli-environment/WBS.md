# 승인된 신규 CLI 환경 WBS

기준 커밋 `093edc8875017ca1a8bba299b9dea9600a7d78a4`의 PRD와 Runtime을 재사용합니다. 이번 범위는 새 WSL와 두 원격 테스트 Worker까지입니다. 운영 전환은 후속 승인 대상입니다.

| ID | 실제 작업 | 의존성 | 상태·검증 기준 |
|---|---|---|---|
| A | WSL/CPU/RAM/Docker/기존 설정 조사, 새 Ubuntu 24.04 LTS 설치 | 없음 | 설치·실제 시작 확인. 기존 Docker 배포판/WSL 글로벌 설정 보존 |
| B | private toolchain, Linux filesystem release와 상태 경로 | A | 설치됨. 공식 archive 검증/소유권 거부 검사 |
| C | 전용 tmux socket, shell/log monitor/attach | B | 실제 Linux create/attach/detach/reattach/개별 close 성공 |
| D | Linux Codex·Claude·OpenCode, 사용자 로그인 | B | MainPC 세 Agent 실제 개발 PASS. GitHub 새 WSL 로그인/API PASS. 원격 Claude는 private 프로필 로그인 미완료 |
| E | 호스트별 account registry, 실행·모델·session binding | B | 구현 및 계약 검사. 두 실제 계정 전환은 추가 프로필 미제공 |
| F1 | WSL 전용 SSH key/config, ASUS·Mac 연결·release 동기화 | B | 실제 SSH와 동일 SHA 확인 |
| F2 | 중앙 lease·host slot, receipt/replay/reconciliation | F1 | 실제 세 호스트 Node 병렬·단절/재접속 성공. durable prepare 완료 후 heartbeat 측정하도록 수정. 취소 시험은 실제 기본 10초 유예 사용 |
| F3 | 원격 실제 Codex 개발 | D,F2 | Main/ASUS/Mac 실제 12역할·코드 수정·외부 검사·cleanup PASS. 변경 커밋 반환은 미검증 |
| G | 기존 Planner→Builder→Evaluator→Finish, QA 수정 릴레이 | D,E | MainPC Codex·Claude 실제 10회 역할 실행씩 성공, 다음 작업 자동 실행 |
| H | 테스트 GitHub profile/outbox/카드 상태 | E | 새 WSL 실제 API 카드 이동·복구·필드 변경/원상 복원 PASS, 로그인 Chrome PR 좌우 이미지 확인 PASS |
| I1 | 네이티브 session resume | G | Codex·Claude PASS. OpenCode 동일 세션/이전 lease 확인, 정확 문자열 시험은 구분자 공백 때문에 FAIL 보존 |
| I2 | 실제 사용자 선택·자동 재개·다른 작업 계속 | G | 사용자의 파랑 답 → 실제 Claude 4역할 자동 재개·코드 반영 PASS. 대기 중 독립 Mock 2개 완료 |
| I3 | 전체 회귀·소유 자원·환경 차이·성능 | C,F,G | 원본 TAP/측정/cleanup 증거로 판정, 실패 보존 |
| J | 한 장 안내·설치/복구·전체 소스 ZIP | I | 로컬 검토 패키지. 원격 push·운영 적용 없음 |

독립 검토는 초기 R1–R7, 후속 R4-A/B와 R5-A를 기록하고 수정 범위를 따로 재검토합니다. 부분 검토의 통과를 전체 소스 승인으로 확대하지 않습니다. Quick/Deep/Hotfix 실행 정책은 기준 구현에 없으며 새로 구현했다고 보고하지 않습니다.
