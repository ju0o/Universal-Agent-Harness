# Harness Manager — V0.12.2 Live Orchestration Completion

기준 V0.12.1 코드 `d0be093`, provenance `0b0e068`. 기존 기능을 유지하고 Orchestration GUI를 **비동기 실행**과 **기존 isolated live 계약 연결**로 보완했다. 새 엔진, 새 실행기, 유료 모델 호출은 추가하지 않았다.

## 1. V0.12.1에서 바뀐 점

- **비동기 실행**: `실행 시작`이 `task`를 만든 뒤 `run`을 기다리지 않고 즉시 `{ taskId, jobId }`를 반환한다. GUI는 `orchestrationJob(jobId)`를 1.2초 간격으로 조회해 종료 코드·stdout/stderr tail을 표시하고, 종료 후 엔진 상태를 새로고침한다. 긴 작업에서 화면이 멈추지 않는다.
- **프로젝트별 state 분리**: bridge가 `stateRoot/projects/<project>`를 만들어 `run`이 선택한 프로젝트의 큐만 소진한다. 여러 Workspace 프로젝트가 서로의 task를 가져가지 않는다.
- **프로젝트 범위 쿼리**: decisions/delivery/control/decide가 `project`를 받는다. 여러 프로젝트가 섞인 state에서도 현재 Task의 프로젝트만 조회·제어한다.
- **Live 계약 연결(경로만)**: `orchestrationLiveCheck()`가 POSIX/WSL/사유를, `orchestrationStartLive(project, configPath)`가 **기존** `start <config>`를 검증 후 비동기 실행한다. config는 `mode:'new-cli-test'`, `workspaces`, `controlRoot`가 있어야 하며, Windows Manager에서는 `live-requires-posix-manager`로 명시 거부한다. `orchestrationLiveConfigTemplate()`은 참고용 골격만 반환하고 파일을 쓰지 않는다.
- **결정 구분**: 엔진 decision payload에 `isolated executor`가 있으면 `실행기 미연결 · AI 실행 안 됨`, 아니면 `사용자 승인 대기`로 구분 표시한다. 자동 승인은 없다.
- **UI 정리**: CLI 경로/State/JSON은 `고급 설정` 접힘으로 이동. 기본 화면은 프로젝트 연결 → 목표 → Provider → 실행 → 진행이다. Live는 별도 접힘에서 미지원 사유와 config 경로를 보여준다.

## 2. 실행 구조 (기존 엔진 그대로)

- CLI: `runtime/cli.ts` (`node:sqlite`). 경로 해석 우선순위 설정 > `UAH_ORCH_CLI` > 패키지 포함본 > 개발 저장소.
- 실행 주체: 시스템 `node` 또는 `ELECTRON_RUN_AS_NODE=1` Electron-as-node. 패키지 포함본(`resources/orchestration/…`) 사용.
- `run`은 provider별로: mock은 모델 호출 없이 완료(`done`), claude/codex/opencode는 human decision 게이트에서 멈춘다.
- live는 기존 `start`(ProfileRunConfig, synthetic workspace marker `.uah-test-workspace.json`, 고정 verifier) 계약을 그대로 쓴다. 이 GUI는 config를 생성·수정하지 않는다.

## 3. 제외/미지원 (지원으로 표시하지 않음)

- 역할별 Model/Account GUI override(기존 CLI `accounts` 프로필 유지), 임의 그래프 편집, config 자동 생성, Worker 로그 실시간 스트리밍, 상시 감시.
- Windows Manager의 live 실행 — 엔진 invariant상 POSIX 전용이므로 거부.
- SSH/원격 Devices 제외 유지. Maintenance 미검증 유형 조회 전용 유지.

## 4. 검증 (격리 환경, 유료 모델 호출 없음)

| 확인 | 결과 |
|---|---|
| `npm test` | 195/195 |
| `--tasks-test` | 10단계 pass — 비동기 job `exited` + mock `done`, engine task↔Task 연결, **Windows live 거부 사유 확인**, claude human 게이트 decide + cancel |
| `--workspace-test` / `--maintenance-test` | 회귀 유지 (10 / 4단계) |
| 실제 사용자 자원 | SSH/인증/Registry 미변경, Registry 읽기 전용. 유료 모델 호출 없음 |

## 5. 남은 제약 / NOT_TESTED

- **실제 claude/codex/opencode AI 실행은 이 빌드에서 NOT_TESTED**. Windows Manager는 live를 거부하고, `run`의 live provider는 human 게이트에서 멈춘다(비용 없음).
- POSIX Manager에서의 live `start` 성공·세션 재개는 기존 isolated 절차 검증이 필요하며 이번 Windows 산출물에서는 확인하지 않았다.
- 역할별 모델 선택, 그래프 편집, 로그 스트리밍 미지원.
- 병합·공개·V1.0은 별도 판단.

## 6. 코드·Portable 대응

Portable `manager/release/Harness-Manager-0.12.2-portable.exe` (215,906,031 bytes, SHA-256 `BE96A45F0EDACE825A79748DD60CE326BB30AE601EEF745BF267E36A1CA77BAE`), `--smoke-gui` 종료 코드 0. 패키지 `resources/orchestration`의 CLI `help` exit 0 확인. 코드 커밋 `fe2d5792e1466fde251bb49fc31392c551e8bd9f`. 이전 Portable(0.12.1 이하)은 보존한다.
