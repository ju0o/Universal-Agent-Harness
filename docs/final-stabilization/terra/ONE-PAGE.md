# 한 장 사용 설명서 — 검토용

승인된 UAH Ubuntu 테스트 환경에서 기존 Controller의 DB를 지정합니다. 아래 명령은 현재 설치된 release를 실행하므로 이 검토 브랜치의 페이지 수정은 통합·설치 전까지 포함되지 않습니다. 아직 운영 전환이나 통합 승인은 아닙니다.

```bash
source ~/.local/share/uah/env.sh
export UAH_STATE="$HOME/.local/share/uah/tests/panels-BeYa4P/control"
harness panel
```

`UAH_STATE`는 보고 싶은 Controller의 디렉터리입니다. 위 예는 이전에 완료된 두 계정 시험의 기록이며 실행 중 작업이 아닙니다. 실제 작업에는 그 작업의 기존 디렉터리를 지정합니다. `harness --db /절대경로/state.db panel`도 사용할 수 있습니다. 없는 DB를 임의 생성하지 않습니다.

| 조작 | 동작 |
|---|---|
| `Ctrl+B` 다음 `Shift+H` | 이 전용 tmux 세션의 사이드바 열기/닫기 |
| `P`, `j/k`, `Enter` 또는 `Tab` | 프로젝트 선택 또는 다음 프로젝트 |
| `j/k`, `Enter` | Task 선택 및 실제 실행 펼치기/접기 |
| `n/b` | 현재 화면 다음/이전 페이지. 선택 이동은 첫 페이지로 돌아감 |
| `a/g/r/c/i` | Agent / Graph / Relay / Cleanup / 결정 대기 |
| `1/2/3`, `p/v/h` | Graph 종류 및 계획/현재/이력 |
| `l/o` | 선택 실행의 로그 / 세션 접근 정보 |
| `H`, `f` | 호스트 목록 / 명시적 조회. 관측 실패는 종료 증거가 아님 |
| `q` | 패널만 닫기. Controller 취소 아님 |
| `Ctrl+B`, `d` | tmux 클라이언트 연결 분리 |

다시 연결할 때는 같은 `UAH_STATE` 또는 `UAH_PANEL_STATE`에서 `harness tmux`로 ID를 확인하고 `harness attach <ID>`를 사용합니다. 비대화형 실행의 로그 조회, 모델의 native session 재개, 대화형 tmux attach는 서로 다릅니다. `o`에 표시된 관측 정보와 기존 프로필을 확인하며, 패널 조회나 attach가 새 모델을 시작하지 않습니다. 작업 중단은 별도 `harness stop <task-id>`입니다.

Cleanup은 `harness cleanup-inspect`로 먼저 읽고, 대상과 소유권·종료 증거를 검토한 뒤 필요한 경우 `harness cleanup-inspect apply <resource-id>`를 사용합니다. Worktree는 다음과 같이 별도의 통합 기준으로 읽기 조회한 뒤 내용을 검토하고, 정리할 때만 두 번째 명령을 사용합니다. 기준 없이 `--reviewed`만 주면 보존합니다.

```bash
harness cleanup-inspect worktree <resource-id> <repository> --inspect --integrated-ref refs/remotes/origin/main
harness cleanup-inspect worktree <resource-id> <repository> --reviewed --integrated-ref refs/remotes/origin/main
```

여기서 예의 `origin/main`은 Git의 `refs/remotes/origin/HEAD`가 가리키는 기본 브랜치여야 합니다. 현재는 `origin/main` 또는 `origin/master`만 허용하고, 소유 커밋이 그 기준의 조상이어야 합니다. 기본 ref가 없거나 다른 이름이면 보존합니다. 로컬 원격 추적 ref가 최신이며 진짜 통합 기준인지는 검토자가 확인해야 합니다. dirty·미발행·미병합 또는 불명인 작업은 보존하고 PID만 보고 종료하지 않습니다. UI 세션이 더 이상 필요 없을 때만 `harness tmux close <ID>`를 실행합니다.

패널은 완료된 조회 뒤 1초 간격으로 DB를 다시 읽습니다. `f`는 즉시 조회 요청이며 처리 시간과 시스템 부하에 따라 표시가 늦을 수 있습니다. Host 진단은 직접 요청할 때만 실행하고 Cleanup 자원 진단은 30초 캐시를 유지합니다. 접근 화면의 tmux 목록은 5초 캐시 또는 `f`로 갱신합니다. 긴 로그와 접근 안내는 줄을 나누고 `n/b`로 볼 수 있으며 일부 터미널의 이모지·모호한 폭 문자는 다르게 표시될 수 있습니다. 측정 결과와 제한은 [인계](HANDOFF.md)를 확인하세요.
