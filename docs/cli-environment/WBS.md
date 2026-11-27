# 승인된 신규 CLI 환경 WBS

기준 커밋 `093edc8875017ca1a8bba299b9dea9600a7d78a4`의 PRD와 Runtime을 재사용합니다. 이번 범위는 새 WSL와 두 원격 테스트 Worker까지입니다. 운영 전환은 후속 승인 대상입니다.

| ID | 실제 작업 | 의존성 | 상태·검증 기준 |
|---|---|---|---|
| A | WSL/CPU/RAM/Docker/기존 설정 조사, 새 Ubuntu 24.04 LTS 설치 | 없음 | 설치·실제 시작 확인. 기존 Docker 배포판/WSL 글로벌 설정 보존 |
| B | private toolchain, Linux filesystem release와 상태 경로 | A | 설치됨. 공식 archive 검증/소유권 거부 검사 |
| C | 전용 tmux socket, shell/log monitor/attach | B | 실제 Linux create/attach/detach/reattach/개별 close 성공 |
| D | Linux Codex·Claude·OpenCode, 사용자 로그인 | B | Codex/Claude 실제 실행 성공. OpenCode/GitHub의 현재 상태는 REPORT 참조 |
| E | 호스트별 account registry, 실행·모델·session binding | B | 구현 및 계약 검사. 두 실제 계정 전환은 추가 프로필 미제공 |
| F1 | WSL 전용 SSH key/config, ASUS·Mac 연결·release 동기화 | B | 실제 SSH와 동일 SHA 확인 |
| F2 | 중앙 lease·host slot, receipt/replay/reconciliation | F1 | 실제 세 호스트 Node 병렬·단절/재접속 성공. 자동 검사에서 발견한 Linux 타이밍 문제 수정/재검증 진행 |
| F3 | 원격 실제 Codex 개발 | D,F2 | 별도 native fixture/evidence로 판정. SSH 성공을 대신 쓰지 않음 |
| G | 기존 Planner→Builder→Evaluator→Finish, QA 수정 릴레이 | D,E | MainPC Codex·Claude 실제 10회 역할 실행씩 성공, 다음 작업 자동 실행 |
| H | 테스트 GitHub profile/outbox/카드 상태 | E | 코드 연결. 이전 승인 API 증거와 새 WSL 인증/API 증거를 구분 |
| I1 | 네이티브 session resume | G | Codex·Claude 동일 session + 이전 lease 회상 성공. OpenCode 별도 |
| I2 | 실제 사용자 선택·자동 재개·다른 작업 계속 | G | 실제 Claude 요청 생성. 사용자 응답/종료 결과는 별도 증거 |
| I3 | 전체 회귀·소유 자원·환경 차이·성능 | C,F,G | 원본 TAP/측정/cleanup 증거로 판정, 실패 보존 |
| J | 한 장 안내·설치/복구·전체 소스 ZIP | I | 로컬 검토 패키지. 원격 push·운영 적용 없음 |

독립 검토는 초기 R1–R7, 후속 R4-A/B와 R5-A를 기록하고 수정 범위를 따로 재검토합니다. 부분 검토의 통과를 전체 소스 승인으로 확대하지 않습니다. Quick/Deep/Hotfix 실행 정책은 기준 구현에 없으며 새로 구현했다고 보고하지 않습니다.
