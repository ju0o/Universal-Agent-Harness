# 기본 WSL 진입과 판단 대기 안정화 — 검토 제출

**무슨 작업이었나.** WSL 네 실패를 격리 복제본에서 재현하고 기본 Ubuntu 접속을 확인했습니다.
**사용자에게 무엇이 달라졌나.** PowerShell에서 `wsl`만 입력하면 전용 Ubuntu의 일반 사용자로 들어가 Linux 도구를 사용할 수 있으며, 짧은 판단 대기는 남은 시간만 사용합니다.
**직접 확인할 곳.** [실제 터미널 기록](bare-wsl-after.json), [수정 전 검사](controller-clock-before.txt), [수정 후 검사](controller-clock-after.txt). 미배포이며 화면 변경은 해당 없습니다.
**왜 그 판정을 했나.** Astra 자체 검사로 Windows/WSL 전체에서 실패가 없었으며 네 기존 실패 대상도 통과했습니다. 역사적 네 실패를 전부 코드 결함으로 확정하지 않았습니다.
**지금 실제 상태.** [초안 PR #14](https://github.com/ju0o/Universal-Agent-Harness/pull/14), PARTIAL_FOR_REVIEW입니다. 독립 검토·통합·병합 전이며 느린 저장장치의 시간 한계는 남습니다.
**다음 단계와 내가 할 일.** Coordinator가 통합 후보를 고정하고 검토합니다. 사용자가 지금 할 일은 없습니다.

## 소유권과 실제 변경

[HANDOFF](HANDOFF.md)의 Windows Worktree와 별도 Linux clone만 사용했습니다. 기존 dirty Linux checkout과 설치 release를 수정하지 않았습니다. 공통 소유권 sidecar는 Coordinator 소유로 유지했습니다.

- `runtime/controller.ts`: `Date.now()` 대신 단조 증가 시계로 판단 대기 예산을 계산하고 `min(100, 남은 시간)`만 기다립니다.
- `evals/stabilization.test.ts`: 기존 SQLite `<1000ms`, budget `.2` 검사를 그대로 두고, DB 비용과 분리한 20ms idle/시계 되돌림 회귀를 추가했습니다.
- `scripts/astra-*`: 한정된 집중 검사·fsync/SQLite 측정·메서드 시간 측정·전용 Ubuntu 셸 연결을 재현합니다. 진단은 값·인증을 기록하지 않습니다.
- 전용 Ubuntu `/home/uah/.bashrc`에 대화형일 때만 기존 `~/.local/share/uah/env.sh`를 읽는 블록을 추가했습니다. 원본 백업과 해시는 [shell-setup](shell-setup.json)에 있습니다. 자동 Controller 시작은 없습니다.

`accounts.ts`, `remote-worker.ts`, `store.ts`는 이 후보에서 수정하지 않았습니다. 예산, registry fsync, SQLite synchronous, 소유권 잠금, 원격 영수증의 내구성, 타임아웃/기존 assertion을 변경하지 않았습니다.

## 네 역사적 실패의 조사

기존 `docs/tmux-panels/wsl-tests.txt`와 `wsl-failure-focused.txt`는 그대로 유지했습니다. 해당 로그의 소스와 이번 기준 사이에서 세 소유 런타임 파일에 변경이 없다는 Git 비교도 확인했습니다.

| 검사 | 이번 관측 | 해석과 한계 |
|---|---|---|
| 독립 OS 3개 × 계정 8개 등록, 잠금 5초 | 수정 전 집중/진단/단독 실행 통과; 계정 24개와 partial JSON/lost write 기존 assertion 유지 | 등록은 lock owner와 registry를 각각 동기 flush하며 잠금 안에서 순차 진행합니다. 느린 flush와 경쟁은 대기 한도·자식 15초 한도를 소비합니다. 역사적 실패 당시의 개별 syscall trace는 없으므로 특정 writer의 starvation을 확정하지 않습니다. |
| heartbeat 없음, 4초 안에 durable receipt | 수정 전 집중/단독 실행 통과 | 부모의 4초 타이머는 자식 시작, 영속 준비, heartbeat 만료, 영수증 flush를 모두 포함합니다. startup과 fsync 비용을 제외한 타이머가 아닙니다. |
| abort를 무시하는 callback, 3초 bounded receipt | 수정 전 집중/단독 실행 통과; unverified receipt와 lock 보존 assertion 유지 | 기다리지 않는 Promise 자체는 종료를 막지 않으며 abort grace 뒤 영수증을 저장합니다. 여러 동기 flush가 예산을 넘으면 client가 receipt를 받기 전에 timeout할 수 있습니다. 늦은 디스크를 영수증 발행 전 완료로 처리하지 않았습니다. |
| 20ms 사람 응답 예산, 전체 run 1초 미만 | 초기/진단 실행 실패, 동시 I/O 종료 후 수정 전 단독 실행 통과 | [메서드 측정](baseline-timing.txt)의 acquire 195ms, claim 177ms, executor event 219ms, result 312ms, cleanup 326ms, release 359ms가 약 1.6초입니다. 예산이 이미 지난 이 실행에서 idle sleep은 원인이 아닙니다. 별개의 100ms sleep overshoot는 [Bug #12](https://github.com/ju0o/Universal-Agent-Harness/issues/12)로 재현·수정했습니다. |

새 Linux clone 준비 시 WSL uptime이 약 89초였고 초기 fsync 425–799ms, SQLite FULL commit 222–706ms를 측정했습니다. 이후 uptime 255초에서도 fsync 168–837ms, commit 112–618ms가 관측되어 모든 지연을 cold/systemd startup 하나로 설명하지 않습니다. [초기](storage-initial.json), [후속](storage-warm.json).

읽기 전용 호스트 조사에서 UAH distro BasePath는 `F:\UAH-WSL\Ubuntu-24.04`, F는 Disk 2 USB Samsung J3, Linux `/`는 ext4 `data=ordered`였습니다. `/proc/pressure/io`의 full avg10 84.71%를 관측했습니다. 다른 WSL SQLite 검사와 겹친 초기 측정은 단독 부하 기준이 아니며, Terra 검사 종료 후 네 집중 검사는 **코드 변경 전 4/4**였습니다. 이는 저장장치·경쟁 부하 영향의 증거이며 임의의 부하에서 1초 조건을 보장한다는 뜻은 아닙니다. USB/VHD 이동, mount 설정, WSL 전체 종료 또는 Docker 변경은 하지 않았습니다.

최종 [호스트 메타데이터](storage-host.json), [OS 표본](storage-os.txt), [자식별 원본](child-timing.txt), [집계](child-timing-summary.json)도 보존했습니다. 후속 계정 writer 3개는 각 17회 fsync에서 2.10–2.67초를 사용하고 전체 5.86–7.26초 동안 CPU는 각각 약 0.12초였습니다. heartbeat 없음 자식은 13회 fsync 합계 786ms, accepted 373ms/receipt 957ms였고, abort 무시 자식은 12회 fsync 합계 1063ms, accepted 688ms/receipt 1263ms였습니다. CPU busy loop보다 flush·잠금·타이머 대기가 큰 것은 직접 측정했으나 과거 실패 당시 모든 syscall을 관측한 것은 아닙니다.

## 실제 명령과 증거

- 기준 source `e4ab42e43adb73670b7dbef97ddcd338d89303ae` + 공통 문서 `a350297d0295f435a46a62349119b280e1941ee1`.
- 최초 인계 `2c0516e0c2ea4770551b5ec92702a7583de08dd1`; 진단 `dd9e62b5692a17b99947bd1122a64dc0034c93cf`.
- 수정 코드 후보 `032adb0f1e94671d4db291e61db79b8c1111a424`.
- Linux clone `/home/uah/src/uah-final-astra-81dfc8311bd5`, Windows own branch의 local Git bundle로만 전달.
- 초기 빌드 완료 전 집중 명령은 dist 파일 없음으로 실행되지 않았습니다. [실패 기록](baseline-focused.txt)을 보존했습니다. 이후 준비 완료 후 명령의 결과와 구분합니다.
- `bash scripts/astra-focused.sh`: 기존 네 테스트, [초기 3/4](baseline-focused-ready.txt), [진단 3/4](baseline-timing.txt), [단독 4/4](baseline-solo.txt).
- Windows 새 회귀는 기존 Controller 소스를 TypeScript transpile해서 같은 검사에 대입했을 때 실패하고, `npx tsc -p tsconfig.json`으로 수정 코드를 다시 빌드한 뒤 통과했습니다. 이는 mock Store의 정책 검사이며 실제 SQLite 성능을 대체하지 않습니다.
- 전체 WSL: `source ~/.local/share/uah/env.sh; npm run build; UAH_TMUX_LIVE=1 node --test --test-concurrency=1 dist/evals/*.test.js`. [원본](wsl-candidate-full.txt), [집계·제외 목록](wsl-summary.json): **208개 중 200 통과, 0 실패, Windows 전용 8 제외**, 489.53초. 정확한 코드 커밋 `032adb0f1e94671d4db291e61db79b8c1111a424`에서 실행했습니다. 실제 tmux 3.4 dedicated socket/two sessions/close 검사는 실행되어 통과했습니다.
- 전체 Windows: `npm test`. [원본](windows-full.txt), [집계·제외 목록](windows-summary.json): **208개 중 173 통과, 0 실패, 35 제외**, 52.64초. `2788638434be83b5e4fced05b680fdf4656e2af7`에서 실행했으며 이 커밋과 WSL 검증 커밋의 runtime/evals/package/tsconfig diff는 없습니다. Windows 제외는 기존 POSIX 프로세스와 tmux 전용 검사입니다.
- 추가 자식 진단 `bash scripts/astra-diagnose.sh`: `2788638`에서 **4/4**, 15.40초. 실제 OS 자식 + 합성 callback, 모델 호출 없음.
- 기존 기준의 207개 검사에 1개를 추가했으며 삭제한 기존 named test는 없습니다. [보존 목록](test-preservation.json). 과거 202개 WSL 로그보다 늘어난 6개 중 5개는 이번 작업 전 기준에 이미 있었습니다. 기존 70개의 assertion/예산/타임아웃은 유지했습니다.
- WSL 원본의 판단 검사 duration 약 2.97초는 fixture 생성과 정리까지 포함합니다. `<1000ms` assertion은 그 안의 Controller.run만 검사하며 실제로 통과했습니다. 이 둘을 같은 시간으로 해석하지 않습니다.

## 기본 WSL과 복구

실제 새 PowerShell 5.1 Orca PTY에 문자 그대로 `wsl`을 전송했습니다. `-d` 대체 명령이 아닙니다. 바꾸기 전 기본값은 docker-desktop/UID 0, 바꾼 뒤 Ubuntu의 기본 사용자는 uah/UID 1000입니다. [기존 값](wsl-default-before.json).

처음 bare shell은 `node`가 없고 npm/opencode가 Windows 경로였습니다. 대화형 `.bashrc`에 env.sh 연결 후 Node/npm/Codex/Claude/OpenCode/GitHub/harness가 `/home/uah/.local/share/uah/...`, tmux가 `/usr/bin/tmux`, `process.platform`이 linux로 확인되었습니다. [수정 전](bare-wsl-terminal.json), [수정 후](bare-wsl-after.json).

`wsl --exec /bin/echo UAH_NONINTERACTIVE_OK`와 `bash -c`는 추가 메뉴·자동 실행 없이 정확한 marker를 반환했습니다. [원본](noninteractive.txt).

복구 명령: `wsl --set-default docker-desktop`. Ubuntu 셸 블록 복구는 `cp -- /home/uah/.bashrc.before-astra-81dfc8311bd5 /home/uah/.bashrc`입니다. 검사 PTY는 명시적 exit 후 Orca `terminal close`에서 `ptyKilled:true`를 확인했습니다.

## 남은 범위와 정리

Cleanup **DONE**: [Linux postcheck](linux-cleanup.json)는 이 체크아웃을 참조하는 잔여 프로세스 0개, clone 안 lock 0개입니다. [Windows postcheck](windows-cleanup.json)는 해당 checkout 경로의 Node/.NET/UahJob 테스트 프로세스 0개와 소유 PTY 종료를 기록합니다. 프로세스 이름/PID만으로 종료한 대상은 없습니다. 검토용 Windows Worktree, Linux clone, bundle, 원본 증거 및 `.bashrc` 백업은 보존합니다. 기존 blocked 3 files, Python cache, 다른 Worktree, 설치 release는 이 작업의 삭제 대상이 아닙니다.

단독 실행에서 통과했다는 사실을 저장장치 성능 보장이나 네 런타임 버그의 영구 수정으로 확대하지 않습니다. 동시 I/O가 많으면 기존 절대 시간 조건을 다시 넘을 수 있으며, 그 경우 timeout을 늘리거나 fsync를 없애지 말고 저장장치 배치/부하를 먼저 재검토해야 합니다. `pollDecisions` 외부 callback의 모든 지연이나 전체 제품의 p95 응답시간은 이번 검사 범위가 아닙니다.

MainPC/ASUS/Mac 전체 통합 후보 E2E, 실제 모델 호출, 운영 적용은 이번 회귀와 구분합니다. Sol이 제보한 원격 Claude unknown 상태는 원격 명령에서 env.sh 누락이 원인이었고, source 후 두 호스트 unauthenticated 확인으로 결함 제보를 철회했습니다. 이 작업은 인증 내용을 읽거나 변경하지 않았습니다.
