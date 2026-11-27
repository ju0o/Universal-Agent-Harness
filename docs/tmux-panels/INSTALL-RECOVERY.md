# 설치·중단·복구

이미 구축된 신규 CLI 환경을 재사용합니다. 기존 Windows/Orca 설정과 프로젝트는 전환하지 않습니다. 초기 설치 절차는 [이전 한 장 안내](../cli-environment/QUICKSTART.ko.md)와 [이전 보고서](../cli-environment/REPORT.md)에 있습니다.

1. 검토할 로컬 브랜치를 커밋하고 `git bundle create .qa/cli-environment/cli-release.bundle feature/tmux-inspectors-20261127`로 전달 파일을 만듭니다.
2. Windows 저장소에서 `python scripts/sync-main-release.py <전체-SHA>`를 실행합니다. 승인된 신규 WSL의 `releases/<SHA>`에 설치하고 빌드합니다.
3. 원격 테스트 동기화는 `python scripts/sync-test-hosts.py <전체-SHA>`입니다. 기존 전용 SSH 설정과 호스트 키 검증을 사용합니다. Git remote push가 아닙니다.
4. `source ~/.local/share/uah/env.sh` 후 [한 장 안내](ONE-PAGE.md)를 따릅니다. 로그인 프로필·상태 DB·로그는 호스트의 신규 환경에 남고 소스/ZIP에 복사하지 않습니다.

설치는 동일 SHA 재실행 시 기존 깨끗한 release를 확인합니다. 다른 작업이 수정한 release는 덮어쓰지 않습니다. 자동 시작, 스케줄러, 전역 지침 설치는 없습니다. 에이전트 CLI나 계정의 버전을 무조건 올리지 않습니다.

패널만 멈추려면 `q`, 해당 UI 세션을 끝내려면 `harness tmux close <ID>`를 사용합니다. 실제 작업 취소는 해당 DB의 `harness stop <task>`로 Controller에 전달합니다. Controller가 떠 있지 않으면 먼저 상태와 소유 종료 영수증을 확인하고 기존 `recover`/`recover-jobs`/`remote-reconcile` 절차를 사용합니다. 오래된 결과를 새 실행의 결과로 적용하지 않습니다.

이전 테스트 release로 돌아갈 때는 작업 중인 Controller를 확인한 후, 새 터미널에서 이전 release의 `scripts/link-harness.sh <이전-release-절대경로>`를 실행합니다. 실행 중인 Node 프로세스는 원래 실행 파일을 사용하므로 작업을 무조건 종료하지 않습니다. 인증 파일과 DB를 지우거나 이전 DB로 덮어쓰지 않습니다.

제거는 운영 전환과 별개입니다. 우선 소유 UI와 작업을 종료·검증하고, 미커밋/미발행 Worktree와 DB·로그·bundle·검토 자료를 보존합니다. 이번 작업은 설치된 환경이나 배포판을 삭제하지 않았습니다. 기존 보존 파일 3개와 Python 캐시는 삭제 금지 기록을 유지합니다.

Orca는 이번에도 계속 보존돼 있습니다. Orca를 다시 설치할 필요 없이 기존 Windows 방식으로 작업할 수 있습니다. WSL 전체 종료, Docker 종료, 방화벽 변경, `.wslconfig` 덮어쓰기, 운영 배포는 수행하지 않았습니다.
