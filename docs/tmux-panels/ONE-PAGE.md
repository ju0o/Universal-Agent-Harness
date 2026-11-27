# 한 장 사용 설명서

대상은 새 `UAH-Ubuntu-24.04`와 승인된 테스트 환경입니다. 운영 프로젝트 전환은 아직 하지 않습니다.

```powershell
wsl -d UAH-Ubuntu-24.04 -u uah
```

```bash
source ~/.local/share/uah/env.sh
# 이번 두 프로젝트의 실제 완료 기록을 보는 예
export UAH_STATE="$HOME/.local/share/uah/tests/panels-BeYa4P/control"
harness panel
```

다른 Controller를 볼 때는 그 Controller의 DB 디렉터리를 `UAH_STATE`로 지정합니다. 없는 DB를 패널이 임의 생성하지 않습니다. `harness --db /절대경로/state.db panel`도 가능합니다.

| 키 | 사용법 |
|---|---|
| `Ctrl+B`, 이어서 `Shift+H` | 전용 tmux 세션의 사이드 패널 열기/닫기 |
| `P`, `j/k`, `Enter` | 프로젝트 목록에서 선택하고 Agent 보기 |
| `Tab` | 다음 프로젝트로 전환 |
| `j/k`, `Enter` | Task 선택, 실제 실행 목록 펼치기/접기 |
| `a / g / r / c / i` | Agent / Graph / Relay / Cleanup / Human Inbox |
| `1 / 2 / 3` | 부모 관계 / 선행 조건 / Workflow |
| `p / v / h` | 계획 / 현재 / 실제 이력 |
| `n / b` | 다음/이전 페이지 |
| `l / o` | 소유 실행 로그 / 세션 정보와 접근 방법 |
| `H`, 이어서 `f` | 호스트 목록, 명시적으로 한 번 실제 조회 |
| `x` | 기록된 실행 호스트 필터 |
| `q` | 패널만 닫기. Controller·Agent는 계속 실행 |
| `Ctrl+B`, 이어서 `d` | tmux 연결만 분리 |

`harness tmux`에서 세션 ID를 찾아 `harness attach <ID>`로 다시 연결합니다. 같은 `UAH_STATE` 또는 `UAH_PANEL_STATE`를 사용합니다. 비대화형 Agent에는 터미널 입력을 보낼 수 없습니다. `o`는 세션 ID/프로필 유지 조건을 안내하며, 실제 모델 재개는 기존 `start` 설정의 `resumeSessions`를 명시해야 합니다. 패널 조회·attach가 모델을 새로 실행하지 않습니다.

```bash
harness projects
harness agents
harness graph workflow history panel-alpha
harness relay alpha
harness cleanup-inspect
harness cleanup-inspect host <harness-host-id>
harness inbox
harness open <project-id>
harness pause <task-id>      # 현재 Agent 강제 종료가 아닌 배정 제어
harness resume <task-id>     # 모델 native session 재개와 다름
harness stop <task-id>       # 해당 Controller가 소유 Worker 취소
```

Cleanup은 먼저 `cleanup-inspect`로 대상을 확인합니다. `cleanup-inspect auto`는 검증된 종료 영수증과 정리 가능한 소유 임시 자료만 처리합니다. 선택 정리는 `cleanup-inspect apply <resource-id>`. Worktree는 `cleanup-inspect worktree <resource-id> <repository> --reviewed`로 명시하며, 미커밋·미발행 변경은 디렉터리에 그대로 보존합니다. PID·이름·유휴 시간만 보고 프로세스를 죽이지 않습니다. 보존된 변경의 복구는 해당 Worktree에서 `git status`, `git diff`로 확인하면 됩니다.

GitHub에서 선택 요청을 받으면 같은 Issue에 `파랑`처럼 선택지만 댓글로 남길 수 있습니다. 지정된 사용자, 요청 이후 댓글, 대기 요청 하나, 정확한 선택지인 경우만 반영합니다. 여러 대기 요청이나 서로 다른 답이 있으면 자동 추정하지 않습니다. 긴 UUID 입력은 일반 사용의 필수 조건이 아닙니다. 이 기능은 승인된 테스트 Issue에만 연결합니다.

패널 종료 뒤 세션 자체도 필요 없으면 `harness tmux close <ID>`. 기존 tmux 기본 서버 전체를 종료하지 마세요. 설치·제거·복구는 [INSTALL-RECOVERY.md](INSTALL-RECOVERY.md)를 참고합니다.
