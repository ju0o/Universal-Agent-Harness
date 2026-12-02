# Harness Manager — V0.12.3 Native User-Project Execution

기준 V0.12.2 코드 `fe2d579`, provenance `71ca0dd`. V0.12.2를 Live 완료로 보지 않고, 기존 테스트 전용 `profile-executor`(POSIX + synthetic workspace)와 별도로 **실제 사용자 프로젝트용 Native Executor**를 기존 Controller/Worker/Store/Workflow/Handoff 계약에 연결했다. 새 엔진, 자체 터미널, SSH, 상시 감시 프로그램은 만들지 않았다.

## 1. 근본 문제와 해결

- 기존 `executeProfileTask`: POSIX 전용 + `.uah-test-workspace.json` synthetic marker + 고정 verifier 필수 → 일반 프로젝트 실행 불가.
- V0.12.3 `runtime/native-executor.ts`:
  - Windows/macOS/Linux에서 동작하며 **synthetic marker를 요구하지 않는다**. 대신 marker가 있는 테스트 workspace는 명시적으로 거부해 테스트 계약과 실사용 계약을 섞지 않는다.
  - 선택한 Workspace의 실제 경로에서만 실행하고, control state와 workspace가 겹치면 거부한다.
  - 기존 `runManaged`(Windows `UahJob.exe`, POSIX supervisor)로 프로세스 트리·timeout·exit proof·소유 리소스를 기록한다. `resources`/`receipt.json`으로 실행 범위와 프로세스를 남긴다.
- 기존 `profile-executor`와 `start`/`run-isolated`는 그대로 보존한다.

## 2. 역할별 실행 계약

- Task에 `plan`(JSON) 컬럼을 추가: `{roles:{planner|builder|evaluator|finish:{provider,account,model}},allowUnattended,timeoutMs}`.
- 각 역할 실행 시 `plan` → 실행 config `roles` → task 기본 provider 순으로 선택한다. Controller의 역할 전이(planner→builder→evaluator→finish)는 그대로이며, 같은 task가 역할별로 다른 CLI를 호출할 수 있다.
- Provider: `claude`, `codex`, `opencode` (mock은 native에서 거부).
  - Codex: `exec --json --sandbox workspace-write|read-only -c approval_policy="never"`, 기존 인증/설정 사용.
  - Claude: `-p --output-format stream-json --json-schema`, 기본 `acceptEdits` + 역할별 도구 제한. 완전 무인은 사용자가 `allowUnattended`를 켜야 하며 `--dangerously-skip-permissions`가 추가된다.
  - OpenCode: `run --format json --dir <project> [--model] [--session]`, 기존 설정 사용.
- Account:
  - 기본 `기존 인증 상속` — 사용자의 현재 CLI 로그인/환경을 그대로 사용한다.
  - 등록된 계정 프로필 선택 시 기존 `AccountManager.bindExecution/executionEnvironment`로 해당 profile home을 사용한다(가능한 환경). 프로필이 없으면 상속이 기본이다.
- Model은 선택 사항(비우면 CLI 기본값). timeout은 30–300초로 제한한다.

## 3. Manager 연결

- `run-native <config.json>` CLI 명령을 추가했다. `mode:'native'`, `workspaces`, `controlRoot`, `roles`, `allowUnattended`, `timeoutMs`를 검증한다.
- Bridge: `orchestrationNativeCheck`(실행 파일·계정 프로필 조회, 시작 안 함), `orchestrationNativePlan`(실제 workspace 기준 config 파일만 작성), `orchestrationStartNative`(project 연결 → task-add → `run-native` 비동기 job).
- UI: 프로젝트 선택 → 목표 입력 → **역할별 Provider/Account/Model** → `실행 계획 확인`(실행 안 함) → `실제 Worker 실행`(사용량 발생 확인 대화상자). Mock/기존 run은 접힌 영역에 보존.
- 진행은 기존 `orchestrationJob` polling, 결과·Handoff·중지/재개/취소는 기존 Controller/Store 경로를 쓴다.

## 4. 검증 (AI 사용량 소비 없음)

| 확인 | 결과 |
|---|---|
| `runtime npm test` | 177 pass / 0 fail / 35 platform skip (1차 flaky 1건은 재실행에서 통과) |
| `native.test.ts` | 5/5 — 역할 override, 실제 경로 검증(marker 거부), provider 인자, 실행 파일 탐지, digest |
| `manager npm test` | 195/195 |
| `--tasks-test` | 11단계 pass — 기존 mock/isolated 회귀 + **실제 workspace native plan 파일 생성, AI 미실행** |
| `run-native` empty-queue smoke | exit 0, task 없음 → provider 미호출 |
| 실제 사용자 자원 | SSH/인증/Registry 미변경, 유료 모델 호출 없음 |

## 5. 사용자가 직접 하는 최종 검증

실제 AI 사용량을 소비하는 검증은 사용자가 실행한다.

1. Portable 실행 → Harness 로컬 환경 선택 → Workspace 프로젝트 선택 → Tasks.
2. Orchestration 영역에서 프로젝트 연결, 목표 입력, 역할별 Provider/Account/Model 지정.
3. `실행 계획 확인`으로 config 경로와 역할을 확인.
4. `실제 Worker 실행` → 확인 대화상자 승인.
5. Worker/결정/delivery/Handoff 화면에서 실제 세션·결과를 확인. 필요 시 pause/resume/cancel.

## 6. 남은 제약 / NOT_TESTED

- 이 빌드에서 실제 Claude/Codex/OpenCode 모델 호출 성공은 NOT_TESTED(비용/사용량). 위 사용자 절차로 확인해야 한다.
- Claude의 Bash 권한은 기본 안전 모드에서 프롬프트될 수 있다. 완전 무인은 `allowUnattended`(위험) 선택 시에만 동작한다.
- Windows에서 등록 계정 프로필의 home 경로가 POSIX 관리 경로면 사용할 수 없다(상속 모드 사용). WSL/tmux 사람 대상 연결, 세션 재개는 NOT_TESTED.
- 병합·공개·V1.0 없음. 이전 Portable은 보존한다.

## 7. 코드·Portable 대응

Portable `manager/release/Harness-Manager-0.12.3-portable.exe` (215,908,341 bytes, SHA-256 `74CAA5190A801E1B10B5A0F44B7FF236E27A1B429FF716728ADADC99BF3817E0`), `--smoke-gui` 종료 코드 0. 코드 커밋 `23ebe4da89f14e6e9789351c9826da1930808bdd`. 0.12.2 이하 Portable은 보존한다.
