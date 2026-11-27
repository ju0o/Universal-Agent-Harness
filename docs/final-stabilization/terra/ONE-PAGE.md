# 한 장 사용 설명서 — 검토용

승인된 UAH Ubuntu 테스트 환경에서 기존 Controller의 DB를 지정합니다. 아직 운영 전환이나 통합 승인은 아닙니다.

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

Cleanup은 `harness cleanup-inspect`로 먼저 읽고, 대상과 소유권·종료 증거를 검토한 뒤 필요한 경우 `harness cleanup-inspect apply <resource-id>`를 사용합니다. Worktree는 `harness cleanup-inspect worktree <resource-id> <repository> --reviewed`로 명시적 검토가 필요하며 미커밋·미발행 내용은 보존됩니다. PID만 보고 종료하지 않습니다. UI 세션이 더 이상 필요 없을 때만 `harness tmux close <ID>`를 실행합니다.

5초 자동 갱신으로 변경이 바로 나타나지 않을 수 있습니다. `f`는 즉시 조회 요청이며 이 설정은 p95 2초 목표 달성 증거가 아닙니다. 좁은 화면의 긴 줄은 잘리고, 한글과 복합 Unicode 전반의 표시 폭은 아직 충분히 검증하지 못했습니다. 관련 제한과 실행 증거는 [인계](HANDOFF.md)를 확인하세요.
