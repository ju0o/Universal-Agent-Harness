# Terra 최종 안정화 인계 — PARTIAL_FOR_REVIEW

## 후속 사용자 시나리오 — 결과

- 작업 `task_20c5778996db`, dispatch `ctx_7a87b327122e`. 같은 Terra Worktree와 브랜치에서 시작 HEAD `859fc1b62a114ce1474f8cff2eafac99fa0f6045`; 추적/스테이징/미추적 상태 깨끗함. 기존 ignored `.qa/`, `dist/`, `node_modules/`는 이 작업 이전 자료로 보존한다.
- 소유 PTY attach/detach/재접속, 상태와 실행 매핑, Unicode/54열, PID 인스턴스 종료 및 충분한 지연·자원 표본을 재검증한다. 5초 폴링의 최소 안정화는 기존 단일 패널 안에서 수행하며 Host/30초 Cleanup 자원 캐시는 유지한다. 이 후속 작업은 Mock만 사용한다.
- 기준 `859fc1b`의 [실제 54열 화면](pty-before/overview.txt)은 만료 실행의 접힌 Task를 `running`으로 보이고, [접근 안내](pty-before/access.txt)와 [긴 로그](pty-before/logs.txt)는 뒤가 잘렸다. 이전 PTY probe 두 번은 입력을 너무 빨리 보내 detach 확인에 실패했고 자체 소유 자식과 두 tmux 세션을 종료한 뒤 준비 시간을 두어 재실행했다. 사용자의 입력 장치는 건드리지 않았다.
- 수정은 만료 lease를 `connection_unknown`으로 표시하고, 결합 문자와 한글 폭을 고려해 로그/접근 내용을 줄바꿈하며, 54열에 `l/o/f/q` 도움말을 보이게 한다. [최종 화면](pty-after/overview.txt), [로그](pty-after/logs.txt), [접근](pty-after/access.txt), [한글·결합 문자 Inbox](pty-after/inbox.txt), [완료](pty-after/done-run.txt), [사람 대기](pty-after/waiting-run.txt), [연결 불명](pty-after/unknown-tree.txt), [실제 tmux 프레임 cast](pty-after/terminal.cast)는 독립 소유 소켓의 합성 Mock 기록이다. 화면 캡처는 물리 스크린샷이 아니다.
- 최종 기능 코드 `8c5b4c7612a0610023e411a42a66153ebfee6d96`을 별도 Linux clone에서 빌드하고 전용 PTY의 공개 attach 계획으로 두 차례 attach→`Ctrl+B d` detach를 실행했다. 같은 셸 PID/시작 인스턴스와 같은 소유 tmux 세션을 확인했다. 합성 실행 ID와 tmux `log-monitor`의 executionId가 일치하고 해당 모니터를 읽기 전용으로 attach했다. 이는 실제 모델의 대화형 세션 재개 증거가 아니다. [원본](pty-after/result.json).
- 최초 패널 PID `595`/시작 tick `26706`, 재개 패널 `664`/`27609`, 합성 shell `566`/`26689`, log-monitor `572`/`26700`, tmux 서버 `565`/`26689` 각각 같은 인스턴스가 종료됐음을 확인했다. 소유 세션은 closed, 서버 unavailable, 정확한 `mutation.lock` 없음이다. 소유 closed socket, 합성 DB·clone과 검토 Worktree는 증거로 보존하며 별도 모델 프로세스는 만들지 않았다. PID는 이 시험 당시 Linux namespace의 값이다.
- 추가로 WSL의 `ps -eo pid,ppid,stat,args`에서 이번 `t20b/`, `t20c/`, `t20d/`, `t20-final/`, `t20-last/` 및 `terra-pty-probe`, `terra-pty.py` 명령 경로를 조회해 일치 0건이었다. 이는 해당 표식에 한정된 확인이지 전체 OS 프로세스 census가 아니다.
- 패널 DB 갱신을 직전 조회 완료 후 1초로 조정했고 Host probe는 명시 요청, Cleanup 자원은 30초 캐시, 접근 화면 tmux 목록은 5초 캐시를 유지한다. 기능 코드 `4ba222cc58094eb2cf0f38fa516894e4662f8eb5`의 작은 합성 DB에서 40건 모두 반영, nearest-rank p95 **753ms**, 최대 **1037ms**였다. 44.673초 동안 패널 CPU 평균 **0.336%**, RSS 관측 최대 **65,769,472 bytes**, 별도 DB 조회 40회 평균 **0.935ms**, 최대 **1.757ms**였다. [원본](pty-performance/result.json). 동일 기계의 제한된 단일 실험이며 표본 간 간격은 의도적으로 달리했지만 독립적인 사용자 부하 표본은 아니고, 최종 기능 SHA에서는 접근 안내 문구만 이후에 바뀌었다. 2초 목표를 보편적 또는 통합 후보 전체 PASS로 주장하지 않는다. 패널이 살아 있는 동안 분리된 tmux 클라이언트가 없어도 이 주기로 조회한다.
- Astra 독립 검토는 `859fc1b`에서 직접 Cleanup API가 실행 중 Task 또는 소유 프로세스가 있는 Task의 Worktree를 지우는 P1을 재현했다. `4ba222c`에서 진입 및 제거 직전 같은 lease·cleanup/recovering 상태·소유 프로세스 부재를 재확인하고 재현 회귀를 추가했다. Astra의 별도 `4ba222c` 검토는 관련 선택 검사 13/13 및 보존 조건 14건을 통과했다는 결과다. `8c5b4c7`에서 Cleanup 코드는 변경하지 않았다. 원격 기본 ref의 진위·최신성은 여전히 검토자가 확인해야 한다.
- Windows 빌드와 Cleanup/Core/Followup/Inspector 76/76, skip 0; 이후 접근 안내 문구 변경에 대한 Inspector 14/14, skip 0. Linux `8c5b4c7`의 Cleanup/Inspector는 **25/25, skip 0, exit 0**, [원본 TAP](pty-linux-tests.txt). 독립 리뷰는 위 Cleanup 한정이며 전체 후보 검토·실제 모델 E2E·다른 터미널의 복합 이모지 폭은 남았다.

- 작업: `task_daa370130d1d`, dispatch `ctx_c039c368f0ac`, Orca session `5d39ad0d-684f-4f11-9dc0-42297dbc56e8`.
- 실제 경로: `C:\Users\user\orca\workspaces\Universal-Agent-Harness\uah-final-terra-20261127`.
- 브랜치: `ju0o/uah-final-terra-20261127`; 시작 HEAD `a350297d0295f435a46a62349119b280e1941ee1`, 제품 기준 `e4ab42e43adb73670b7dbef97ddcd338d89303ae`.
- 시작 시 추적/스테이징/미추적/ignored 상태 모두 깨끗함. 공통 Git 디렉터리 `F:/Universal-Agent-Harness/.git`의 기존 소유권 기록을 확인했으며 수정하지 않음.
- 소유: panel, tmux, inspector, cleanup-inspector, host-inspector, environment-cli 및 해당 검사, terra 전용 probe와 이 디렉터리. 조정자가 추가 승인한 `runtime/cleanup.ts`, `runtime/cli.ts`의 Cleanup 분기/도움말과 `evals/followup.test.ts`의 해당 합성 검사도 포함한다. 다른 작업자 변경과 보존 자료를 건드리지 않음.
- 상태: `PARTIAL_FOR_REVIEW`. 기능 코드/검사 기준 커밋 `e673a823a65f750ab950de4b99bd14980b276887`, 이후 변경은 Terra 보고서와 증거다. 최종 제출 SHA는 브랜치 HEAD와 PR을 확인한다. 기존 증거는 `docs/tmux-panels`에 보존되어 있으며 새 결과와 구분한다.

## 이전 작업에서 확인된 결함과 수정 (후속 작업 전)

- [Bug #11](https://github.com/ju0o/Universal-Agent-Harness/issues/11): 80×24 터미널의 54열 사이드바에서 Agent 이력을 펼친 뒤 `n`을 누르면 페이지 표시만 1/2→2/2로 바뀌고 본문은 변하지 않았다. [수정 전 1페이지](before/agents.txt), [수정 전 2페이지](before/agents-page-2.txt).
- `0c17253bf82b8db6eba6b359569c15f4e0621844`에서 Agent에도 동일한 페이지 분할을 적용하고 선택 이동/펼치기 시 첫 페이지로 돌아가게 했다. [수정 후 1페이지](after/agents.txt), [수정 후 2페이지](after/agents-page-2.txt)는 같은 기록의 `Next`와 `Attempts`가 표시되는 것을 보여준다.
- 전후 [cast 원본](after/terminal.cast)은 실제 전용 tmux `capture-pane` 결과의 프레임 기록이다. 물리 화면 캡처나 영상 녹화가 아니다. 과거 실제 두 계정 완료 DB를 읽기 전용으로 사용했고 새 모델 호출이나 Controller 실행은 없었다. 초기 probe가 화면 준비 전에 키를 보내 빈 화면을 기록한 실패를 별도 Linux 테스트 디렉터리에 보존했고 준비 조건을 추가한 뒤 재실행했다. 최초 스크립트 인자 처리 오류는 리소스 생성 전에 실패했다.
- 같은 터미널에서 프로젝트 목록 선택, 실제 완료 이력의 Graph·Relay·Cleanup 화면을 관찰했다. 그 실행의 `o` 캡처는 실행이 선택되지 않아 안내만 나타났으므로 이번 캡처로 세션 접근 성공을 주장하지 않는다. 패널 종료/재열기 때 동일한 전용 UI 세션은 유지됐고 최종 close 후 해당 서버는 unavailable이었다. 이전 실제 Controller 동작 중 종료·재열기 및 공개 attach 증거는 [기존 보고서](../../tmux-panels/REPORT.md)에 있으나 새 코드의 실행 중 재검증과 구분한다.
- 최종 코드 `e673a823a65f750ab950de4b99bd14980b276887`를 새 Linux clone에 빌드한 뒤, **합성 DB와 in-process Mock executor**로 Controller를 실행했다. 실제 tmux [실행 중 Tree](live/running.txt), [Graph](live/graph-live.txt), [Relay](live/relay-live.txt), [완료 Graph](live/graph-history.txt)에서 QA 실패→Builder 수정→Evaluator 통과→Finish를 확인했다. 패널을 닫고 다시 여는 동안 Controller owner는 같았고, Controller는 완료 뒤 lease를 반환했다. 새 모델 호출은 0회다. [결과](live/result.json), [capture-pane 프레임 cast](live/terminal.cast), [정리](live/cleanup.json).
- 이벤트 DB 기록 완료부터 화면의 이벤트 번호 반영까지 세 번 관측한 지연은 5,312ms, 3,931ms, 4,952ms였다. tmux 화면을 약 100ms마다 확인한 소규모 표본이며 p95를 계산하거나 일반 성능으로 확장할 수 없다. 기본 5초 주기와 함께 WBS의 p95 2초 목표는 통과로 보지 않는다.

## 이전 작업의 검사와 제한 (후속 결과는 위 참조)

- Windows `npm run build` 및 `node --test dist/evals/inspectors.test.js`: 13개 통과, 0 실패, 0 skip. WSL의 새 격리 clone `/home/uah/.local/share/uah/tests/terra-daa/clone`에서 정확한 `0c17253bf82b8db6eba6b359569c15f4e0621844`를 빌드해 같은 검사 13개 통과, 0 실패, 0 skip. Mock Controller 검사와 실제 tmux 읽기 관측을 실제 모델 호출로 표현하지 않는다. 전체 회귀는 이번 작업자가 실행하지 않았다.
- Windows `node --test --test-concurrency=1 dist/evals/cleanup-inspector.test.js dist/evals/tmux.test.js`: 27개 중 25 통과, 0 실패, 2 skip. skip은 Windows에서 POSIX socket 경로 검사와 실제 POSIX tmux 검사를 실행하지 않은 것이다. 나머지 tmux 검사는 Mock이며 Cleanup은 격리 Git fixture로 실행 중 보존·dirty 보존·검토된 clean 제거를 확인했다.
- 수정 후 패널 단일 시점 RSS 66,404,352 bytes, 별도 읽기 조회 10회 평균 1.20ms, 최대 2.46ms. tmux 서버·Controller·다른 프로세스는 RSS에서 제외된다. CPU는 이번 표본에서 측정하지 않았다. 이전 표본은 [기존 측정](../../tmux-panels/screens/performance.json)이다.
- 자동 갱신은 5초이고 p95 2초 목표는 미달성·미측정으로 남긴다. 긴 행은 54열에서 잘리며 전체 키보드 충돌, 한글/복합 Unicode 폭, 실제 사용자 입력·detach·재연결, 대기/연결 불명 화면 구분은 이번 수정 후 아직 충분히 검증하지 못했다. 이전 시험에서 Mock/실제 범위를 구분한 자료를 재사용할 수 있으나 새 후보의 전체 성공으로 간주하지 않는다.
- Cleanup의 tmux 화면은 읽기만 실측했다. 아래 합성 Git/CLI 검사는 Windows와 Linux 후보에서 실행했으며 실제 사용자 작업의 전체 정리 시나리오는 남았다. 임의 PID 종료 경로를 추가하지 않았으며 정책 차단 3개 파일과 Python cache는 건드리지 않았다.
- **미병합 보존 결함 [#13](https://github.com/ju0o/Universal-Agent-Harness/issues/13):** 완전히 합성된 Git fixture에서 feature 커밋을 원격 feature ref에만 연결한 뒤 `node --test --test-name-pattern='remote feature publication alone' dist/evals/cleanup-inspector.test.js`를 실행한 결과, 기준 구현은 Worktree를 제거하여 보존 기대 검사가 1개 실패했다. 실제 사용자 Worktree는 사용하지 않았다. 수정 후 명시적으로 선택한 `refs/remotes/origin/main` 또는 `refs/remotes/origin/master`가 로컬 `origin/HEAD`의 기본 브랜치와 같고 소유 커밋의 후손인 경우에만 다른 기존 정리 조건과 함께 제거를 허용한다. 별도 기준이 없거나 feature ref·HEAD·다른 저장소·미병합이면 보존한다. 검사 직전 기준 커밋·소유권·HEAD·상태를 다시 확인한다. 이 검사는 로컬 원격 추적 ref에 의존하므로 해당 ref가 최신이고 신뢰할 기본 브랜치인지는 사용자가 검토해야 한다. 다른 기본 브랜치 이름은 현재 보수적으로 보존한다.
- Windows 수정 후 `npm run build`와 Cleanup/Core/Followup 세 파일 57/57 통과, skip 0. 그 뒤 추가된 feature-as-default 거부 및 마지막 재확인 코드에 대해 Cleanup 파일 7/7 통과, skip 0, 마지막 읽기 전용 CLI 검사는 별도 1/1 통과했다. 실제 통합된 합성 clean Worktree의 제거와 브랜치 커밋 보존, 기준 불명과 원격 feature만 있는 경우의 보존, 공개 CLI 인자를 확인했다.
- Linux 후보 `e673a823a65f750ab950de4b99bd14980b276887`에서 `node --test --test-concurrency=1 dist/evals/cleanup-inspector.test.js dist/evals/inspectors.test.js`를 직접 재실행해 20/20 통과, skip 0, exit 0이었다. 첫 재검사도 TAP 20/20 통과·skip 0이었으나 PowerShell이 Bash 래퍼의 종료 변수를 확장해 전체 명령은 exit 1이었다. 그 [TAP](linux-targeted-wrapper-tap.txt)와 오류를 보존한다.
- 각 전용 UI 세션은 종료됐고 서버 unavailable, live Controller lease 없음, 전용 tmux registry는 `closed`, 해당 tmux 디렉터리에 lock 파일은 없었다. 종료 후 남은 owned socket 파일과 합성 DB·Linux clone·이 검토 Worktree는 증거로 보존한다. live probe는 reopened panel PID의 개별 종료를 별도로 증명하지 못했다. 모델 프로세스는 시작하지 않았다.
- 사용법은 [ONE-PAGE.md](ONE-PAGE.md). `PARTIAL_FOR_REVIEW`, 통합 승인·운영 적용·병합·배포는 아니다.
