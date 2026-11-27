# 전용 tmux 세션 — PARTIAL_FOR_REVIEW

명시한 Harness 상태 폴더 아래의 전용 소켓으로 세션을 생성·조회하고, attach 명령을 반환하며, 소유한 세션 하나만 닫는다. tmux는 화면이다. 작업 성공·실패·완료·프로세스 회수의 정본은 기존 Controller와 실행 기록이며, 로그의 마지막 문장이나 세션 소멸로 완료를 추정하지 않는다. 미배포이며 CLI 연결과 Linux 실기 검증은 코디네이터 담당이다.

## 연결 API

`runtime/tmux.ts`의 `TmuxSessionManager({ stateRoot, host?, runner?, tmuxCommand? })`를 사용한다. `stateRoot`는 **실행 호스트의 절대 경로**여야 한다. `host`는 로컬 호스트 표시명이며 기본값은 OS hostname이다. Windows에서는 주입형 runner로 계약을 검사한다. 실제 tmux는 Node와 tmux가 설치된 Linux/WSL 안에서 이 모듈을 실행한다. 이 모듈이 WSL/SSH로 자동 이동하거나 설치하지 않는다.

| 메서드 | 입력 / 결과 |
| --- | --- |
| `create(input)` | `id`, `project`, `executionId`, `role`, `provider`, `account`, `host`, 절대 `cwd`, 아래 두 mode 중 하나. 생성 후 공개 세션 기록 반환 |
| `list()` | `server`, `sessions`, `foreignSessionIds`, `executionTruth: 'controller'` 반환. 각 세션은 `live`, `stale`, `ownership-mismatch`, `closed` |
| `attachCommand(id)` | `{ command, args, cwd, unsetEnv, mode, readOnly, notice }`. 실행하거나 현재 터미널을 가져오지 않음 |
| `close(id)` | `{ id, status: 'closed' \| 'already-absent', executionStopped: false }`. Controller 상태나 프로세스 회수 증명은 변경하지 않음 |
| `tmuxCapability(runner?, command?)` | `tmux -V`만 실행. `{ available, version, platform }`. 서버 생성 없음 |

- `mode: 'interactive'`: 절대 경로 `command`, 문자열 배열 `args`. tmux의 POSIX shell-command에 각 인자를 따로 quote한다. 지정한 프로그램을 실행하므로 호출자가 프로젝트·계정·실행 권한을 결정해야 한다. 인자와 자격 증명은 레지스트리에 저장하지 않는다.
- `mode: 'log-monitor'`: 기존 일반 파일의 절대 `logPath`. 임의 agent command는 받지 않는다. Node 읽기 전용 모니터가 처음 최대 64 KiB, 이후 500 ms마다 최대 64 KiB를 읽고, 절단·파일 교체를 감지한다. 터미널 제어 문자를 제거한다. stdin 연결이나 입력 전달 API가 없다. attach는 `-r`이며 안내 문구가 로그 모니터임을 표시한다.
- `account`는 표시용 계정 ID이다. 토큰·인증 파일 내용은 넘기지 않는다. 모든 메타데이터는 필수이며 `host`는 manager와 같아야 한다.
- ID는 `^uah-[a-z0-9][a-z0-9_-]{0,47}$`. 종료한 ID도 재사용하지 않는다. 짧게 실행하고 바로 사라진 대화형 프로그램은 생성 후 확인에 실패할 수 있으며 그 기록을 보존한다.

```ts
const ui = new TmuxSessionManager({ stateRoot: '/tmp/uah-review', host: 'ubuntu' });
await ui.create({
  id: 'uah-build-01', project: 'sample', executionId: 'exec-01',
  role: 'builder', provider: 'codex', account: 'test-account', host: 'ubuntu',
  cwd: '/work/sample', mode: 'log-monitor', logPath: '/work/logs/exec-01.log'
});
const attach = await ui.attachCommand('uah-build-01');
console.log(attach.notice);
// 사용자 요청을 받은 foreground CLI만 실행한다. args를 문자열로 이어 shell에 주지 않는다.
const env = { ...process.env };
for (const key of attach.unsetEnv) delete env[key];
spawn(attach.command, attach.args, { cwd: attach.cwd, env, stdio: 'inherit', shell: false });
```

`spawn`은 `node:child_process`에서 가져온다. attach 인자는 현재 nonce를 포함하므로 공개 증거에는 원문을 넣지 않는다. 전체 프로세스 환경은 API 결과에 포함하지 않는다. 실제 foreground TUI 조작과 provider 인증은 이번 Windows 검사 범위가 아니다.

## 소유권과 복구

`stateRoot/tmux/owner.json`은 root·host·난수 nonce를 고정한다. `registry.json`에는 세션별 nonce와 생성 상태를 원자적 rename으로 기록한다. 소켓은 같은 디렉터리의 `s-<nonce>`이다. POSIX에서 디렉터리는 0700, 상태 파일은 0600이며 심볼릭 링크를 거절한다. 소켓 경로는 100 bytes 이하로 제한한다. 너무 길면 짧은 **명시적** 상태 root를 선택한다.

모든 서버 명령은 `-S <전용 소켓> -f /dev/null`을 사용한다. 조회·attach·close는 `-N`으로 서버의 묵시적 시작도 막는다. 기본 서버, 기존 `.tmux.conf`, `kill-server`, 전체 세션 종료, `send-keys`를 사용하지 않는다. `-e`로 생성과 동시에 세션 nonce를 넣고, 실제 세션 ID·이름·root nonce·세션 nonce를 비교한다. attach와 close는 `if-shell -F`로 서버에서 다시 비교한 다음 정확한 `$숫자` 세션 하나를 대상으로 한다. 관련 옵션은 [공식 tmux 매뉴얼](https://github.com/tmux/tmux/blob/master/tmux.1)에 따른다.

| 상황 | 처리 |
| --- | --- |
| 동일 이름의 외부 세션 / 다른 nonce | 생성·attach·종료 거절. 외부 세션 보존 |
| 전용 소켓에 등록되지 않은 다른 세션 | 추가 생성 거절. 확인된 소유 세션 하나의 종료만 가능 |
| 생성 응답 유실 | `creating` 기록 보존. 같은 nonce가 관측되면 조회·attach·close 가능; 자동 재생성 없음 |
| 소켓 없음 / 서버 없음 | 기록은 `stale`. 명시적 `close`로 UI 기록만 `closed` 처리; 에이전트 종료를 주장하지 않음 |
| 연결 거절하는 잔여 소켓 | 삭제·unlink·재사용 없음. 점검 후 새 명시적 root 사용 |
| 손상 레지스트리 / marker 불일치 / 권한 오류 | 빈 상태로 덮어쓰지 않고 오류 반환 |
| 동시 수정 / 오래된 lock | 배타적 파일 생성으로 거절. 시간 경과나 숫자 PID만으로 lock을 탈취하지 않음 |

오래된 lock이나 손상 자료는 작업 소유자가 실제 실행·프로세스를 확인한 후 수동 복구한다. 자동 복구 API와 자료 삭제 API는 없다. 세션을 닫아도 대화형 프로그램의 후손 전체 종료를 보장하지 않는다. 같은 OS 사용자/root가 레지스트리와 tmux 환경을 악의적으로 함께 바꾸는 것을 막는 보안 sandbox는 아니다. 원격 호스트마다 별도 root를 사용해야 한다.

## 검증과 남은 일

Windows에서 새 runner 주입 검사와 기존 70개 회귀 검사를 실행한다. Linux 실기는 다음 명령으로 **명시적으로** 활성화한다. tmux가 없으면 실기 검사는 실패하며 설치하거나 mock으로 대체하지 않는다.

```sh
npm run build
UAH_TMUX_LIVE=1 node --test dist/evals/tmux.test.js
```

실기 hook은 `/tmp/uah-tmux-*`의 새 root, 합성 Node 프로세스, 합성 로그만 사용한다. 두 세션 생성·조회, 특수문자 인자 보존, 실제 pane의 로그 관측, 한 세션 종료 후 다른 세션 유지, 마지막 소유 세션 종료를 확인한다. foreground attach·키 입력·실제 모델 호출은 하지 않는다. 종료 실패 시 자료를 남기며 기본 서버를 강제로 종료하지 않는다. 이 작업에서 WSL/원격 환경을 변경하지 않았다.

2026-11-27 Windows 최종 `npm test`: **93개 중 92개 통과, 실패 0, Linux 실기 1개 건너뜀** (13.682초). 기존 70개와 새 주입형/파일시스템 검사 22개가 통과했다. 주입형 tmux runner 성공을 실제 tmux 성공으로 표시하지 않는다. 전체 build에는 기존 Windows containment host 빌드도 포함된다. 원본 로그는 작업 checkout의 `.qa/tmux-evidence/all-tests-final.txt`, 앞선 실행은 `all-tests.txt`에 따로 보존한다.

기준: `093edc8875017ca1a8bba299b9dea9600a7d78a4`. 기존 다섯 회귀 검사 파일과 package/CLI/store는 변경하지 않았다. 초기 TypeScript 검사에서 test fixture의 union 타입 오류 1건이 발생했고 fixture 반환 타입을 좁혀 수정했다. 제출 SHA는 코디네이터 인계와 작업별 Git 소유권 sidecar에 기록한다. 공통 코디네이터 장부는 변경하지 않았다. 시험 명령은 종료했고, 검토용 소스·로그·빌드 결과·기존 의존성 연결은 보존한다. 상태는 계속 `PARTIAL_FOR_REVIEW`이며 독립 검토, CLI 통합, Ubuntu 실기 결과가 남아 있다.
