# 한 장 사용법 — 비공개 검토 후보

현재는 **PARTIAL_FOR_REVIEW**, 승인된 새 CLI 테스트 환경입니다. 운영 프로젝트 전환·Orca 제거·배포는 하지 않습니다. Windows PowerShell에서 `wsl`을 입력하면 전용 Ubuntu의 `uah` 사용자로 들어갑니다. 대화형 셸은 환경을 읽으며, SSH·스크립트에서는 먼저 `source ~/.local/share/uah/env.sh`를 실행합니다.

```bash
# 실제 Controller DB 경로를 사용하세요. 없는 DB는 먼저 시작하지 않습니다.
export UAH_STATE=/절대경로/기존/control
harness projects
harness agents
harness inbox
harness panel
```

`harness --db /절대경로/state.db panel`도 가능합니다. 패널 조회·프로젝트 전환·attach는 새 모델을 실행하지 않습니다. Controller를 시작하는 명령은 별도입니다.

| 하고 싶은 일 | 명령 / 키 |
|---|---|
| 환경·호스트·계정 확인 | `harness doctor`, `harness hosts`, `harness accounts` |
| 특정 프로젝트 찾기 | `harness projects`, `harness agents <project>`, `harness tree <project>` |
| 실행·세션·로그 찾기 | `harness session <검색어>`, `harness worker-logs <execution-id>`, `harness logs <task-id>` |
| 전체 상태 / 사용자 판단 대기 | `harness status`, `harness watch 30`, `harness inbox` |
| GitHub Projects 주소 | `harness open <project>` |
| 패널 열고 닫기 | `Ctrl+B` 다음 `Shift+H`; 패널에서 `q`는 패널만 닫음 |
| 프로젝트 선택 / 다음 프로젝트 | `P`, `j/k`, `Enter` / `Tab` |
| Task·실행 펼치기 | `j/k`, `Enter`; 다음/이전 페이지 `n/b` |
| 화면 전환 | `a` Agent, `g` Graph, `r` Relay, `c` Cleanup, `i` Inbox |
| 그래프 종류·시간축 | `1/2/3` Hierarchy/Dependency/Workflow; `p/v/h` 계획/현재/이력 |
| 로그·접근·호스트 | `l`, `o`, `H`; `f` 명시적 새로고침 |
| 터미널 분리 / 재접속 | `Ctrl+B`, `d` / `harness tmux`에서 ID 확인 후 `harness attach <ID>` |
| 프로젝트 중단·재개 | `harness project-pause <project>`, `harness project-resume <project>` |
| Task 중단·재개·안전 취소 | `harness pause <task>`, `harness resume <task>`, `harness stop <task>` |

비대화형 Agent는 `o`의 로그 접근 정보를 사용합니다. tmux attach, 모델 고유 세션 재개, Controller의 task resume는 서로 다릅니다. 모델 고유 세션은 원래 계정과 지원되는 `resumeSessions` 설정이 필요합니다. 계정 선택이 실행 중인 다른 작업의 인증 홈을 바꾸지는 않습니다.

개발 실행은 기존 소유 테스트 workspace·검증기·계정 설정을 담은 `harness start CONFIG.json`, 원격 실행은 `harness run-hosts CONFIG.json`입니다. `harness task <project> <provider> '<개발 목표>'`는 명시적으로 대기열에 등록하며 스스로 실행하지 않습니다. 일반 대화는 실행으로 취급하지 않습니다. `harness run`과 `harness demo`는 Mock입니다.

GitHub 답변은 한 Issue에 대기 요청이 하나일 때 요청 이후 본인 댓글에 선택지 한 단어를 쓰면 됩니다. 여러 요청이 있으면 모호한 한 단어를 배정하지 않습니다. 구현된 importer를 Controller에 연결해 실행해야 수신하며, 패널 자체가 GitHub를 폴링하지 않습니다. 실제 한 단어 댓글 수신 검증은 [보고서](REPORT.md)의 최신 상태를 확인하세요.

정리는 `harness cleanup-inspect`로 먼저 확인합니다. `harness cleanup-inspect auto [project]`는 소유권·종료가 입증된 자원만 처리합니다. Worktree는 `harness cleanup-inspect worktree <ID> <repo> --inspect --integrated-ref refs/remotes/origin/main`으로 먼저 확인하고, 검토 후 `--inspect`를 `--reviewed`로 바꿉니다. 현재는 확인 가능한 origin 기본 main/master만 허용하므로 검토 브랜치·dirty·미병합·불명 자원은 보존됩니다. 원격 추적 ref의 최신성과 진위도 검토자가 확인해야 합니다. PID만 보고 종료하지 않습니다.

패널은 완료된 조회 뒤 1초 간격으로 읽고, Host는 명시적 조회, Cleanup은 30초, tmux 접근 목록은 5초 캐시입니다. 불필요한 전용 UI 세션은 `harness tmux close <ID>`로 닫습니다. 다른 tmux 서버를 종료하지 않습니다. [설치·중단·제거·복구](../cli-environment/INSTALL-RECOVERY.md), [이번 기본 WSL 복구](astra/REPORT.md#기본-wsl과-복구), [성능·제한](terra/HANDOFF.md)을 참고하세요.
