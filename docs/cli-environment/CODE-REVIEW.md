# CLI 환경 구현 독립 검토 — REQUEST CHANGES

검토 작업 `task_01f287553c05`, 검토자 `orca_session_id:b9bf8631-1172-4764-90ba-3085c27ef73e`, 2026-11-27. **실제 로그인/모델 실행 전 아래 R1–R6을 수정해야 합니다.** 소스 staging을 다시 사용할 때는 R7도 먼저 해결해야 합니다. 운영 적용 판정은 `PARTIAL_FOR_REVIEW`를 유지합니다.

대상은 `F:/Universal-Agent-Harness`의 coordinator 구현입니다. 읽기 시작 HEAD는 `c575d379433039ec80f5da97777b3e29d68fbf68`, 중간에 coordinator가 `756f4410b4d8d3274980d908ef29b187061875f2`로 커밋했습니다. 검토는 아래 소스 해시의 실제 파일을 대상으로 했으며, 뒤의 수정이나 병렬 remote protocol 구현을 승인한 것이 아닙니다. implementation 변경은 하지 않았고 검토자 checkout에는 이 보고서만 추가했습니다.

마지막 확인 HEAD는 `3cea14736a3ae0d5e4b2842ba84b98fbb530c6a7`이었고 R1–R7 대상 소스와 account 양보 변경의 해시는 아래와 동일했습니다. 그 커밋의 모든 파일을 검토했다는 의미는 아닙니다.

원래 `accounts.ts`는 이 검토자가 앞 작업에서 작성했습니다. 따라서 그 전체 모듈의 독립 승인을 주장하지 않습니다. 이번에 추가 요청된 **coordinator의 잠금 양보 변경**만 별도 검토했습니다.

## 차단 발견 사항

### R1 · P1 · 이미 취소된 작업도 네이티브 자식을 실행함

- 위치: `runtime/posix-managed.ts:21`, `runtime/posix-supervisor.ts:12`, `runtime/posix-supervisor.ts:19–24`.
- `runPosixManaged`는 이미 abort된 signal이면 cancel 파일을 만들지만 supervisor는 그 파일을 보기 **전에** command를 spawn합니다. 이후 kill은 최초 모델 요청, 파일 쓰기 등의 부작용을 되돌리지 못합니다.
- 실제 supervisor 소스를 메모리에서 실행하고 cancel 파일이 처음부터 존재하는 FS를 주입한 결과 `spawns=1`, `kills=1`, `reason=cancelled`였습니다. 취소 판정은 맞아도 실행하지 말아야 할 자식을 실행했습니다.
- 수정: 자식 생성 직전 취소·owner 연결 상태를 확인하고, 사전 취소에는 PID 0/미실행 receipt를 남깁니다. 이미 취소된 signal로 호출했을 때 합성 child의 sentinel 파일/출력/실행 횟수가 모두 0이어야 합니다.

### R2 · P1 · 빠른 종료가 출력 제한 검사를 건너뛰고 전체 파일을 메모리로 읽음

- 위치: `runtime/posix-supervisor.ts:19–25`, `runtime/posix-managed.ts:34`.
- 출력 크기는 `while (!ended)` 안에서만 검사합니다. 마지막 40ms 대기 중 출력 후 종료하면 다음 반복이 생략되어 초과 출력이 `reason=exit`로 기록됩니다. 이후 `readFileSync(...).slice(...)`는 제한 적용 전에 전체 파일을 읽으므로 반환 문자열만 잘리고 메모리 제한은 지켜지지 않습니다.
- 메모리 재현에서 첫 크기 조회 후 자식을 종료시키며 stdout/stderr 합계 2,048바이트를 기록하게 했습니다. 한도 32바이트인데 결과는 `reason=exit`, `allExited=true`였습니다.
- 수정: 종료 후 최종 크기를 반드시 재확인하고 초과는 `output_limit`으로 판정합니다. 수집 자체를 bounded stream 또는 제한된 read로 만들고 디스크 증가도 제한해야 합니다. 빠른 성공 종료와 Unicode/binary 대량 출력 검사를 추가합니다.

### R3 · P1 · spawn 후 감시 오류가 cleanup을 통째로 건너뜀

- 위치: `runtime/posix-supervisor.ts:18`, `runtime/posix-supervisor.ts:23`, `runtime/posix-supervisor.ts:27–39`.
- spawn 이후 `statSync`, 시작 표식 쓰기 또는 그 밖의 감시 I/O가 실패하면 group 종료 단계에 도달하지 않습니다. 최상위 catch는 stderr와 exitCode만 설정합니다. detached 자식이 계속 실행하거나 supervisor가 그 자식을 기다리며 남을 수 있고, `runPosixManaged`에도 이 예외 경로를 회수하는 별도 감독이 없습니다.
- `statSync`에 합성 오류를 주입한 실행은 `spawns=1`, `kills=0`, `proof=null`, `Error: synthetic stat failure`였습니다. 이것은 일반 process crash 실험이 아니라 실제 catch 경로의 deterministic 재현입니다.
- 수정: spawn 뒤 전 구간을 cleanup `finally`로 감싸고, asynchronous spawn 이벤트의 쓰기 실패도 같은 회수 경로로 전달합니다. cleanup/receipt 실패는 원래 오류와 구분해 보존합니다. 감시 오류·표식 쓰기 오류·receipt 쓰기 오류 각각에 대해 소유 child group의 종료와 실패 영수증을 확인해야 합니다.

### R4 · P1 · 로그인/check가 프로세스 트리 종료 없이 계정 잠금을 반환함

- 위치: `runtime/environment-cli.ts:21`, `runtime/environment-cli.ts:23–26`, `runtime/environment-cli.ts:39–46`; 관련 반환 계약 `runtime/process.ts:27–29`.
- 로그인 timeout은 direct child에 `SIGTERM` 한 번만 보냅니다. 무시하는 child에는 escalation/종료 deadline이 없어 5분 계획이 실제 상한이 되지 않습니다. 반대로 direct child가 종료하면 후손 종료를 확인하지 않고 진행합니다.
- check는 `ProcessRunner`가 제공한 `descendantPipes`를 버립니다. 후손이 살아서 파이프를 보유한다는 관측이 있어도 exit 0과 정상 로그인 문자열만 AccountManager에 전달하고 `withAccountLock`의 finally에서 잠금을 지웁니다. 다음 로그인/실행과 이전 후손이 같은 auth home에 동시에 접근할 수 있습니다.
- 실제 `environment-cli.ts`의 메모리 재현: timeout 콜백 이후 `signals=[SIGTERM]`, Promise 미완료, 추가 escalation 0개였습니다. check runner의 `descendantPipes=true`는 manager 전달값에서 누락됐고 callback 종료 후 lock 파일 수는 0이었습니다.
- 수정: 로그인과 check 모두 소유 프로세스 트리를 추적하는 별도 인증 runner로 실행하고, 후손 종료 증거가 없으면 계정 잠금을 정상 반환하지 않습니다. 원시 인증 출력의 디스크 저장으로 해결하지 않습니다. `SIGTERM` 무시, direct-child 종료/후손 유지, 사용자 Ctrl-C, owner 종료를 포함해 검증합니다. **검토 중 실제 로그인은 실행하지 않았습니다.**

### R5 · P2 · 정상 모델 메시지가 계정을 quota 소진/미인증으로 바꿈

- 위치: `runtime/profile-executor.ts:71–75`.
- 코드가 성공/실패 이벤트를 해석하기 전에 stdout/stderr 전체를 정규식으로 검사합니다. 성공 handoff의 테스트 명령이 `test rate limit handling`이거나 모델이 인증 오류 문구를 설명하기만 해도 계정을 `exhausted`/`unauthenticated`로 기록하고 성공 작업을 버립니다. JSONL tool/message 내용은 Provider의 실제 오류 코드가 아닙니다.
- 현재 소스에서 추출한 quota predicate에 `exitCode=0`, 정상 `turn.completed`, `checks.command="test rate limit handling"`인 합성 메시지를 넣었을 때 `quotaBlocked=true`였습니다.
- 수정: 프로바이더별 실제 error event/실패 결과와 알려진 오류 code에서만 계정 상태를 변경합니다. 성공 메시지·테스트 이름·인용한 오류 문자열에 같은 단어가 있어도 profile 상태를 바꾸면 안 됩니다. 실제 한도 오류는 기존대로 자동 재시도 없이 차단해야 합니다.

### R6 · P1 · 설치 루트 소유권 확인 전에 쓰고 기존 디렉터리를 채택함

- 위치: `scripts/install-user-tools.sh:4–9`, `scripts/install-user-tools.sh:41`; `scripts/install-remote-tools.sh:4–7`, `scripts/install-remote-tools.sh:22`.
- user installer는 `UAH_HOME`이 absolute인지까지만 확인하고 바로 mkdir/chmod합니다. marker가 다른 소유자여도 변경은 이미 일어난 뒤입니다. marker가 없으면 기존 내용과 관계없이 표식을 써서 채택하고, 이후 `env.sh`를 덮어씁니다. remote installer도 같은 순서이며 root/하위 디렉터리/`env.sh`의 symlink 검사가 없습니다.
- 구체적 실패 조건: 기존 데이터가 있는 경로를 `UAH_HOME`으로 전달하거나 `$HOME/.local/share/uah`/`env.sh`가 다른 도구 경로의 링크인 경우, 소유권을 확인하지 않고 해당 대상에 mkdir/chmod/write가 도달합니다. 현재 사용자의 디렉터리가 실제로 손상됐다는 주장이나 실험은 아닙니다.
- 수정: 첫 쓰기 전에 허용된 canonical root, 전체 조상의 링크 여부와 소유권을 검사합니다. 기존 root는 정확한 소유 표식을 요구하고, 새 root는 새로 생성했거나 확인된 빈 디렉터리일 때만 채택합니다. 파일 교체도 해당 소유 파일에만 허용합니다. 다른 marker·nonempty unowned root·root/child/env symlink fixture에서 변경 0건을 확인합니다.

### R7 · P2 · WSL source staging이 기존 dirty 파일을 덮어씀

- 위치: `scripts/stage-wsl-source.py:9–14`.
- destination 검사는 origin URL 한 개뿐이고 `tar -xf`가 checkout에 바로 덮어씁니다. 같은 승인 checkout에서 사용자가 파일을 수정했거나 다른 작업이 변경한 경우에도 해당 `.ts/.json/...` 파일이 교체됩니다. manifest는 보낸 파일 목록이며 기존 대상 변경을 보존하는 장치가 아닙니다.
- 수정: 소유 작업/예상 base와 destination 변경 목록을 확인하고 보호된 dirty 경로에서는 중단해야 합니다. 의도적인 task-owned overlay라면 이전에 전달한 manifest와 일치하는 파일만 교체합니다. 새 불변 release 경로로 staging하는 방법도 가능합니다. sentinel dirty 파일을 둔 재호출이 해당 바이트를 보존하는 검사가 필요합니다.

## 잠금 양보 변경과 기존 증거의 판정

`runtime/accounts.ts:356–359`의 추가된 `await delay(10)`은 owner token 검증과 unlink/rmdir **이후** 실행됩니다. 이전 writer의 연속 재획득을 완화하고 기존 timeout·잠금 소유권·atomic rename 조건을 약화시키지 않습니다. 이 작은 변경 자체에서 추가 차단 문제는 찾지 못했습니다. 단, FIFO 공정성/무기아의 증명은 아니며 OS scheduling에 따른 기회 제공입니다.

다음은 코디네이터가 이미 생성한 로그를 **읽어서 확인한 결과**입니다. 이 검토자가 Linux/SSH를 재실행한 결과로 표기하지 않습니다.

| 증거 파일 | 관측 |
| --- | --- |
| `evidence/posix-tests.txt` | 실제 POSIX 3/3 PASS. R1–R3 시나리오는 없음 |
| `evidence/profile-contract.txt` | argv/경로/프로필 잠금 계약 4/4 PASS. live 인증/개발 아님 |
| `evidence/linux-modules.txt` | 첫 Linux suite 47 PASS / 1 FAIL |
| `evidence/linux-tmux-fixed.txt` | 실제 tmux 3.4, 23/23 PASS. tab→pipe 수정의 이 성공을 인정하고 과거 실패를 현재 tmux 결함으로 재보고하지 않음 |
| `evidence/linux-lock-contention-failure.txt` | 52개 중 51 PASS / 1 FAIL; account writer lock timeout |
| `evidence/linux-modules-final.txt` | 읽은 시점에도 51 PASS / 1 FAIL. 파일 이름만으로 최종 PASS로 취급하지 않음 |
| `evidence/linux-account-contention-fixed.txt` | 양보 변경 후 해당 OS writer 검사 1/1 PASS, 약 8.40초. 전체 suite PASS를 대신하지 않음 |
| `evidence/windows-regression.txt` | 118 PASS / 4 POSIX SKIP / 0 FAIL. skip은 Linux 성공으로 계산하지 않음 |

Host SSH 명령은 인자별 quoting, explicit `-F`, BatchMode, strict host-key 검사와 env source 실패 시 중단하는 `&&`를 사용합니다. 이 검토에서는 실제 SSH/원격 Worker 프로토콜을 실행하거나 병렬 작업자의 새 프로토콜 코드를 승인하지 않았습니다. 직접 읽은 설치/동기화 스크립트, 보고서 및 inventory는 실제 로그인 성공을 주장하지 않습니다. 로그인은 사용자 동작 대기 상태입니다.

## 재현 방법과 관측 경계

코디네이터 소스를 `fs.readFileSync`로 읽고, 검토자 checkout에 이미 설치된 TypeScript의 `transpileModule`로 CommonJS를 **메모리에서만** 만들었습니다. `vm.runInNewContext`에 in-memory FS, EventEmitter child, 타이머를 주입했습니다. spawn/kill/쓰기 호출 횟수와 실제 소스가 만든 결과 객체를 수집했으며 네이티브 자식·파일·토큰·모델을 생성하지 않았습니다. `environment-cli.ts`의 `import.meta.url`만 fixture URL로 치환해 VM에서 로드했습니다. 이는 분기/수명 처리의 재현이지 실제 Linux process-group PASS가 아닙니다.

```text
supervisor / pre-aborted:
  cancel 파일을 처음부터 존재하게 함
  spawns=1, kills=1, proof={reason:cancelled, allExited:true}
supervisor / fast-overflow:
  첫 stat=0; delay callback에서 stdout/stderr 각각 1024바이트와 child exit 주입
  maxBytes=32, observedOutputBytes=2048
  spawns=1, kills=1, proof={reason:exit, allExited:true}
supervisor / monitor-error:
  첫 statSync에 Error("synthetic stat failure") 주입
  spawns=1, kills=0, proof=null, error=Error: synthetic stat failure
foreground / timeout:
  child.kill(SIGTERM)이 true를 반환하되 child는 exit하지 않게 함
  timeout callback 호출 뒤 signals=[SIGTERM], settled=false, escalation timers=0
accounts check / descendant pipes:
  ProcessRunner 결과 code=0, timedOut=false, descendantPipes=true 주입
  manager 받은 값={exitCode:0,stdout:"Logged in using ChatGPT",stderr:""}
  callback 이후 lockFiles=0
profile quota predicate / successful handoff:
  turn.completed + checks.command="test rate limit handling"
  exitCode=0, quotaBlocked=true
```

공유 소스의 빌드·전체 테스트·네이티브 login·모델·외부 API·SSH·설치·global 수정은 실행하지 않았습니다. 보고서 외 코드/테스트 파일을 쓰지 않았으며 메모리 재현용 임시 파일도 없습니다. 따라서 자원 정리는 **NOT NEEDED**이고 검토 checkout과 이전 증거는 보존합니다.

## 검토 소스 SHA-256

작업 중 coordinator가 계속 수정하므로 아래 raw-byte 해시를 범위의 기준으로 사용합니다. 줄 번호는 이 해시의 소스 기준입니다.

| 파일 | SHA-256 |
| --- | --- |
| `runtime/posix-managed.ts` | `1a5340ee60dde2d191d2f45156e9fab21a234d1c6c3543d6e0130fb3e2d44374` |
| `runtime/posix-supervisor.ts` | `60e77f6691584c74919130b7dffcd032405df54424e5190d6ab4d7590a166668` |
| `runtime/profile-executor.ts` | `25bc1e9d6bcd8e297fcfea724f2f9632a0e2f2a45c5750549a75419fe4364a5f` |
| `runtime/environment-cli.ts` | `4f40ecc29d46c4970e10f55455e8bd511471c91208c2fecfa701cf578f44eb3c` |
| `runtime/hosts.ts` | `b7723d0a50ad7344e49adddc83a90ea6da41d7c4bce6a8870567c99d30e38838` |
| `runtime/accounts.ts` (양보 추가) | `f5cb78181210c5d5643e350620b5d05a7b939f520bfb9c3516476643129d4a05` |
| `scripts/bootstrap-ubuntu.sh` | `6dc6fb990a4f94c9506efe96f439cbc38cf1677a20330d7a86010afc1dceb51a` |
| `scripts/install-user-tools.sh` | `f5cce589c25885d448877140c981f86c975232860f9f2bf376619834f96fbe5d` |
| `scripts/install-remote-tools.sh` | `db24de852178479505b2a2bb966562566fb271c9291dca1395dccdbc93c6a06a` |
| `scripts/link-harness.sh` | `99baa0972dcdb1fbf2e8f7e192ff7a8ddb461d6fe98508f144b59c964e14f2db` |
| `scripts/setup-wsl-ssh.py` | `822c422a32c8e57f183c761d5fb4364285ea571d632e8c464d920e300cbcc58f` |
| `scripts/stage-wsl-source.py` | `96dbf0330643e746522e428eb54de59d335608d24e8e580055621be0d32c5e55` |
| `scripts/sync-release.sh` | `fa063eb5bc3a874ccf02bbfb173e83cf264bd4909baaba052e90965924c2a272` |
| `scripts/sync-test-hosts.py` | `bb0191803153aba9c23f6eafdc65f67415a9443c5423c343f910be3ea0b8e3ad` |
| `scripts/environment-probe.mjs` | `743ca9c820b47a575960736936ad1982e97f2140f866f761645fd3e01f5d1b27` |

남은 작업: coordinator가 차단 원인을 수정하고 해당 회귀를 추가한 뒤 정확한 수정 소스에서 Linux 실행·출력 한도·cleanup을 재검증해야 합니다. 실제 계정 인증/모델 동작과 새 remote Worker 프로토콜은 별도 증거가 필요합니다.
