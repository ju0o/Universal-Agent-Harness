# CLI 환경 구축 인계

- 기준: 093edc8875017ca1a8bba299b9dea9600a7d78a4
- 작업: UAH-CLI-ENV-20261127 / build/cli-environment-20261127
- 신규 WSL 배포판 UAH-Ubuntu-24.04, 사용자 uah. Windows/Orca 전역 설정 보존.
- 계정과 SSH 비밀 자료는 호스트의 private UAH_HOME에만 저장. 소스/ZIP에 포함하지 않는다.
- MainPC 신규 도구와 직접 SSH 연결 설치 완료. 실제 로그인/AI 개발은 아직 미검증.
- 원격 Worker 프로토콜/CLI 연결 후속 구현 진행 중. PARTIAL_FOR_REVIEW.
- Windows 자동 검사: 114 PASS, Linux 전용 4 SKIP. 기존 70개 유지.
- Linux POSIX 프로세스 회수: 3/3 실제 PASS. 계정/tmux Linux 검증 진행 중.
- 기존 보호 파일 3개, 모든 검토 worktree 및 기존 작업 보존.
