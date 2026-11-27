# R1–R5 후속 독립 검토 — REQUEST CHANGES

2026-11-27, 작업 `task_bbe8d190a037`, 검토자 `orca_session_id:b9bf8631-1172-4764-90ba-3085c27ef73e`. **계정 잠금 보존의 두 P1 경로와 잘못된 quota 분류 P2가 남아 있습니다.** 수정된 부분은 아래에서 인정하지만 전체 Harness·실제 계정 연동·운영 적용을 승인하지 않습니다. 상태는 `PARTIAL_FOR_REVIEW`입니다.

대상은 `F:/Universal-Agent-Harness`의 지정된 7개 runtime 파일입니다. 검토 시작 HEAD는 `26533575700a54bad1a6b44010bd528ef38d7457`이며 작성 중 coordinator의 후속 커밋이 진행됐습니다. 따라서 커밋 전체가 아니라 아래 raw-byte 해시의 파일을 검토 범위로 삼으며, 재확인한 소스·테스트·증거 해시는 같았습니다. 시작 시 공유 checkout의 기존 untracked `docs/cli-environment/evidence/`를 포함해 다른 작업의 파일은 그대로 두었습니다. 아래 로그는 읽어서 확인한 coordinator 증거이고 이 검토자의 Linux 재실행 결과가 아닙니다. [원래 보고서](CODE-REVIEW.md)는 변경하지 않았습니다.

## 원래 지적의 처리 상태

| 지적 | 판정 | 실제 코드·증거 |
| --- | --- | --- |
| R1 사전 취소에도 native child 실행 | **사전 abort 경로 수정 확인** | `posix-group.ts:6–9`가 spawn 전에 cancel을 확인하고 PID 0을 반환. `posix-supervisor.ts:10–16`이 owner/cancel 상태를 전달. Linux 회귀 1번은 sentinel 미생성·PID 0 확인 |
| R2 빠른 종료의 출력 제한 누락·전체 파일 read | **원래 두 결함 수정 확인**, disk hard cap은 미구현 | `posix-group.ts:17`의 최종 monitor, `posix-managed.ts:35`의 크기 제한 buffer/read. Linux 회귀 2번은 200,000-byte 출력과 1,024-byte 반환을 확인 |
| R3 감시/started 표식 오류 시 cleanup 생략 | **지적한 오류 경로 수정 확인** | `posix-group.ts:11–22`의 오류 포착과 cleanup finally. Linux 회귀 3번은 monitor/started 오류 모두 `supervision_error`, 종료 확인, 남은 프로세스 0 검사 |
| R4 auth timeout·후손 유지에도 잠금 반환 | **auth runner의 원래 경로 수정, 전체 잠금 안전성은 OPEN** | 새 auth supervisor가 같은 owned group 회수를 사용하고 검증된 proof만 성공 반환. 아래 R4-A/B에서는 profile 실행 잠금을 여전히 반환 |
| R5 정상 메시지로 quota/auth 차단 | **정상 메시지 재현은 수정**, 실패 envelope 분류는 OPEN | `profile-executor.ts:17–24`가 정상 item/result를 제외. 아래 R5-A는 계정과 무관한 error code의 텍스트로 quota를 변경 |

R2의 `maxBytes`는 반환 read 크기와 감시 임계값입니다. `posix-supervisor.ts:12–17`은 child stdout/stderr를 일반 파일 FD로 직접 연결하고 20ms 간격으로 크기를 확인하므로 저장 파일의 엄격한 byte 상한은 아닙니다. 회귀 테스트도 출력 파일 크기를 제한하는지 검사하지 않습니다. 이 한계를 hard disk cap PASS로 표시하면 안 됩니다. 최종 monitor 역시 group 종료 명령 이전에 있으므로 group 후손의 마지막 쓰기까지 완료된 뒤의 크기 확인은 아닙니다.

R3에서 result proof 쓰기는 group cleanup 이후(`posix-supervisor.ts:20–23`)이며 실패하면 증거 없음으로 종료됩니다. 읽기 쪽은 proof 부재를 거부합니다. 다만 제공된 Linux 4개 테스트에는 proof 파일 쓰기 실패 주입 자체가 없습니다.

## 남은 차단 발견 사항

### R4-A · P1 · 종료 확인 전에 영수증/이벤트 저장이 실패하면 계정 잠금 해제

- 위치: `runtime/profile-executor.ts:85–87`, `runtime/environment-cli.ts:21–22`.
- `runManaged`가 `allExited=false, remaining=1`을 반환해도 `receipt.json` 쓰기와 `store.event`가 먼저 실행됩니다. 그 쓰기 또는 event 저장이 실패하면 아래의 `UnverifiedAccountCleanup` 검사에 도달하지 못합니다. 일반 I/O 오류는 `withAccountLock`의 preserve 조건에 맞지 않아 잠금을 지웁니다.
- 실제 현재 소스를 메모리에서 실행한 결과, 동일한 미확인 cleanup 반환값에서 정상 receipt 경로는 `lockRetained=true`였지만 receipt 쓰기 오류와 event 저장 오류는 각각 `lockRetained=false`였습니다. 두 오류는 합성 주입이며 실제 디스크 오류/실제 계정 프로세스를 만들지 않았습니다.
- 필요한 수정: cleanup 미확인 결과의 잠금 보존을 실패할 수 있는 receipt/event 작업보다 먼저 확정해야 합니다. 진단 저장 실패가 cleanup 보존 예외를 일반 오류로 바꾸지 않게 처리하고 두 실제 호출 경로의 회귀를 추가해야 합니다.

### R4-B · P1 · OpenCode 버전 확인은 같은 계정 환경을 사용하면서 cleanup 예외를 보호하지 않음

- 위치: `runtime/profile-executor.ts:58`, `runtime/profile-executor.ts:72–74`, `runtime/environment-cli.ts:21–22`.
- `opencode --version`도 실행 계정의 `env`를 받지만 main provider 실행의 보호 catch(`83–84`) 밖에 있습니다. proof 부재로 runner가 reject하거나 `allExited=false`를 반환하면 일반 오류/invariant로 빠져나가 계정 잠금이 해제됩니다. 프로세스가 출력한 버전이 잘못된 경우와 cleanup을 확인하지 못한 경우를 동일하게 취급합니다.
- 메모리 재현에서 버전 runner의 proof-missing reject와 `allExited=false, remaining=1` 반환 모두 `lockRetained=false`였습니다. runner 호출 인수는 `opencode`였으며 실제 executable은 실행하지 않았습니다.
- 필요한 수정: 계정 환경을 사용하는 버전 확인에도 main 실행과 같은 cleanup 보존 계약을 적용해야 합니다. cleanup이 입증된 뒤의 버전 불일치는 일반 실패로 처리할 수 있습니다.

### R5-A · P2 · 실패 envelope 안의 비계정 오류 문구도 quota 소진으로 기록

- 위치: `runtime/profile-executor.ts:17–24`, `runtime/profile-executor.ts:88–90`.
- 정상 메시지를 제외한 개선은 맞지만, 실패 envelope 내부 전체를 문자열화해 `rate limit`, `usage limit` 등의 일반 문구로 판단합니다. 명시적인 비계정 오류 code가 있어도 그것보다 message의 단어를 우선합니다. 함수는 provider 구분도 받지 않습니다.
- 합성 입력 `{"type":"turn.failed","error":{"code":"invalid_request_error","message":"Unknown test parameter: rate limit handling"}}`에 현재 parser는 `quota`를 반환했습니다. 이 stdout, exit 1, cleanup 성공을 actual executor 코드에 전달하자 `setAvailability('personal', {quota:'exhausted'})`가 호출됐습니다. 따라서 일회성 task 오류가 지속적인 계정 차단으로 변합니다.
- 이는 특정 provider가 이 합성 메시지를 실제 출력했다는 주장이 아니라, 계정 오류가 아닌 code에도 상태 변경이 발생하는 현재 조건의 재현입니다. 필요한 수정은 provider별 알려진 계정 오류 code/envelope를 우선하고, 다른 오류의 자유 텍스트만으로 계정 상태를 변경하지 않는 것입니다. 정상 성공 메시지뿐 아니라 비계정 실패 메시지의 회귀도 필요합니다.

## 확인된 auth 개선과 아직 없는 증거

`environment-cli.ts:40–49`의 login/check는 이제 `foreground`/이전 ProcessRunner 대신 `runAuthProcess`를 사용합니다. 남아 있는 `foreground` 함수는 tmux attach에서 사용되므로 그 구현을 원래 login 결함으로 다시 보고하지 않습니다.

`auth-process.ts:18–30`은 proof 부재/불일치에 `UnverifiedAccountCleanup`을 던지고 token·`allExited=true`·remaining 0을 확인합니다. 인증 출력은 interactive TTY 또는 제한된 메모리로만 수집합니다. `auth-supervisor.ts:5–12`는 disconnect/취소 신호를 owned group에 전달하고 cleanup 뒤 proof만 기록합니다. `environment-cli.ts:47–49`는 AccountManager가 runner 오류를 숨겨도 cleanup 보존 예외를 다시 전달합니다. 위 R4-A/B와 구별되는 개선입니다.

| 읽은 coordinator 증거 | 관측과 범위 |
| --- | --- |
| `docs/cli-environment/evidence/linux-review-fixes.txt` | **4 PASS / 0 FAIL / 0 SKIP**. 사전 abort, 빠른 overflow, monitor/started 실패, auth timeout 및 direct-child 종료 후 후손 회수. 합성 Node child이며 실제 provider 인증 아님 |
| `docs/cli-environment/evidence/profile-contract.txt` | **6 PASS / 0 FAIL / 0 SKIP**. 기존 4개 계약과 정상 메시지 분류·명시적 cleanup 예외의 잠금 보존. executor의 receipt/event 오류와 version preflight를 통과하는 테스트는 없음 |

Linux auth 테스트는 SIGTERM을 무시하는 합성 child의 timeout 종료, 후손 회수, proof 디렉터리의 raw 인증 문자열 미저장을 확인합니다. 실제 login, 사용자 Ctrl-C, owner 강제 종료, proof 쓰기 실패, macOS 실행의 증거로 확대하지 않습니다. 두 로그 자체에는 실행 소스 SHA가 없으므로 현재 소스와 당시 빌드의 동일성을 별도로 입증한 로그로도 취급하지 않습니다.

## 검토자가 수행한 재현

저장소 dev dependency TypeScript로 현재 TS 파일을 메모리에서 CommonJS로 변환하고 Node VM에서 실행했습니다. `auth-process.ts`, `environment-cli.ts`, `profile-executor.ts`의 실제 함수를 사용하되 filesystem·manager·`runManaged`를 메모리 fixture로 대체했습니다. `import.meta.url`만 fixture URL로 치환했습니다. 모든 synthetic 경로는 `/fixture/...` 문자열이며 실제로 생성하지 않았습니다.

```text
runManaged stub: allExited=false, remaining=1
  baseline                         preserveAccountLock=true,  lockRetained=true
  receipt write throws             preserveAccountLock=false, lockRetained=false
  store agent_process event throws preserveAccountLock=false, lockRetained=false
OpenCode version preflight
  runner rejects (proof missing)   preserveAccountLock=false, lockRetained=false
  allExited=false, remaining=1     preserveAccountLock=false, lockRetained=false
Provider classification
  successful item with "rate limit"         -> null
  successful result with auth error text    -> null
  turn.failed / usage_limit_reached         -> quota
  turn.failed / invalid_request_error
    with "rate limit" in message            -> quota
  executor handling the last case          -> setAvailability({quota: exhausted})
```

이는 실제 소스의 분기/잠금 동작 재현이며 실제 OS process-group 테스트가 아닙니다. 이 검토에서 native auth·모델·네트워크·SSH·설치·전체 Harness 테스트를 실행하지 않았습니다. 코드/테스트 파일을 수정하지 않았고 이 보고서만 추가했습니다.

## 정확한 검토 해시

| 파일 | raw-byte SHA-256 |
| --- | --- |
| `runtime/posix-group.ts` | `1fe29f34debd6b5ee1e6048370b5c4ec47db645c13bb8f07701019a44c0ad091` |
| `runtime/posix-managed.ts` | `1683054c9d21a8191ddfc13020a21d8f98782a2d4c20741b990d4e6ef4c5164d` |
| `runtime/posix-supervisor.ts` | `e949e090d659d4095af411d55ca3fd6e7435a33f5915e27e927897e7409dbcfa` |
| `runtime/auth-process.ts` | `8c28a26c219ef99f0aca1abdf7f3427166f2fc96f345630504fc37e53a1d3e5a` |
| `runtime/auth-supervisor.ts` | `cf680faf0156b02615f2be527c0ff9c949a482ad18e64aad2e61bdb7c88c48f7` |
| `runtime/profile-executor.ts` | `ceffbe65de2156ed45f43144f6b3e1b406750422670b73a2ae82eaf58eba1209` |
| `runtime/environment-cli.ts` | `9d0e2b98371c25a21bcf5da09cde6200f00b252c00ae342b3de8c1789ebcef6f` |
| `evals/posix-review.test.ts` | `239dd914c4a27b9b4b2c72611a0ca736a705f55862e2bed14afbb8bde70dc397` |
| `evals/profile-executor.test.ts` | `b6b263dbff0df58dd9d7485d6b260a73ee3f6b9c1883d6f82dce5c366ee59903` |
| `docs/cli-environment/evidence/linux-review-fixes.txt` | `d1a43d01757f4ce66a6526456af033020dc8874ea86b0aeda3d15cf4b56565f8` |
| `docs/cli-environment/evidence/profile-contract.txt` | `1b5a0396e6b7855bf66437751993c2b989d11d55912bdcfc6869a1fd2e1bd62a` |

정리: **NOT NEEDED** — 별도 worker, native child, 임시 filesystem fixture를 만들지 않았습니다. bounded 검토용 Node 프로세스는 종료됐고, 기존 checkout·이전 증거·공통 Git ownership sidecar를 보존했습니다. R6/R7의 앞선 worker 수정은 이번 독립 검토 범위가 아니며 이 보고서는 그 구현이나 전체 Harness에 대한 독립 승인을 추가하지 않습니다.
