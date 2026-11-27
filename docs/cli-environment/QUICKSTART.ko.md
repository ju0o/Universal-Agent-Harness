# 새 CLI 환경 한 장 안내

현재 **PARTIAL_FOR_REVIEW**입니다. 새 테스트 환경을 준비한 상태이며 운영 프로젝트 전환 승인은 아닙니다.

## 시작과 로그인

Windows PowerShell에서 `wsl -d UAH-Ubuntu-24.04 -u uah`를 실행합니다. Ubuntu에서 아래 한 줄을 실행합니다. 기존 Windows/Orca 터미널은 그대로 사용할 수 있습니다.

```bash
source ~/.local/share/uah/env.sh
harness doctor
harness accounts list
```

첫 로그인은 같은 Ubuntu 터미널에서 `harness accounts login codex-personal`, `harness accounts login claude-personal`, `harness accounts login opencode-personal`, `harness accounts login github-personal` 순서로 진행합니다. 브라우저/Device Login 안내는 본인 화면에서 처리합니다. 토큰·인증코드를 채팅이나 GitHub에 붙이지 않습니다. 기존 구독과 사용 가능한 계정만 사용하며 결제하지 않습니다. OpenCode 목록 확인은 실제 모델 인증 성공을 뜻하지 않습니다.

현재 MainPC의 네 프로필은 로그인됐으므로 매번 다시 로그인할 필요가 없습니다. OpenCode Zen / Go는 승인 계정의 `opencode-go/glm-5.3-flash`를 선택했습니다. `harness accounts check opencode-personal`로 남은 사용량을 확인하며, 한도나 모델 권한 오류가 나면 자동 결제·무한 재시도를 하지 않습니다.

| 하려는 일 | 명령 |
|---|---|
| 전체 상황 / 프로젝트 | `harness status`, `harness projects` |
| 호스트 / 연결 확인 | `harness hosts`, `harness hosts check` |
| 계정 등록 / 선택 | `harness accounts add team codex`, `harness accounts select team` |
| 계정 모델 / 프로젝트·역할 기본값 | `harness accounts model team MODEL`, `harness accounts default team PROJECT builder` |
| 인증 상태 확인 | `harness accounts check codex-personal` |
| 프로젝트 실행·역할·계정·호스트 | `harness agents PROJECT`, `harness tree PROJECT` |
| 특정 실행 / 로그 | `harness session QUERY`, `harness worker-logs EXECUTION` |
| 원격 로그 | `harness remote-logs REMOTE_CONFIG.json EXECUTION` |
| 잠시 상태 보기 | `harness watch 30` — Ctrl+C는 화면 조회만 종료 |
| 사용자 판단 요청 | `harness inbox`, `harness decide ID CHOICE 사용자` |
| 작업 일시 중단 / 재개 / 취소 | `harness pause TASK`, `harness resume TASK`, `harness stop TASK` |
| 프로젝트 중단 / 재개 | `harness project-pause PROJECT`, `harness project-resume PROJECT` |
| GitHub 보드 주소 | `harness open PROJECT` |
| 완료 단계 | `harness delivery TASK` — 구현·검증·정리와 병합·배포를 별도로 표시 |

`harness task PROJECT codex "app.cjs의 sum을 덧셈으로 고치고 검증해줘"`는 명시적인 작업 등록입니다. 일반 채팅을 실행으로 간주하지 않습니다. 이어 `harness start APPROVED_TEST_CONFIG.json`이 새 테스트 환경의 실제 Agent를 실행합니다. `harness run`과 `harness demo`는 **Mock**입니다. 등록한 로컬 작업이 GitHub Issue로 자동 게시되지는 않습니다.

격리 검증 실행은 서로 다른 DB를 사용합니다. 검증 기록에 나온 경로를 `harness --db /절대경로/controller.db projects`처럼 지정하면 해당 실행의 프로젝트를 볼 수 있습니다. 같은 앞부분에 `agents`, `status`, `inbox`, `logs`를 붙여 이동합니다. 존재하지 않는 DB 경로는 새 빈 작업 목록으로 바꾸지 않고 오류로 알립니다.

계정 변경은 다음 실행부터 적용합니다. 기존 세션을 다른 계정에 옮기지 않습니다. 같은 계정의 로그인과 실행이 겹치면 차단합니다. 프로필 잠금이 남았다면 나이/PID만 보고 지우지 말고 소유 프로세스의 종료 증거부터 확인합니다.

## 터미널과 원격 컴퓨터

`harness shell PROJECT`가 전용 tmux 세션을 만들고 다음 attach 명령을 출력합니다. `harness attach uah-ID`로 들어갑니다. **Ctrl+B를 누른 뒤 D**를 누르면 작업 화면만 분리합니다. `harness tmux`로 다시 찾고 `harness tmux close uah-ID`로 본인 세션 하나를 닫습니다. 기본 tmux 서버나 다른 프로그램의 세션은 종료하지 않습니다. 로그 모니터 attach는 읽기 전용이며 비대화형 Agent에 키 입력을 전달하지 않습니다.

ASUS는 `ssh -t -F ~/.local/share/uah/ssh/config asus`, Mac은 마지막 단어를 `mac`으로 바꿉니다. 접속 후 `source ~/.local/share/uah/env.sh`를 실행합니다. 원격 작업 배정은 MainPC의 `harness run-hosts REMOTE_CONFIG.json`으로만 시작합니다. 원격에는 Controller DB를 복제하지 않습니다.

## 정리와 복구

Controller 실행 중 Ctrl+C는 해당 실행의 소유 워커를 중단하고 정리 확인을 기다립니다. `harness recover`는 만료 작업을 격리합니다. 로컬은 `harness recover-jobs JOB_ROOT`, 원격은 `harness remote-reconcile REMOTE_CONFIG.json`으로 **이미 저장된 정리 증거**를 확인합니다. `harness cleanup TASK`는 자원이 남으면 완료를 거절합니다. 연결 성공과 실제 AI 개발 성공은 별개입니다.

운영 전환, 자동 시작, Orca 제거, GitHub Actions는 사용하지 않습니다. 문제가 생기면 새 Harness 실행만 멈추고 기존 Orca/Windows 작업으로 돌아가면 됩니다. 설치·제거의 상세 범위는 [설치와 복구](INSTALL-RECOVERY.md), 현재 미검증은 [보고서](REPORT.md)에 있습니다.
