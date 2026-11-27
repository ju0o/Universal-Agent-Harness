# 격리 설치·사용·복구

운영 환경 적용 지침이 아닌 독립 검토용 안내입니다. Node 22.22 이상, Windows 실제 Worker에는 .NET SDK가 필요합니다. 저장소 내부에서만 `npm ci --ignore-scripts --no-audit --no-fund`, `npm test`로 준비합니다. 전역 설치나 서비스 등록은 없습니다. 브라우저 실험은 MainPC의 기존 Playwright/Chromium을 썼으며 일반 런타임 의존성으로 추가하지 않았습니다.

## 찾아보기

```powershell
$env:UAH_STATE = 'F:\Universal-Agent-Harness\.qa\github-live'
node dist/runtime/cli.js projects
node dist/runtime/cli.js workers alpha
node dist/runtime/cli.js tree alpha
node dist/runtime/cli.js session claude
node dist/runtime/cli.js logs a
node dist/runtime/cli.js decisions
node dist/runtime/cli.js board alpha
# workers의 id를 넣어 해당 실행의 최근 출력 확인
node dist/runtime/cli.js worker-logs <execution-id> 20
```

UAH_STATE는 현재 셸의 테스트 상태 경로입니다. 시스템 환경변수로 저장하지 마십시오. `board`는 URL을 반환하며 브라우저 포커스를 바꾸지 않습니다. `tree`는 Controller→task→execution 관계이고 relay 이전 실행은 previousId입니다. Provider가 내부에서 만든 자식 에이전트 목록을 완전히 수집하는 기능은 아닙니다.

## 실제 격리 실행

`run`/`demo`는 mock입니다. 실제 Claude는 `node dist/runtime/cli.js run-isolated <config.json>`으로 실행합니다. config는 로컬에서 직접 지정한 다음 구조이며 토큰 값 자체를 넣지 않습니다.

```json
{
  "mode": "isolated-test",
  "credentialFile": "<기존 유효 Claude 구독 credential 파일 경로>",
  "controlRoot": "<모든 편집 workspace 밖의 테스트 제어 디렉터리>",
  "workspaces": {"test-project": "<등록한 격리 프로젝트 절대경로>"},
  "verifiers": {"test-project": "<모든 workspace 밖의 신뢰된 Node 검사 파일>"},
  "slots": 1
}
```

이미 유효한 구독 인증만 읽어 자식 환경에 전달합니다. 만료 임박 시 거절하며 로그인·refresh·자동 결제하지 않습니다. credential 파일을 작업공간에 복사하지 마십시오. verifier는 작업공간 경로를 argv[2]로 받습니다. Evaluator/Finish에는 verifier가 필수입니다. 기본 공통 규칙과 해당 역할 context만 로딩합니다. `github`를 추가할 때는 승인 repo/project allowlist와 해당 task의 binding을 명시해야 합니다.

실제 fixture 이력은 `evals/claude-live-relay.mjs`와 `evals/cli-live-smoke.mjs`에 있습니다. 원격 생성/게시 스크립트는 MainPC의 승인 영수증을 요구하는 시험용이며 새 사용자에게 자동 실행되는 설치 절차가 아닙니다. 같은 증거를 덮어쓰거나 승인 수량을 넘길 수 있으므로 과거 명령을 무작정 재실행하지 마십시오.

## 중단·회수

- `pause <task>` / `resume <task>` 및 `project-pause` / `project-resume`는 작업 배정 제어입니다. Provider 세션 resume가 아닙니다.
- Ctrl+C는 새 배정을 멈추고 현재 Worker를 정리합니다. `cancel <task>`는 해당 작업 제어만 바꿉니다.
- 비정상 종료 뒤 `recover`, `recover-jobs <control-root>`, `cleanup <task>`를 순서대로 검토합니다. 소유 마커·Job 종료 증거가 불충분하면 작업을 격리하고 자동 완료하지 않습니다.
- `.qa`의 미커밋 fixture·DB·진단 자료는 검토를 위해 보존합니다. 개인 전역 설정을 테스트 홈으로 재사용하지 않습니다. 숫자 PID만 보고 kill하지 않습니다.
- 기존 BLOCKED 3파일은 그대로 둡니다. 저장소/보드/Issue/PR도 검토용으로 보존하며 삭제·병합하지 않습니다.

Orca는 제거하거나 하네스로 전환하지 않았습니다. 따라서 복귀를 위한 재설치가 필요하지 않습니다. 테스트 CLI가 남아 있으면 소유 Worker만 위 절차로 종료하고 기존 Orca 작업 흐름을 계속 사용합니다. 이번에 발견한 Codex 설정 해시 차이는 원인이 확정되지 않았으므로 과거 파일로 덮어쓰지 않습니다.
