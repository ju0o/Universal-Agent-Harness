# 설치, 사용, 적용 경계, 복구

전역 설치하지 않습니다. `npm ci --ignore-scripts --no-audit --no-fund`, `npm test`, `npm start -- help`로 시작합니다. Node 22.22+가 필요합니다. Windows의 npm shim은 shell 없이 실행되지 않으므로 doctor는 where.exe로 설치 위치를 찾고 OpenCode 패키지의 native exe를 직접 호출합니다. 찾지 못하면 실패를 보고하며 shell 또는 위험 옵션으로 전환하지 않습니다.

```powershell
$env:UAH_STATE = Join-Path (Get-Location) '.harness'
npm start -- project-add demo . 2 0
npm start -- task-add templates/task.json
npm start -- run
npm start -- status
npm start -- sessions demo
npm start -- logs demo-task-1
npm start -- decisions
```

`run`은 현재 준비된 작업을 소진하고 종료합니다. 상주 watcher가 아닙니다. 결정 입력 후 다시 `run`하면 이어집니다. `pause/resume/cancel <task>`는 제어 의도를 기록합니다. 실행 중 pause는 현재 역할이 끝난 다음 배정을 멈추며 cancel은 heartbeat 시 abort를 전달합니다. Ctrl+C/SIGTERM은 새 배정을 중지하고 현재 작업의 결과·정리를 기다립니다. 이 보장은 현재 mock/직접 워커 범위입니다.

`board <project>`는 등록된 URL만 출력하며 브라우저를 강제로 열지 않습니다. `github-sync <config>`와 `run <config>`는 policy.write=true 및 명시적 테스트 저장소/프로젝트 allowlist가 있어야 씁니다. Issue/PR 생성은 `GitHubOutbox.enqueue` 라이브러리 API에 있습니다. 실제 보드에는 이번 세션에서 적용하지 않았습니다. binding은 task ID → repo/project/content/Status field/options를 지정합니다. sync가 실패하면 독립 작업의 결과는 유지되고 outbox에서 재조회합니다. uncertain 생성은 사람이 원격 존재 여부를 확인하기 전 반복 생성하지 않습니다.

`run-ssh <config>`는 endpoint(host=user@host, workerPath=/absolute/worker.js)와 allowlist 배열을 받습니다. worker PC에는 같은 빌드와 Node를 별도로 준비해야 합니다. 키 설치·known_hosts 변경·서버 시작을 하지 않습니다. 현재 worker는 mock만 수락합니다. 실제 SSH, WSL, Ubuntu, macOS 실행은 미검증입니다.

복구 순서:

1. 같은 로컬 상태 디렉터리로 status/logs를 읽습니다. 중앙 DB를 여러 PC가 SMB/NFS로 직접 열지 않습니다.
2. `recover`는 만료 리스를 recovering으로 옮깁니다. 워커가 죽었다고 추정하지 않습니다.
3. resource ledger의 task/lease/identity를 대조합니다. 프로세스 트리의 실제 종료를 확인하지 못하면 그대로 보존합니다. 숫자 PID 재사용 가능성이 있으므로 저장된 PID만 종료하지 않습니다.
4. temp/worktree는 라이브러리의 소유권 검사로 정리합니다. dirty, ignored, 미푸시 커밋은 preserved로 남깁니다. 이번 버전에는 안전한 범용 Supervisor가 없으므로 자동 실환경 회수는 아직 사용할 수 없습니다.
5. 자원 조정 후 `cleanup <task>`가 다음 전이를 허용합니다. 실행 한도는 사람이 검토해야 하며 재개 명령이 예산을 올리지 않습니다.

Orca 복귀: 기존 Orca는 계속 유지되어 전환 작업이 없습니다. 이 CLI를 종료하고 기존 작업 방식을 그대로 사용하면 됩니다. `.harness/`는 검토할 상태·로그를 담으므로 필요 없다고 확인하기 전 삭제하지 않습니다. node_modules/dist는 이 저장소의 재생성 가능한 로컬 빌드 산출물입니다. 전역 정책·설정·서비스·보드를 되돌릴 변경은 만들지 않았습니다.

실제 적용은 별도 단계입니다. ChatGPT 독립 검토, Windows 프로세스 트리 containment, 세 CLI 인증·컨텍스트·재개 검증, 지정 테스트 보드 쓰기/미디어 확인 후 사용자가 범위를 승인해야 합니다. 이 문서는 그 승인을 대신하지 않습니다.
