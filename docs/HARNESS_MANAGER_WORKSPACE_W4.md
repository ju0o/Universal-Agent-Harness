# Harness Manager — W4 Maintenance & Janitor (V0.11.1, #43)

기준: W3 코드 `ce290ed`, provenance `6800428`. 이 문서는 V0.11.1에서 W4(#43) Maintenance와 W3 소유권 검증 보완을 구현한 기록이다. V0.11.0 이하 Portable은 보존한다.

## 1. W3 소유권 검증 보완

- **기록 대조**: PID만 보지 않고 기록된 시작 시각·명령·실행 파일을 현재 OS 증거(CIM/ps)와 비교한다. 시작 시각이 2분 이상 다르면 **PID 재사용**으로 보고 소유권을 부정한다(WMI `/Date(ms)/` 파싱 포함).
- **수동 vs 검증**: `registered`(수동 요청)와 소유권이 검증된 자원을 상태/`ownership.processes[].verified`로 구분한다.
- **tmux**: 세션 존재만으로 소유권을 확정하지 않는다. `tmux list-panes`로 Pane의 `pane_current_path`가 워크스페이스와 일치할 때만 검증한다.
- **완료 vs 생존 분리**: `liveState`(alive/not-found/unknown)를 별도 기록하고, `completed`/`failed` 상태는 소유권 검증으로 덮어쓰지 않는다.
- **쓰기 보호**: 소유권 검증 쓰기는 최초 읽기 해시를 기준으로 하며, 그 사이 tasks.json이 외부 변경되면 `tasks-changed-externally`로 거부한다.
- **공통 락**: GUI와 ws CLI가 같은 `Registry/.lock`(O_EXCL, 60초 stale 회수)을 사용한다. 기존 ws CLI는 백업 후 `save()`에 동일 락을 적용하고 임시 Registry 복사본에서 호환성(읽기/쓰기 0 exit)과 락 충돌 차단을 확인했다. 백업: `ws.py.bak-20261202-090911`.

## 2. Maintenance 구현

기존 workspace-janitor/ws/journal/PROJECT-DELIVERY 종료 규칙을 재사용한다. 후보는 **완료 Task가 소유한 자원만** 대상으로 한다.

- **Worktree**: 연결 worktree만 후보. clean + upstream + ahead0 + dirty0 + untracked0 이어야 안전. dirty/untracked/ahead/behind/no-upstream/not-linked/비저장소는 보존.
- **프로세스**: Task에 기록된 프로세스만 검증. 시작 시각·명령·실행 파일이 일치할 때만 종료 후보, PID 재사용/불일치는 보존.
- **임시 자료**: OS temp 또는 Task 워크스페이스 안에 있는 경로만 후보. 그 외는 보존.
- **tmux**: 세션/Pane는 후보에서 제외하고 보존(다른 Pane 공유 가능).
- **보호/Archive**: 프로젝트가 PROTECTED이거나 archived면 모두 보존.
- **예상 회수량**: 안전 후보의 디스크 크기와 프로세스 메모리(WorkingSet) 합계를 표시.
- **미리보기/선택 실행**: 안전 후보만 체크박스로 선택. 보존 목록은 사유와 함께 표시.

## 3. 정리 실행

- 선택한 후보만 실행한다. 실행 직전 **미리보기를 다시 계산**하고, 그 사이 안전하지 않게 바뀐 항목은 `preserved`(사유)로 기록한다.
- Worktree: `git worktree remove`(no `--force`). 실패 시 `failed`.
- 프로세스: 재검증(시작 시각/명령) 후 소유 프로세스만 종료. 살아있으면 `failed`.
- 임시 자료: 범위 재확인 후 삭제. 범위 밖/실패는 보존/실패.
- 결과: `removed`/`terminated`/`preserved`/`failed`, `partial`(일부 성공+일부 보존/실패) 기록. `journal.jsonl`에 `action: maintenance` append. journal 실패는 성공으로 표시하지 않음.
- 안전: 프로젝트 전체 삭제, WSL 전체 종료, 무관 프로세스 종료, 보호/활성/미병합/고유 자료 삭제를 하지 않는다.

## 4. 작업 종료 연동

- Tasks 상세 `Maintenance 후보 보기`가 해당 Task로 필터된 Maintenance로 이동한다.
- 선택적 Hook/CLI 계약: `task-complete` journal 이벤트와 `maintenance` journal 이벤트를 외부 도구가 관찰할 수 있다. 자동 Hook 등록·상시 감시·무조건 자동 삭제는 추가하지 않는다.

## 5. 검증

| 확인 | 결과 |
|---|---|
| `npm test` | 194/194 — maintenance 안전 규칙, process-verify(PID 재사용/명령 일치/실제 격리 프로세스), tasks, registry-lock, wsl-tmux 계획, git-status |
| `--maintenance-test` (격리 실제 git) | 4단계 pass: 후보 preview(clean만 안전, dirty/outside 보존) → 선택 실행(Task A worktree/temp만 제거, Task B·dirty·outside 보존, 부분 완료 기록) → Task→Maintenance 연결 |
| `--tasks-test` / `--workspace-test` | 회귀 유지 |
| ws CLI 호환 | 임시 Registry 복사본에서 status/list/protect/unprotect exit 0, 공통 락 충돌 시 쓰기 차단(exit 1) |
| 실제 Registry | 읽기 전용. 이전/정리 미재실행 |

## 6. NOT_TESTED / 남은 제약

- 실제 대화형 터미널/CLI 창과 tmux 사람 대상 연결, WSL `wsl git`/tmux 통합은 자동 검증하지 않았다.
- 실제 격리 tmux 세션 시작은 이 환경에서 필수로 검증하지 않았다(가능 시에만). 프로세스는 실제 격리 프로세스로 검증.
- `git worktree remove` 실패/부분 완료 경로는 코드에 있으며, fixture는 성공+보존(부분 완료) 조합을 검증했다. 강제 실패 주입은 하지 않았다.
- ws CLI 패치는 사용자 도구를 수정한 것이다(백업 존재). 락은 advisory이며, 락을 무시하는 임의 도구까지 막지는 않는다.
- 병합·공개·V1.0은 별도 판단.

## 7. 코드·Portable 대응

Portable `manager/release/Harness-Manager-0.11.1-portable.exe` (215,747,336 bytes, SHA-256 `DD14F4DA993BA8A49F3875248F0DFCCDA8AD5C50157F474DD2542D1A32DDED9E`), `--smoke-gui` 종료 코드 0. 코드 커밋 `3088c2039cd7b6e4da06383bd0d7fb478463c30a`. V0.11.0·0.10.x·0.9.3 Portable은 보존한다.
