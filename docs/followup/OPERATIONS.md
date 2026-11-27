# 격리 설치·재현·복구

검토용 빌드다. 기존 Orca를 계속 사용한다. 전역 설치·서비스·스케줄러·Actions 등록은 필요하지 않다.

Windows 준비물: Node >=22.22, Git, 저장소 devDependencies, 기존 설치 .NET 9 SDK. .NET은 Job host 로컬 컴파일용이며 외부 NuGet 패키지가 없다. 현재 PC에는 SDK 9.0.321/runtime 9.0.23이 있었다. 다른 OS에서는 core 코드는 빌드되지만 Windows Job 검사는 skip되므로 전체 플랫폼 PASS가 아니다.

```powershell
Set-Location F:\Universal-Agent-Harness
npm ci
npm test
$env:UAH_STATE = 'F:\Universal-Agent-Harness\.harness\review-only'
node dist/runtime/cli.js demo
node dist/runtime/cli.js status
node dist/runtime/cli.js decisions
```

`npm ci`는 저장소 의존성만 설치한다. 현재 작업에서는 기존 로컬 의존성을 사용했다. 위 `demo`는 synthetic mock 작업이며 실제 프로젝트를 변경하지 않는다. `UAH_STATE`는 해당 shell에만 설정하고 공유 네트워크 경로에 두지 않는다. 세부 기존 명령은 [기준 운영 문서](../OPERATIONS.md)를 참고한다.

실제 OpenCode 시험 스크립트는 `evals/opencode-live.ts`, `opencode-task.ts`, `opencode-relay.ts`다. 일반 테스트 명령은 실제 모델 API를 호출하지 않는다. live/task는 discovery 후 실행하는 단일 예제이며 relay는 별도 격리 폴더를 만든다. 현재 무료 quota 실패가 확인되어 자동 반복하지 않았다. 원인이 해결되고 시험 조건을 다시 확인한 뒤에만 실행한다. 과거 성공 파일을 새 실행의 PASS로 간주하지 않는다. Codex/Claude 운영 실행 경로는 아직 활성화하지 않았다.

Controller 중단은 Ctrl+C로 새 배정을 멈추고 현재 실행을 정리한다. Windows 실험 경로에서는 owner 강제 종료도 별도 Job host가 감지한다. 증명 파일이 남아 있는 경우 다음 순서로 복구한다:

```powershell
node dist/runtime/cli.js recover
node dist/runtime/cli.js recover-jobs <해당-실행-control-root의-jobs-경로>
node dist/runtime/cli.js cleanup <작업-ID>
node dist/runtime/cli.js status
```

`recover-jobs`는 알려진 소유 marker와 완료 증명만 처리한다. 숫자 PID로 임의 프로세스를 죽이지 않는다. 증명이 없거나 소유 자원이 남아 있으면 cleanup이 거절된다. SQLite tasks/resources 행을 수동 삭제하거나 잠금을 강제로 지워 다음 작업을 시작하지 않는다. 미커밋/미발행 worktree와 검토 로그는 보존한다.

GitHub writes는 기본 false다. 권한이 있는 계정이라는 이유로 테스트 allowlist를 채우지 않는다. 실제로 승인된 repo/board에 대해서만 별도의 테스트 설정을 준비해야 한다. 이번에는 쓰기 호출을 하지 않았다. unresolved outbox creation은 운영자가 원격 marker·실제 Issue/PR을 확인한 뒤 조정해야 한다.

Orca 복구: 이번 하네스는 기존 운영에 적용되지 않았으므로 되돌릴 Orca 변경이 없다. 시험 CLI를 종료하고 해당 shell의 UAH_STATE만 제거하면 된다. 검토 ZIP/브랜치/증거는 보존한다. 기준 소스가 필요하면 ZIP의 source/를 새 빈 디렉터리에 풀어 확인한다. 작업 중인 checkout에 reset/clean을 하지 않는다.
