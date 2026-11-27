# 원격 작업 프로토콜 — PARTIAL_FOR_REVIEW

한 연결에서 작업 하나를 실행하고 영수증을 남기는 모듈이다. SSH stdin을 닫지 않고 heartbeat를 보내며, EOF·연결 오류·취소·시간 초과를 실행 콜백의 `AbortSignal`로 전달한다. Worker는 Controller SQLite, 계정 관리자, POSIX 감독기를 가져오지 않으며 인증을 추정하지 않는다. 실제 실행·프로세스 종료 증명은 코디네이터가 연결하는 콜백의 책임이다.

## Worker 연결

```ts
await startWorkerProtocol(async (assignment, signal) => {
  // 기존 실행기/감독기를 연결하고, abort 중에도 실제 종료 증명을 수집한다.
  const result = await executeAndVerifyCleanup(assignment, signal);
  return {
    handoff: result.handoff, // abort/실패 시 생략 가능
    cleanup: {
      executionId: assignment.executionId, lease: assignment.task.lease!,
      allExited: result.allExited, remaining: result.remaining,
      evidence: result.proofReferences
    }
  };
}, { ownerRoot, ownerId, host, workspace });
```

`executeAndVerifyCleanup`는 연결 예시이며 이 모듈이 제공하는 함수가 아니다. `RemoteExecute`는 `(assignment, signal) => Promise<{ handoff?, cleanup }>`이다. `cleanup`에는 실행 ID, lease, `allExited: true`, `remaining: 0`, 하나 이상의 실제 증거 참조가 있어야 한다. 모델이 말한 완료 문장은 증거가 아니다. 프로세스를 만들지 못한 preflight는 연결 코드가 실제 생성 0건을 확인한 후 별도 증거로 표시한다. 콜백이 예외를 던지면 종료를 확인할 수 없으므로 잠금을 유지한다.

`RemoteAssignment`는 `{ version: 1, executionId, task: Task, host, workspace, ownerRoot, ownerId }`이다. `task.state`는 `running`, `task.lease`는 빈 문자열이 아니어야 한다. `executionId`와 `ownerId`는 `^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$`이며 ownerId는 명시적인 관리 식별자이지 인증 수단이 아니다. 전달 객체는 깊게 freeze한다.

`WorkerProtocolOptions`의 필수 항목은 `ownerRoot`, `ownerId`, `host`, `workspace`다. 폴더는 실행 호스트의 정규화된 절대 경로이고 서로 달라야 한다. workspace는 이미 존재해야 하며 ownerRoot는 처음에는 없거나 비어 있어야 한다. 호스트/폴더/ownerId를 고정한 entry 설정을 사용한다. 선택 항목은 `input`, `output`, `signal`, `assignmentTimeoutMs`, `heartbeatTimeoutMs`, `executionTimeoutMs`, `abortGraceMs`다.

- 기본 시간: 첫 assignment 5초, heartbeat 간격 상한 10초, 실행 300초, abort 후 정리 대기 5초. 최대 실행 300초, 나머지 최대 60초이며 최소 20ms다.
- stdout은 프로토콜 전용이다. 실행기 로그는 별도 파일/stderr로 보낸다. 반환값은 `{kind:'receipt', receipt, replayed}` 또는 `{kind:'error', code}`다.
- entry는 함수를 await하고 영수증을 보냈다면 status와 무관하게 exit 0으로 정상 종료한다. 출력 flush 전에 `process.exit()`를 호출하지 않는다. 프로토콜 오류는 별도 error frame으로 전달한다.
- 실제 SSH entry는 필요하면 SIGHUP/SIGTERM을 자체 AbortController에 연결해 `options.signal`로 넘긴다. 이 모듈은 전역 signal handler를 설치하지 않는다.

## Controller 연결

`remoteTransport`는 `createRemoteExecutor`의 별칭이며 다음 인수로 기존 `Executor`를 반환한다.

```ts
const execute = remoteTransport({
  command, args, cwd, // 승인된 고정 SSH entry 또는 로컬 실행 파일
  bind: task => ({ executionId, host, workspace, ownerRoot, ownerId }),
  onReceipt: async receipt => { await persistControllerReceipt(receipt); }
});
```

`persistControllerReceipt`도 연결 예시다. 선택 항목은 `env`, `heartbeatMs`(기본 1초), `timeoutMs`(315초), `disconnectGraceMs`(10초)다. `bind`는 task별로 올바른 고정 binding을 반환해야 한다. `onReceipt`는 필수이며 깊게 freeze한 영수증을 저장한 뒤 반환한다. 성공 handoff는 `completed` + `cleanup.verified` + `workspaceReleased` + 취소되지 않은 signal일 때만 반환한다. aborted/unverified 영수증은 hook에 전달한 뒤 Executor가 오류로 끝난다.

낮은 수준의 `runRemoteAssignment(assignment, transportOptions, signal?)`는 검증된 형태의 `RemoteReceipt`를 반환한다. 반환됐다는 사실만으로 완료/정리를 뜻하지 않는다. `validateRemoteReceipt(receipt, assignment)`는 전체 assignment 해시, task/lease/host/workspace/owner binding, handoff와 cleanup 구조를 확인한다. 신뢰된 원격 entry와 감독기가 제공한 증명의 진위를 대신 조사하거나 서명하는 함수는 아니다.

전송기는 stdout 프레임과 로컬 자식 종료까지 확인한다. 오류 시 해당 **직접 자식 handle**만 종료하고 원격 프로세스 회수 성공을 주장하지 않는다. 자동 재접속·재시도는 없다. `shell:false`는 로컬 shell 삽입만 방지하므로 SSH 원격 command는 기존 allowlist/안전한 고정 경로 빌더로 준비해야 한다. assignment 내용으로 명령을 조합하지 않는다.

stdin 오류는 최종 stdout 영수증보다 먼저 도착할 수 있다. 이때 heartbeat/추가 송신을 멈추고 `disconnectGraceMs` 동안 stdout을 읽는다. 유효한 영수증과 정상 종료가 모두 확인되어야 반환하며, 영수증이 없으면 `transport-input-disconnected`로 실패한다. 취소로 이 대기를 연장하지 않는다. 정상 종료가 먼저 확인되면 더 일찍 실패할 수 있고, 강제 종료/파이프 정리에는 기존 최대 1초가 추가된다. cleanup 증명과 중앙 자원 반환 조건은 그대로 유지한다.

중앙 자원 반환은 이 모듈이 수행하지 않는다. 코디네이터는 실행 전에 task/lease/executionId에 묶인 원격 자원을 등록하고 영수증의 cleanup 증명을 확인한 후 해당 자원만 반환해야 한다. 연결 오류, 영수증 누락, `unverified`에서는 자원을 계속 보유한다. 기존 Controller의 예외 경로가 cleanup을 호출하더라도 확인되지 않은 원격 자원 등록을 없애면 안 된다. `aborted`의 검증된 cleanup은 프로세스 반환 근거이며 작업 성공 근거가 아니다.

## 프레임과 영속 상태

JSONL v1 프레임:

| 방향 | 프레임 |
| --- | --- |
| Controller → Worker 최초 | `{version:1,type:'assignment',assignment}` |
| Controller → Worker 유지 | `{version:1,type:'heartbeat',executionId,lease,sequence}`; sequence는 증가하는 안전한 정수 |
| Controller → Worker 취소 | `{version:1,type:'cancel',executionId,lease}` |
| Worker → Controller | `accepted`(executionId/bindingHash), `receipt`(receipt/replayed), 또는 `error`(code) |

한 프레임 최대 256 KiB, 연결 입력 총 4 MiB, controller 수신 총 1 MiB, stderr 총 256 KiB다. 첫 assignment 뒤 stdin EOF는 정상 입력 완료가 아니라 연결 단절이다. heartbeat는 task 명령이나 인증을 변경할 수 없다.

ownerRoot에는 `owner.json`, `executions/<executionId>/assignment.json`, `receipt.json`, `leases/<task+lease 해시>.json`을 남긴다. task payload 전체의 정규 JSON 해시를 고정하고 원문 prompt/자격 증명은 journal에 저장하지 않는다. 영수증의 handoff는 콜백이 준 결과이므로 민감정보를 넣지 않아야 한다. **재전송은 최초 assignment 전체를 그대로 보존해서 사용한다.** DB heartbeat로 달라진 `expires` 등을 재조립하면 같은 executionId라도 충돌로 거절한다.

workspace의 `.uah-remote-workspace.lock`은 배타적 생성 파일이다. 실행 ID·task·lease·ownerRoot·호스트·난수 token을 기록하며, 해제 시 파일 인스턴스와 내용이 모두 같아야 한다. 다른 ownerRoot도 같은 workspace를 동시에 잡을 수 없다. 숫자 PID나 잠금 나이로 탈취하지 않는다. 사용자 소스, 미커밋 작업, 기존 lock은 삭제하지 않는다.

동일 실행의 완료/중단/미검증 영수증은 그대로 재전달하고 콜백을 다시 실행하지 않는다. 같은 task+lease를 다른 executionId로 재실행하는 것도 거절한다. journal은 있는데 영수증이 없으면 수동 확인 전까지 재실행하지 않는다. 확인된 cleanup 후 lock을 해제하고 영수증을 원자적으로 게시한다. 그 사이 프로세스가 죽으면 완료 추정 없이 incomplete로 남는다. 파일 쓰기는 fsync, 영수증 게시는 같은 디렉터리 hard link를 사용한다. Windows에서는 디렉터리 fsync를 하지 않으며 전원 장애·네트워크 파일시스템 내구성까지 검증한 것은 아니다.

## 검증과 한계

`node --test dist/evals/remote-worker.test.js`는 실제 로컬 Node 프로세스와 합성 콜백을 사용한다. 모델·실제 SSH·Linux 감독기 시험이 아니다. stdin 유지, 재전송 1회 실행, EOF/heartbeat/실행 deadline, 취소, callback 예외, 정리 증명 누락, abrupt kill 후 재실행 차단, 다른 ownerRoot의 workspace 충돌, binding 충돌, lock 변경 시 보존, 중앙 반환 조건을 검사한다.

콜백이 AbortSignal을 무시하면 grace 뒤 `unverified` 영수증과 잠금을 남긴다. 이미 시작한 콜백이나 그 후손을 이 모듈이 강제 회수하지 않는다. 이벤트 루프를 막는 동기 코드, 살아 있는 후손, worker 자체의 SIGKILL/OS 중단은 별도 OS 감독기가 맡아야 한다. 같은 OS 사용자/root가 소유권 파일을 악의적으로 조작하는 것을 막는 보안 sandbox도 아니다. 늦게 끝난 콜백으로 기존 미검증 영수증을 덮어쓰지 않는다.

2026-11-27 Windows 최종 `npm test`: **116개 중 115개 통과, 실패 0, 기존 tmux Linux hook 1개 건너뜀**. 기존 70개, 이전 tmux 22개, 이번 원격 프로토콜 23개가 통과했다. 전체 원본은 작업 checkout의 `.qa/remote-worker-evidence/all-tests-commit.txt`이며 앞선 20/22개 검사와 전체 실행 원본도 같은 폴더에 따로 보존했다. 이번 callback과 전송은 실제 로컬 Node 프로세스이고 agent/model은 합성이다. 실제 SSH 성공으로 해석하지 않는다.

운영 적용·인증 추론·원격 설치·시스템 명령·SQLite 변경은 하지 않았다. 초기 기준은 tmux 작업 커밋 `e42a47b1b796bb230fe79948cedccd480d477abe`이며 기존 70개 검사와 이전 증거를 유지한다. 시험 프로세스는 종료했고 해당 checkout의 실행 중 remote-worker fixture 및 UahJob 조회는 0개였다. 소유 임시 시험 폴더는 검사 후 회수했으며 검토 checkout·증거·빌드 결과는 보존한다. 코디네이터가 entry/profile/POSIX 감독기와 연결하고 Ubuntu 및 실제 SSH에서 별도로 검증한다. 현재 상태는 `PARTIAL_FOR_REVIEW`다.

## 2026-11-27 stdin 종료 경합 수정

통합 커밋 `1912a54`의 실제 3호스트 합성 실행은 `transport-input-disconnected`로 실패했고 6개 중 3개 영수증만 중앙에 도착했다. 원본 `F:/Universal-Agent-Harness/docs/cli-environment/evidence/three-host-live.json`은 보존한다. 이번 변경은 stdin 오류 직후 자식을 종료하던 경로만 수정하며 공개 API는 바꾸지 않는다.

로컬 Ubuntu의 기존 Node 22.23.5로 실제 Worker가 fd 0을 닫고 최종 영수증을 250ms 늦춰 보내도록 시험했다. 기존 `b7b1449` 전송기는 같은 검사에서 실패했고 수정 후 통과했다. 영수증을 보내지 않는 경우와 assignment 처리 전 연결이 끊기는 경우도 오류로 끝나며 중앙 receipt hook을 호출하지 않는다. 모델·SSH 성공 시험은 아니다. Windows에서는 fd 0 닫힘만으로 같은 순서를 보장하지 못해 POSIX 검사 2개를 명시적으로 건너뛴다.

- Windows 전체 `npm test`: **119개 중 116개 통과, 실패 0, 건너뜀 3개**(기존 tmux Linux hook 1개 + 새 POSIX 파이프 검사 2개). 기존 70개와 원격 프로토콜 23개는 유지했다.
- 로컬 Ubuntu 새 경합 검사: **3/3 통과**, 건너뜀 없음. 수정 전에는 영수증 지연 검사가 `transport-input-disconnected`로 실패했다.
- 작업 checkout 증거: `.qa/remote-worker-epipe-evidence/linux-confirmed-before.txt`, `linux-confirmed-after.txt`, `all-tests-final.txt`. 초기 재현 시도의 실패 기록도 같은 폴더에 보존한다.

로컬 기존 Ubuntu/Node를 사용했으며 원격 호스트·시스템 설정은 변경하지 않았다. 실제 3호스트 SSH 재시험과 기존 중앙 보유 자원의 영수증 대조는 코디네이터의 후속 작업이다. 연결 오류를 성공으로 바꾸거나 기록만 보고 중앙 자원을 자동 반환하지 않는다.
