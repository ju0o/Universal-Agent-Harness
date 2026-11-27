# 로컬 Account & Provider Manager — PARTIAL_FOR_REVIEW

현재 통합 결과는 [최신 보고서](REPORT.md)를 기준으로 읽습니다. 아래 모듈 개발 당시의 NOT_TESTED 기록을 보존했습니다. 이후 MainPC Codex·Claude, 세 호스트 Codex와 새 WSL GitHub를 실제 확인했습니다. OpenCode Go는 모델을 `opencode-go/...`로 선택한 경우 공식 읽기 전용 usage 응답으로 인증/한도를 검사합니다. native `auth.json`의 키는 해당 호스트의 자식 프로세스 메모리에만 제공하고 중앙 DB·실행 설정·보고서에 저장하지 않습니다. 빈 목록이나 파일 존재만으로 인증 성공을 판단하지 않습니다.

관련 근거: [OpenCode Go usage 계약](https://opencode.ai/docs/console/go/), [공식 Go Provider 환경 변수](https://raw.githubusercontent.com/anomalyco/models.dev/dev/providers/opencode-go/provider.toml). 실제 Go 검증과 남은 항목은 REPORT에서 별도로 구분합니다.

`runtime/accounts.ts`는 호스트별 프로필·선택·인증 관측·실행/세션 바인딩을 관리하는 의존성 없는 TypeScript 모듈입니다. `node:*`와 기존 `Role`/`invariant`만 사용합니다. CLI, SQLite Store, 실행기, 패키지 설정의 연결은 코디네이터 담당이며 이 변경에는 포함하지 않습니다.

계정과 모델 선택을 바꾸어도 이미 만든 실행 스냅샷은 바뀌지 않습니다. 인증이 없거나 만료·한도 소진·사용 중지 상태이면 새 실행을 거절합니다. 다른 계정으로 자동 전환하거나 결제·로그인·전역 설정 변경을 실행하지 않습니다.

## 생성과 로그인 준비

요청된 WSL 배치 예시입니다. 이 문서의 예시는 실행 기록이 아닙니다. 실제 WSL 홈과 로그인은 코디네이터가 해당 Linux 사용자로 준비합니다.

```ts
import { AccountManager } from './runtime/accounts.js';

const accounts = await AccountManager.open({
  registryPath: '/home/uah/.local/share/uah/accounts/registry.json',
  managedHomeRoot: '/home/uah/.local/share/uah/accounts/profiles',
  repositoryRoot: '/home/uah/src/Universal-Agent-Harness',
});

await accounts.register({ id: 'personal', provider: 'codex', model: null });
await accounts.register({ id: 'team', provider: 'codex', model: null });
const login = await accounts.authPlan('personal', 'login');
// Only after explicit login authorization, a caller-owned native CLI launcher
// uses login.command, [...login.args], cwd: login.cwd, env: login.env, shell: false.
// The manager returns a plan; it never starts login itself.
```

`open`이 전용 홈 루트의 소유권 표식을 만들고 `register`가 새 네이티브 홈을 만듭니다. 따라서 로그인 계획을 받기 전에 소유권 등록이 끝납니다. 이미 내용이 있는 미등록 홈을 채택하거나 기존 Windows/다른 계정의 자격 증명을 복사하지 않습니다. 생성 직후 두 프로필 모두 `authentication: unknown`입니다. `select`로 기본값을 지정해도 인증 상태는 바뀌지 않습니다.

프로필 ID는 레지스트리 전체에서 유일하며 소문자 영문·숫자·`_`·`-`를 사용합니다. 첫 글자는 영문 또는 숫자이고 최대 64자입니다. 여러 프로바이더의 개인 계정을 등록할 때는 `codex-personal`, `claude-personal`처럼 서로 다른 ID를 사용합니다. `CON`, `NUL` 등 Windows 예약 이름, 경로/옵션 문자열은 거절합니다. 프로젝트 ID와 실행 ID도 같은 규칙입니다. 역할은 기존 `planner`, `builder`, `evaluator`, `finish`, `pm`입니다.

## 공개 API

모든 Manager 메서드는 Promise를 반환합니다. 반환된 프로필·스냅샷·배열은 복제 후 깊게 동결됩니다.

| API | 계약 |
| --- | --- |
| `AccountManager.open({registryPath, managedHomeRoot, repositoryRoot, lockTimeoutMs?})` | 소유 호스트와 루트를 확인하고 레지스트리 생성/재개. 기본 잠금 대기 5초, 최대 60초 |
| `register({id, provider, model?})` | `codex`, `claude`, `opencode`, `github`. 새 빈 홈과 `unknown` 상태 생성. 중복 ID/기존 홈 채택 거절 |
| `list()` | 프로필과 마지막 인증 관측·가용성 메타데이터. native 자격 증명 내용 미조회 |
| `select(profileId)` | 해당 프로바이더의 기본 프로필 선택 |
| `setDefault({profileId, project?, role?})` / `selections()` | 프로젝트·역할별 기본값 설정/조회 |
| `setModel(profileId, model \| null)` | 이후 새 실행의 모델. 모델 구입·가용성 확인·CLI 호출 없음 |
| `setAvailability(profileId, {disabled?, expiresAt?, quota?, quotaResetAt?})` | 확인된 가용성 관측 반영. 시간은 Unix 밀리초, quota는 `unknown`, `available`, `exhausted` |
| `authPlan(profileId, 'login' \| 'check', inheritedEnv?)` | 프로바이더별 argv, cwd, 전체 교체 환경, 출력/시간 한도. 실행하지 않음 |
| `check(profileId, runner)` | 호출자가 제공한 프로세스 실행기로 명시적 check 실행 후 제한된 결과 파싱. 로그인·모델 호출은 요청하지 않음 |
| `recordCheck(profileId, {authentication, source, identity?, expiresAt?}, expectedRevision?)` | 신뢰된 외부 검증기가 실제 관측을 전달하는 경계. source는 `local-cli` 또는 `live-identity`. 인증 원문 필드 수락 안 함 |
| `bindExecution({executionId, provider, project?, role?, profileId?, model?, sessionId?})` | 선택·가용성 확인 후 불변 `ExecutionAccount` 저장 |
| `execution(executionId)` / `executionEnvironment(executionId, inheritedEnv?)` | 기존 실행의 스냅샷/전체 교체 환경. 현재 기본 프로필을 재선택하지 않음 |
| `bindSession(executionId, sessionId)` | Provider 세션을 해당 실행의 계정에 고정. 다른 계정/다른 세션으로 재할당 거절 |
| `accountBlockReason(status, now?)` | 순서대로 disabled, expired, quota-exhausted, authentication-required 또는 null |
| `profileEnvironment(profile, inheritedEnv?)` | 순수 환경 생성 함수. 파일 소유권 검사는 Manager API에서 수행 |
| `providerAccountArguments(provider)` | Codex의 파일 credential store 강제 인자. native 실행에도 포함할 것 |
| `managedProfileHome(root, provider, id, 'win32' \| 'posix')` | 명시적 경로 형식 계산. 실제 파일 작업은 현재 호스트 형식만 허용 |

`ExecutionAccount`에는 `executionId`, `provider`, `profileId`, `model`, `home`, `project`, `role`, `selectedBy`, `boundAt`, `profileRevision`, 상태 스냅샷, `resumeSessionId`가 있습니다. 같은 실행 ID의 재요청은 같은 스냅샷만 반환하며 다른 계정·모델·프로젝트·역할로 재사용하면 실패합니다. 새 프로세스/재시도에는 새 실행 ID를 사용합니다. 이미 실행 중인 프로세스의 상태 기록을 조회하는 행위를 새 실행 허가로 사용하지 않습니다.

선택 순서는 **실행의 명시적 profileId → 프로젝트+역할 → 프로젝트 → 역할 → select된 프로필**입니다. 상위 선택이 차단되어도 하위의 정상 계정을 자동 사용하지 않습니다. 아무 선택도 없으면 프로필이 하나여도 실패합니다. 명시적 모델이 있으면 새 실행에 적용하고, 없으면 프로필 모델을 고정합니다. `null`은 하네스에서 모델을 지정하지 않는다는 뜻이며 네이티브 CLI의 기본 모델/비용 정책은 별도입니다. GitHub 모델은 항상 `null`입니다.

세션 재개는 등록된 `provider + sessionId`에 고정된 **계정과 원래 모델**을 사용합니다. 현재 기본값보다 세션 바인딩이 우선하며, 계정/모델 변경을 함께 요구하면 거절합니다. 새 재개 실행의 가용성은 다시 확인합니다. 계정 선택과 상태 메타데이터가 불변 실행에 영향을 주지 않는다는 뜻이지 네이티브 자격 증명 파일을 복제·동결한다는 뜻은 아닙니다. 사용 중인 세션의 홈을 다른 로그인으로 덮어쓰지 않아야 합니다.

## 네이티브 홈과 환경

공통 `home = <managedHomeRoot>/<provider>/<profileId>`입니다. 다음 경로를 생성하되 인증 파일은 생성·읽기·복사하지 않습니다.

| 항목 | 경로 |
| --- | --- |
| `HOME`, `USERPROFILE` | `<home>` |
| `APPDATA`, `LOCALAPPDATA` | `<home>/appdata`, `<home>/localappdata` |
| `TMP`, `TEMP`, `TMPDIR` | `<home>/tmp` |
| `XDG_CONFIG_HOME`, `XDG_DATA_HOME` | `<home>/config`, `<home>/data` |
| `XDG_STATE_HOME`, `XDG_CACHE_HOME` | `<home>/state`, `<home>/cache` |
| Codex `CODEX_HOME` | `<home>/codex` |
| Claude `CLAUDE_CONFIG_DIR` | `<home>/claude` |
| OpenCode `OPENCODE_CONFIG_DIR` | `<home>/config/opencode` |
| GitHub `GH_CONFIG_DIR` | `<home>/github` |

환경은 **전체 교체**용입니다. 실행 직전에 `env: {...process.env, ...plan.env}`로 합치면 제거한 인증 변수가 다시 살아나므로 이 패턴을 사용하면 안 됩니다. PATH, Windows 기본 프로세스 변수, 표준 locale/터미널 변수만 상속합니다. `OPENAI_*`, `CODEX_*`, `ANTHROPIC_*`, `CLAUDE_*`, `GH_*`, `GITHUB_*`, AWS/Google 인증, OpenCode inline config/서버 비밀번호, `NODE_OPTIONS`, 사용자 정의 API key 등은 대소문자에 관계없이 상속에서 제외됩니다. 필요한 provider home·안전 옵션만 다시 지정합니다. 프록시·사설 CA 같은 추가 환경은 기본 지원 범위가 아니므로 별도 검토 없이 복원하지 않습니다.

실행기 통합 시 기존 `Invocation.env`나 임시 인증 복사 adapter를 새 환경 위에 덮어쓰지 않습니다. Codex는 `providerAccountArguments('codex')`가 반환하는 `['-c', 'cli_auth_credentials_store="file"']`도 argv에 넣어 OS keyring fallback을 막아야 합니다. 모델은 실행 스냅샷에서 읽어 각 프로바이더의 별도 model 인자로 전달합니다. 이 모듈은 실행 sandbox나 프로세스 수명 감독을 대체하지 않습니다.

## 로그인 계획과 명시적 확인

| Provider | 로그인 계획 | 확인 계획과 해석 |
| --- | --- | --- |
| Codex | `codex -c 'cli_auth_credentials_store="file"' login --device-auth` | 같은 store 설정의 `login status`. 정확한 ChatGPT 로그인 상태 문자열만 `authenticated/local-cli`; 온라인 모델 권한/잔여량 증명 아님 |
| Claude | `claude auth login --claudeai` | `claude auth status --json`. `configDirectory`가 선택 홈과 같고 `authMethod=claude.ai`, `loggedIn=true`, exit 0일 때 `authenticated/local-cli` |
| OpenCode | `opencode auth login` | `opencode auth list`는 `inventory-only`. exit 0이나 계정 목록이 있어도 `unknown` 유지 |
| GitHub | `gh auth login --hostname github.com --git-protocol https --web --insecure-storage --scopes project` | `gh api --hostname github.com --method GET user --jq '{login: .login, id: .id}'`. 유효한 ID/login과 exit 0일 때 `authenticated/live-identity` |

로그인 명령은 설명용 argv입니다. 셸 문자열로 실행하지 말고 계획의 인자 배열을 그대로 전달합니다. GitHub의 `--insecure-storage`는 글로벌 OS keyring 대신 **승인된 private profile home**에 native 인증을 저장하기 위한 명시적 선택입니다. 레지스트리에는 토큰을 저장하지 않습니다. GitHub login 계획은 prompt 차단 변수를 제외하고 check는 비대화식입니다. API 확인은 읽기 요청이지만 설치된 CLI가 profile-local 토큰을 갱신할 가능성은 있습니다.

`project` scope 요청은 코디네이터 지시에 따른 로그인 계획이며 운영 저장소/보드에 쓰는 권한 승인을 뜻하지 않습니다. identity GET 성공만으로 해당 scope의 실제 부여 여부까지 확인했다고 표시하지 않습니다. PATH는 호출 호스트의 전달값을 보존하므로 WSL에서는 Linux Node 프로세스의 native PATH를 전달하고 Windows 환경을 복사하지 않습니다.

`AuthCheckRunner`는 `Promise<{exitCode: number|null, stdout: string, stderr?: string}>`를 반환해야 합니다. 계획의 15초 timeout과 64KiB 출력 제한은 실제 실행기가 집행합니다. 이 모듈은 이미 반환된 출력 크기도 검사하지만 임의로 멈추지 않는 callback을 강제 종료하지 않습니다. 원문 stdout/stderr, 예외 내용, 로그인 코드, 자격 증명을 로그·Registry·증거 파일에 쓰지 않습니다. 기존 Windows `runManaged`는 원시 stdout/stderr를 파일로 남기므로 그대로 인증 check runner로 연결하지 말고, private 결과 처리/보존 정책을 먼저 검토합니다. Windows에서는 신뢰된 native `.exe` 경로를 해석하며 PowerShell/npm shim을 셸로 자동 우회하지 않습니다.

인증 상태 JSON의 모르는 필드는 폐기합니다. 반환된 이메일/계정 ID는 레지스트리별 salt와 SHA-256으로 지문만 저장합니다. 인증 실패·알 수 없는 출력·CLI 실패는 성공으로 해석하지 않으며, callback 예외/출력 초과도 기존 인증을 `unknown`으로 바꾸고 실패를 반환합니다. 확인 도중 다른 관측이나 모델 변경이 있으면 revision 검사로 오래된 결과를 거절합니다. `recordCheck`는 신뢰된 호출자의 관측을 받으므로 실제 확인 없이 성공값을 전달하면 안 됩니다. 합성 테스트의 성공 관측은 live 인증 증거가 아닙니다.

알려진 만료는 즉시 차단합니다. `quotaResetAt`가 과거가 되어도 `exhausted`가 자동 해제되지 않으며 명시적인 새 관측이 필요합니다. 인증 재확인이 quota 소진이나 disabled 상태를 지우지 않습니다. 저장 파일 존재만으로 인증했다고 표시하지 않습니다. OpenCode quota를 확인하려고 반복 모델 호출하지 않습니다.

명령 계약은 설치 버전에 따라 검증해야 합니다. 기존 저장소 기록의 기준은 Codex 0.172.0, Claude 2.1.331, OpenCode 1.19.6, gh 2.92.0입니다. 이 작업에서 native login/check를 실행하지 않았습니다. 특히 OpenCode 최신 문서는 공유 background service를 설명하므로, v1 계약을 v2에 그대로 실행하지 말고 private standalone 실행 방식을 검증해야 합니다. [기존 설치본 조사](../followup/AUTH-AND-API.md), [OpenCode CLI](https://opencode.ai/docs/cli/).

Claude 공식 문서는 `CLAUDE_CONFIG_DIR`별 구독 계정을 지원하지만 일부 Console 로그인은 그 디렉터리 밖에 저장될 수 있다고 설명합니다. 따라서 이 계획은 구독 로그인만 허용하고 Console/key-helper 응답을 인증 성공으로 받아들이지 않습니다. [Claude 인증](https://code.claude.com/docs/en/authentication), [CLI 상태 필드](https://code.claude.com/docs/en/cli-reference). GitHub `auth status --json`의 exit 0은 인증 성공만을 뜻하지 않으므로 단순 exit 검사 대신 제한된 identity GET을 사용합니다. [GitHub auth status 계약](https://cli.github.com/manual/gh_auth_status).

## 파일 소유권과 실패 복구

레지스트리는 알려진 키만 가진 JSON이며 문자열 형태의 자유로운 설명/설정/토큰 필드를 받지 않습니다. 같은 디렉터리의 새 `wx`, mode 0600 파일에 쓰고 fsync 후 rename합니다. 기존 레지스트리를 먼저 삭제하지 않습니다. 잠금은 `<registryPath>.lock`의 원자적 mkdir이고 소유 token·directory inode/device를 확인한 뒤 자기 잠금만 반환합니다. PID는 진단 정보이며 종료/잠금 탈취 판단에 사용하지 않습니다. 갱신은 잠금 안에서 최신 JSON을 다시 읽어 처리합니다.

홈 루트는 repositoryRoot와 겹칠 수 없고 레지스트리는 native 홈 루트 밖에 둡니다. UNC/장치 경로, 상대 경로, `..`, Windows ADS/예약 경로, symlink/junction 조상, 알려진 인증/설정 파일의 symlink/하드링크, 다중 링크 Registry를 거절합니다. native 홈 전체를 재귀 탐색하지 않습니다. Codex `auth.json/config.toml`, Claude credential/settings, OpenCode auth/DB/config, GitHub hosts/config와 그 조상 경로만 파일 내용을 읽지 않고 확인합니다. Codex `.tmp`의 정상 tool alias 등 unrelated native cache/session 트리는 유지합니다. 새로운 CLI 버전의 인증 저장 경로는 별도 검증 대상입니다. POSIX에서는 관리 루트·프로필 루트와 metadata 파일의 현재 사용자 소유권 및 private 권한을 확인합니다. Windows ACL은 Node의 mode만으로 보장되지 않으므로 사용자 전용 OS 디렉터리에 배치해야 합니다.

서로 협력하는 동일 사용자 프로세스와 로컬 파일시스템을 전제로 합니다. 같은 OS 사용자 권한의 악성 프로세스가 검사 직후 경로를 바꾸는 경쟁, 네트워크 FS의 rename 의미, OS keychain 전체 격리, 전원 장애 시 directory entry 내구성까지 보장하는 sandbox는 아닙니다. 호스트 지문은 hostname/platform/user-home 기반이므로 이동/호스트명 변경 시 자동 채택하지 않습니다.

프로세스가 비정상 종료해 잠금 또는 새 홈/표식만 남으면 자동 삭제·재채택하지 않고 실패합니다. 코디네이터는 해당 프로세스 **인스턴스**의 종료와 task 소유권을 확인하고 현재 metadata/native 홈을 보존한 뒤 별도로 복구해야 합니다. 라이브러리에는 delete, logout, purchase, 자동 stale-lock 회수 API가 없습니다.

## 자체 검증과 인계

기준 커밋: `093edc8875017ca1a8bba299b9dea9600a7d78a4`. 작업: `task_460ee6332052`, branch `ju0o/uah-accounts-20261127`. 변경 파일은 `runtime/accounts.ts`, `evals/accounts.test.ts`, 이 문서 세 개입니다. 공통 coordinator 소유권 파일은 보존했고 작업별 기록은 Git worktree 관리 디렉터리의 `codex-worktree-ownership.json`에 둡니다.

| 실행한 검증 | 결과 |
| --- | --- |
| `npm ci --ignore-scripts` | 할당된 checkout에 dev dependencies 3개 설치. package 파일 변경 없음 |
| 최초 `tsc` | **FAIL**: nullable `Stats` 좁히기, `Readonly<AccountManager>` 반환 타입 두 오류. 오류를 수정했고 성공으로 숨기지 않음 |
| 수정 후 `node node_modules/typescript/bin/tsc -p tsconfig.json` | **PASS** |
| `node --test --test-concurrency=1 dist/evals/accounts.test.js` | 호환성 보강 전 **21/21 PASS**. 마지막 추가 검사는 아래 최종 전체 실행에 포함 |
| 최종 `npm test` | **92/92 PASS**, 실패/건너뜀 0, 17.125초. 기존 70개 + 계정 검사 22개. TypeScript와 Windows native containment host 로컬 빌드 포함 |
| 원본 회귀/금지 파일 `git diff --name-only <base> -- ...` | 출력 없음. 기존 70개 테스트와 cli/store/package 파일 그대로 |
| 실제 Provider 인증/모델/API/WSL 실행 | **NOT_TESTED**. check 응답은 합성 fixture이며 실제 모델 호출·로그인·remote 쓰기 0회 |

새 검사는 실제 독립 Node 프로세스 3개의 동시 Registry 쓰기와 별도 비잠금 JSON reader, 중복 등록, stale lock 보존, 계정별 홈/환경, 깊은 불변성, 프로젝트/역할 우선순위, 만료/quota 차단, 모델·세션 고정, 지문 redaction, 늦은 인증 관측 fencing, symlink/junction/hardlink 및 host/schema tamper 거절을 확인합니다. Windows/POSIX **경로 계산**은 두 형식 모두 검사했지만 POSIX 실제 파일 권한/OS 실행은 이 작업에서 수행하지 않았습니다.

최종 원본 로그는 할당 checkout의 [`.qa/accounts-final-compatibility-test.txt`](../../.qa/accounts-final-compatibility-test.txt)입니다. 앞선 전체 91개 통과 로그 [`.qa/accounts-final-test.txt`](../../.qa/accounts-final-test.txt)도 유지했습니다. 두 로그는 ignored 로컬 인계 자료이며 이 세 파일 커밋에는 들어가지 않습니다. 최종 추가 검사는 native Codex cache alias 허용, Linux PATH 보존, OpenCode 인증 디렉터리 junction 차단입니다.

자체 검증에서 생성한 임시 계정 홈은 각 test의 소유 경로 정리로 반환했고 자식 writer는 모두 close/exit를 기다렸습니다. 실제 자격 증명은 시험에 사용하지 않았습니다. 빌드 결과·설치한 로컬 node_modules·검토 중 checkout은 코디네이터 통합용으로 보존합니다. 이전 Cleanup BLOCKED 자료를 재삭제하지 않았습니다. 프로세스 정리 **DONE**, checkout 정리 **보존/코디네이터 담당**입니다.

남은 작업은 코디네이터의 CLI/Store/실행기 연결, Linux 사용자 `uah`에서 native 버전·권한·로그인 확인, 실제 계정 격리/사용량 확인, 독립 검토 및 별도 적용 승인입니다. 이 문서의 PASS는 자체 모듈/회귀 검사이며 실제 인증·실사용 승인으로 해석하지 않습니다.
