# Harness Manager — V0.13.1 Final Core Stabilization

기준 코드 `4b0a503`, provenance `16fcbd1`. V0.13.0의 실제 Claude Native E2E 결과와 기존 안정화를 보존하고, 남은 핵심 연결(P0)과 수명주기를 보완했다. 신규 엔진/터미널/SSH/상시 감시는 추가하지 않았다.

## P0-01 AI Advisor

- Advisor 직접 분석은 기존 Claude 경로만 실제 실행을 허용하며, Codex/OpenCode는 기존 인증 계정을 쓰는 **수동 프롬프트/가져오기** 경로임을 UI에 계속 명시한다. 별도 API Key를 강제하지 않는다.
- 분석 전 대상 파일/Provider/Account/전송 자료 확인은 기존 preflight·마스킹·동의 게이트를 유지한다. 자동 적용·임의 도구 실행은 없다.
- Experience Loop는 완료 Task를 무조건 포함하지 않는다. 사용자가 `완료 Task 불러오기` 후 체크한 Task만 Memory/메모와 함께 분석한다. 다른 프로젝트의 완료 Task도 명시 선택 없이는 포함되지 않는다.
- 개선안 적용/복구는 기존 hash+backup 경로를 그대로 사용한다. V0.13.0에서 수정한 적용 전 원문 비교와 복구 hash 전달을 유지한다.
- Claude Advisor 실제 E2E는 이번 빌드에서 **NOT_TESTED**다(사용량 발생 검증은 별도 승인 필요). Codex/OpenCode 직접 분석은 미구현으로 남긴다.

## P0-02 Orchestration ↔ Tasks ↔ Maintenance

- Native 시작 시 Manager `tasks.json`에 Task를 만들고 `orchestrationTaskId`로 엔진 task를 연결한다. Manager Registry가 없는 직접 CLI 실행은 연결하지 않는다.
- Job 종료/재시작 reconciliation 시 엔진 `task-record`(task+handoffs+resources+workers)를 읽어 Manager Task의 상태·result·handoff·process 목록을 갱신한다. 새 실행 기록 DB는 만들지 않는다.
- 실행 중에는 기존 `linkProcessToTask`로 OS에서 확인된 Worker PID/시작시간/실행 파일을 소유권에 기록한다. 엔진이 이미 소유한 프로세스를 Manager가 임의 강제 종료하지 않는다.
- Manager Task가 `completed/failed`가 되면 기존 Task/Maintenance 흐름에서 후보를 조회할 수 있다. 엔진이 이미 release한 자원은 후보가 아니며, 남은 엔진 자원은 기존 `cleanup-inspect`/`cancel` 계약으로 다룬다.
- **실제 Manager-연결 Native 실행은 NOT_TESTED**다. V0.13.0의 실제 Claude E2E는 CLI `run-native` 경로였으며, 연결 코드는 mock fixture와 단위 수준에서만 검증했다.

## P0-03 실행 수명주기

- Manager 종료가 외부 Agent 작업을 임의 종료하지 않는다. V0.13.0의 `before-quit` job kill을 제거하고, job 메타데이터(`jobs.json`)·로그 파일을 state에 남긴다.
- Manager 재실행 시 `orchestrationJobs(project)`가 저장된 job을 읽어 running/exited를 재연결하고, 종료된 job은 엔진 기록과 동기화한다.
- project에 실행 중 job이 있으면 새 native 실행을 `job-already-running`으로 거부한다. 중복 Controller lease도 그대로 방어한다.
- 실행 대상은 `tasks:[engineTaskId]`로 고정해 같은 프로젝트의 다른 ready Task를 소진하지 않는다(신규 단위 테스트 포함).
- 실제 중지·취소는 기존 엔진 `pause/resume/cancel <task>`에만 전달한다. 앱 종료는 취소가 아니다.
- timeout은 30초–30분, 기본 5분. 세션 재개는 엔진 계약상 별도 검증이 필요해 여전히 NOT_TESTED다.

## P1-01 Provider/Native

- Claude 실제 성공 경로(V0.13.0 E2E)를 보존한다.
- Codex는 `codex exec` sandbox+기존 인증, OpenCode는 `opencode run`+기존 설정 경로를 유지한다. 실제 Codex/OpenCode E2E는 NOT_TESTED다.
- Windows Native 우선. WSL/tmux 실제 실행은 NOT_TESTED이며 경로 변환/오류 보고만 보완된 상태다.

## P1-02 UI/UX & 성능

- 4개 메인 메뉴 유지. Orchestration JSON/tree/delivery, CLI/State는 고급 접힘 영역.
- Experience Loop는 명시 선택 UI를 추가했고, Maintenance는 확인 대화상자와 부분 결과를 표시한다.
- WSL 배포판 탐색 30초 캐시.
- 성능 측정은 아래 "측정" 절에 실제 값만 기록하고, 측정하지 않은 항목은 NOT_TESTED로 남긴다.

## 검증

| 항목 | 결과 |
|---|---|
| manager `npm test` | 199/199 |
| runtime tests | 178 pass / 0 fail / 35 platform skip |
| native unit | 6/6 (역할 plan, verifier, 실행 파일, task scope) |
| `--tasks-test` | 12단계 pass (mock done, **job history persisted/reattachable**, native plan, Windows live 거부, decide/cancel) |
| `--workspace-test` / `--maintenance-test` | 10 / 4단계 pass |
| 실제 Claude E2E | V0.13.0 결과 보존: `done`, 4 roles, `node --test` exit 0(3 pass), verifier exit 0 |

## 측정 (Portable 기준, 실제 관측값)

| 항목 | 측정값 | 비고 |
|---|---|---|
| Portable `--smoke-gui` | 22.8초, exit 0 | 헤드리스 smoke(압축 해제 포함). 실제 첫 화면 렌더 시간은 NOT_TESTED |
| Idle 10초 | CPU 0.08초, Working Set 328.3MB | Manager 4개 프로세스 합계, `--idle-hold`, 측정 후 잔류 0 |
| Registry 64개 프로젝트 파싱 | 3ms | 파일 읽기 제외, `parseRegistry` |
| Orchestration engine `status` (1 task) | 159ms | `node cli.js status`, 프로세스 시작 포함 |
| Orchestration 실행 중 프로세스 | 역할당 provider 1개 (순차) | V0.13.0 Claude E2E `workers` 기록 기준. CLI/UahJob 포함 정밀 피크는 미측정 |
| Local AI 번역 전후 RAM | NOT_TESTED | 이번 빌드에서 모델 로드/번역 측정을 수행하지 않음 |
| Manager 종료 후 잔류 | idle 테스트 프로세스 0 | 외부 Agent 실행 중 종료 시 잔류는 P0-03 정책상 유지되며 수명주기 재연결 대상 |

## 남은 문제 / 미검증

- Advisor Claude 실제 분석→적용→복구 E2E, Codex/OpenCode 직접 분석: NOT_TESTED/미구현.
- Manager-연결 Native 실제 AI 실행, 세션 재개, POSIX/WSL/macOS/Linux 실제 실행, Codex/OpenCode 실제 E2E: NOT_TESTED.
- Native job과 엔진 resource의 Maintenance 후보 표시는 엔진 `task-record` 요약 수준이며, 엔진 자체 cleanup UI를 대체하지 않는다.
- Local AI 번역 전후 RAM, 환경 스캔 시간, Cold start/Idle CPU의 정량 측정은 아래 측정 절에 기록된 범위만 신뢰한다.
- SSH/원격 Devices/자체 터미널/상시 감시는 범위 제외. 병합·공개·V1.0 없음.

## Portable

`manager/release/Harness-Manager-0.13.1-portable.exe` (215,917,506 bytes, SHA-256 `93F6FCFFB665E9E44B5805BB47545A1F3540C2F323137EFBAF2331FD354A3218`), `--smoke-gui` exit 0. 코드 커밋 `c5345d7530352645861784248c39d68eac2ce3c3`. 이전 Portable은 보존한다.
