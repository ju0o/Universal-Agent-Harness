# 신규 CLI 테스트 환경 설치와 복구

이 절차는 승인된 새 WSL/원격 테스트 환경용입니다. 운영 프로젝트 전환·전역 지침 덮어쓰기·Orca 제거·자동 시작은 포함하지 않습니다. 이미 설치된 도구는 다시 설치하지 않습니다.

## 현재 설치 위치

MainPC의 배포판은 `UAH-Ubuntu-24.04`, 기본 사용자는 `uah`입니다. Windows의 배포판 저장 위치는 `F:\UAH-WSL\Ubuntu-24.04`이며 개발 상태는 Linux 홈의 `.local/share/uah`에 있습니다. ASUS와 Mac도 각 사용자 홈의 같은 상대 경로를 사용합니다.

`UAH_HOME/.uah-environment-owner`가 이 작업의 소유권 표식입니다. 설치 도구는 표식 없는 기존 디렉터리나 symlink 경로를 덮어쓰지 않습니다. 기존 Windows 저장소는 원본 개발/검토 checkout으로 남고, WSL은 Git bundle에서 만든 별도 checkout을 사용합니다.

## 재실행 가능한 설치·동기화

- [Ubuntu 기본 도구 설치](../../scripts/bootstrap-ubuntu.sh): **이 새 Ubuntu 내부에서만** root로 실행합니다. apt 패키지와 Python venv, Git, tmux, SSH client, SQLite, 브라우저 의존성을 준비합니다. Windows 재부팅이나 WSL 전체 종료를 수행하지 않습니다.
- [MainPC 사용자 도구](../../scripts/install-user-tools.sh), [원격 사용자 도구](../../scripts/install-remote-tools.sh): 소유권 검사 후 private prefix에 설치합니다. 기존 원격 Node/Agent가 호환되면 재사용합니다. `.bashrc`, 전역 Agent 지침과 기존 설정은 덮어쓰지 않습니다.
- [Linux GitHub CLI](../../scripts/install-github-cli.py): 공식 배포 archive의 SHA-256을 검증하고 새 UAH 경로에만 설치합니다. 구형 Ubuntu gh의 Device Login 오류 조사 후 2.103.3을 준비했습니다. `wslu`의 `wslview`는 새 Ubuntu의 브라우저 연결용입니다. 인증 성공 여부는 별도로 확인합니다.
- [SSH 준비](../../scripts/setup-wsl-ssh.py): 별도 Harness config/known_hosts/key를 사용합니다. 기존에 신뢰한 host key를 검증하며 호스트 키 검증을 끄지 않습니다. private key를 다른 호스트에 복제하지 않습니다. 원격 authorized_keys에는 새 공개키 한 줄을 추가했으며 기존 내용을 보존합니다.
- [커밋 동기화](../../scripts/sync-release.sh), [두 테스트 호스트 전달](../../scripts/sync-test-hosts.py): 로컬 bundle을 SSH로 전달하고 `releases/<전체 SHA>`에서 `npm ci`, build 후 private wrapper를 연결합니다. Git 원격 push가 아닙니다. 예전 dirty checkout에 overlay를 덮는 `stage-wsl-source.py`는 차단했습니다.

PowerShell에서 다음 명령으로 **검토한 로컬 커밋**을 새 환경에 전달합니다. 이는 모델 실행이나 운영 적용을 시작하지 않습니다.

```powershell
$uahCommit = git rev-parse HEAD
git bundle create .qa/cli-environment/cli-release.bundle build/cli-environment-20261127
python scripts/sync-main-release.py $uahCommit
python scripts/sync-test-hosts.py $uahCommit
```

Ubuntu에 들어와 `source ~/.local/share/uah/env.sh` 후 `harness doctor`, `harness accounts list`, `harness hosts check`로 확인합니다. Linux executable 경로와 실제 버전은 inventory 증거를 확인합니다. Windows PATH에서 우연히 찾은 CLI를 Linux 설치 성공으로 보지 않습니다.

## 로그인과 계정

`harness accounts login PROFILE`은 사용자 터미널의 공식 CLI 로그인입니다. 인증 출력은 보고서나 작업 로그로 저장하지 않습니다. Codex는 전용 CODEX_HOME/file credential store, Claude는 CLAUDE_CONFIG_DIR, OpenCode v1은 XDG 디렉터리, GitHub는 GH_CONFIG_DIR로 분리합니다. GitHub 파일 저장 방식은 개인 프로필의 접근 권한에 의존하며 암호화 보관을 주장하지 않습니다.

브라우저를 열지 못하면 CLI가 안내하는 공식 주소를 직접 엽니다. `slow_down`·사용량 한도는 자동 재시도하지 않습니다. OpenCode 인증 목록만으로 실제 사용 가능 상태를 인증하지 않습니다. 팀/개인 계정 두 개의 실제 전환 시험은 두 번째 승인된 로그인 프로필이 필요합니다. 다른 계정으로 기존 모델 세션을 이어 붙이지 않습니다.

현재 MainPC OpenCode 프로필은 `opencode-go/glm-5.3-flash`를 명시 선택했습니다. `harness accounts check opencode-personal`은 공식 Go 사용량 API에서 인증·잔여 한도를 확인합니다. 인증 키는 해당 호스트의 private 파일에서 해당 자식 프로세스로만 전달하며 공통 설정에 쓰지 않습니다. 남은 사용량과 모델 접근 권한은 별개입니다. 접근이 거절된 모델은 반복 호출하거나 접근·결제 설정을 바꾸지 않습니다.

## 중단·복구·제거

1. 실행 중인 새 Controller에서 Ctrl+C를 누르면 해당 실행의 소유 Worker에 취소를 전달합니다. 작업 하나만 중단하려면 `harness stop TASK`를 사용합니다. 로그 창을 닫는 것과 Agent 종료를 구별합니다.
2. `harness recover`는 만료 lease를 격리합니다. `harness recover-jobs JOB_ROOT`, `harness remote-reconcile CONFIG.json`은 소유권과 저장된 종료 증거를 확인합니다. 확인 불가능한 자원을 종료됐다고 처리하지 않습니다. 만료 실행자의 결과를 새 실행에 반영하지 않습니다.
3. `harness tmux close uah-ID`는 본인 세션 하나만 닫습니다. 전체 tmux 서버 종료, 전체 SSH 프로세스 종료, WSL shutdown을 정리 명령으로 쓰지 않습니다.
4. 이전 새 환경 버전으로 돌아가려면 보존한 해당 SHA의 release를 점검하고 `bash scripts/link-harness.sh /절대경로/releases/SHA`로 wrapper를 바꿉니다. 실행 중인 작업이 참조하는 release를 삭제하지 않습니다.
5. 기존 개발 방식으로 돌아갈 때는 새 Harness 작업만 중단하고 기존 Windows/Orca를 사용합니다. 기존 환경을 제거하거나 전환하지 않았으므로 복원용 전역 설정 덮어쓰기는 필요하지 않습니다.
6. 완전 제거는 별도 결정입니다. 먼저 private 인증 홈, 미커밋 테스트 코드, DB, 검증 증거의 보존 여부를 확인합니다. `wsl --unregister`는 배포판 데이터 전체를 삭제하므로 이번 작업에서는 실행하지 않습니다. 원격 공개키도 소유 표식이 일치하는 한 줄만 향후 제거 대상으로 삼고, 기존 SSH 설정/키/도구를 일괄 삭제하지 않습니다.

원인 미확정 Codex 전역 설정 차이와 기존 보존 파일 3개는 강제 복원·삭제하지 않습니다. 설치 경로를 통한 재현 가능성과 실제 실행 성공 범위는 [보고서](REPORT.md)를 확인합니다.
