# Harness Manager — V0.13.2 Remaining Stabilization

기준 코드 `c5345d7`, provenance `f9a8816`. V0.13.1의 구현·검증 결과를 보존하고, 남은 AI Advisor Native 연동과 수명주기 검증만 보완했다. 새 엔진/터미널/SSH/상시 감시는 추가하지 않았다.

## 1. AI Advisor

- Claude 직접 실행은 기존 safe-mode/정책 검사 경로를 유지한다.
- **Codex 직접 분석** 추가: 기존 인증을 사용하는 `codex exec --json --sandbox read-only --ignore-user-config --ignore-rules`로 임시 디렉터리에서만 실행한다. 프로젝트/설정 파일을 수정하지 않는다.
- **Codex 다중 프로필**: 선택한 `CODEX_HOME`을 실행 환경에 그대로 전달하고, 경로는 존재·개행/길이 검증 후에만 사용한다. 다른 프로필로 자동 전환하지 않는다.
- **OpenCode 직접 분석** 추가: `opencode run --pure --agent advisor --format json`로 임시 디렉터리에서 실행한다. 전용 advisor agent 설정으로 write/edit/bash/webfetch/patch를 비활성화했고, 실제로 write 시도가 거부되고 파일이 생성되지 않음을 확인했다. 읽기 도구는 남을 수 있으나 수정·명령·네트워크 도구는 차단된다. `OPENCODE_PERMISSION` deny 환경은 승인 대기로 멈춰 사용하지 않는다.
- 실행 전 `--version`으로 CLI 자체를 확인하고, Provider/Model/AccountHome을 실제 인자/환경에 연결했다. Claude는 `--model`을 전달한다. 실패 시 기존 수동 프롬프트/가져오기 경로를 그대로 사용할 수 있다.
- Provider/Model 입력을 UI와 실행 인자에 연결했다. Account는 현재 `기존 인증 상속`만 사용하며, Advisor에서 등록 account profile을 선택하는 경로는 미구현이다.
- 분석 대상/전송 자료 미리보기/동의 체크는 기존 경로를 유지한다. 분석 결과는 기존 `parseAdvisorReport` 형식으로 변환해 저장하며, 승인·적용·복구는 기존 Improvement 경로를 그대로 쓴다.
- Adapter 단위 테스트(인자·JSONL 파싱) 2개 추가.
- **실제 모델 분석 결과(승인됨)**: Claude 성공(2 findings, usage actual), Codex는 `CODEX_HOME=~/.codex-team`에서 성공(0 findings, usage actual). 기본 `~/.codex`는 ChatGPT 사용량 한도로 실패해 기존 수동 경로를 유지한다. OpenCode는 `opencode/deepseek-v4.1-flash-free`로 성공(0 findings, usage actual). 세 Provider 모두 스키마 검증을 통과했다.
- 실제 분석 후 Diff/승인/적용/복구는 `--improvement-test`로 자동 검증했다(합성 파일, 모델 호출 없음).

## 2. 수명주기 및 Maintenance

- `--lifecycle-test` 신규: 저장된 running job을 재연결하고, 재연결이 외부 프로세스를 죽이지 않으며, 프로세스 종료 후 exited로 조정되는지 실제 격리 프로세스로 검증했다. 3/3 pass.
- `--lifecycle-restart-test` 추가: **서로 다른 두 Manager 프로세스**를 실제로 실행한다. 첫 프로세스가 외부 장기 프로세스/job을 남기고 종료 → 외부 프로세스 생존 확인 → 두 번째 Manager 프로세스가 재연결·종료 조정. 2/2 pass. 동일 프로세스 내 가상 job 테스트와 구분한다.
- Manager 종료는 job을 종료하지 않는다(`before-quit` kill 없음). 재실행 시 `jobs.json`/로그로 재연결한다.
- PID 재사용 방어: 상태 판정은 저장된 PID 생존만 사용하고, 소유권/정리는 기존 start-time+executable 검증을 통과한 경우만 수행한다.
- 상태 구분: `done→completed`, `cancelled→failed`, `waiting_human→unknown`, 진행 중→`started`로 Manager Task에 동기화한다.
- 선택 Task만 실행(`tasks:[id]`), 프로젝트당 중복 실행 거부, 다른 ready Task/보호 자원 보존은 V0.13.1 구현을 유지한다.
- **실제 Manager-연결 AI 실행(승인됨)**: 격리된 Manager Registry/state에서 Claude 4역할 task를 시작한 뒤 첫 Manager 프로세스를 종료했다. 외부 job은 계속 실행되어 완료됐고, 두 번째 Manager 프로세스가 재연결해 `exited`로 조정하고 Manager Task를 `completed` + finish Handoff로 동기화했다. 결과 파일 `src/multiply.js`, `test/multiply.test.js`, `node --test` 6 pass. job `a5ff3e9e…`, task `task-e40ca5ff…`, Manager Task `orch-f9f950fa-c28`.

## 3. UI/UX 및 성능 실측

| 항목 | 측정값 | 비고 |
|---|---|---|
| 압축 해제된 앱 첫 화면 | ready-to-show 443ms, FCP 544ms | 실제 창 표시(`--startup-measure`), unpacked |
| Portable 첫 화면 표시 | 18,733ms | 실제 창 제목 표시까지, 압축 해제 포함 |
| Portable `--smoke-gui` | 23,752ms (V0.13.1 기준) | 헤드리스 smoke |
| Idle 10초 (V0.13.1 기준선) | CPU 0.08초, WS 328.3MB, 4 프로세스 | 측정 후 잔류 0 |
| Local AI 번역 전후 RAM | NOT_TESTED | 이 환경에 모델이 설치되어 있지 않음(설치 후 검증 항목) |
| Windows CLI | node 22.22.2, git 2.55.0, gh 2.92.0, codex 0.172.0, claude 2.1.332, opencode 1.19.6 | `doctor` |
| WSL/tmux | UAH-Ubuntu-24.04, tmux 3.4 | 실제 새 세션 `uah-hm-closeout-…`을 열어 pane cwd가 `/home/uah/src/…`임을 확인하고 해당 세션만 종료. 기존 세션 없음 확인 |
| Local AI | 설치 13.3초, 번역 성공(한국어+코드 보존), 피크 RAM 660.6MB, dispose 파일 잠금 해제, 제거 후 디렉터리 없음 | 격리 userData에서 검증 후 모델 제거. 실제 사용자 모델은 미설치 상태 유지 |

- 내부 JSON/CLI/State는 고급 접힘 영역 유지. 오류/부분 결과 표시는 V0.13.1 수정 유지.
- 첫 화면은 unpacked 443ms/FCP 544ms, Portable 18,733ms로 실측했다. Local AI RAM과 WSL 실제 실행은 검증하지 않았으므로 최적화 완료로 주장하지 않는다.

## 4. 검증

| 항목 | 결과 |
|---|---|
| manager `npm test` | 202/202 |
| runtime tests | 178 pass / 0 fail / 35 platform skip |
| `--lifecycle-test` | 3/3 pass (재연결, 외부 프로세스 보존, 종료 조정) |
| `--lifecycle-restart-test` | 2/2 pass (실제 두 Manager 프로세스) |
| `--improvement-test` | 11단계 pass (승인 전 적용 차단, 적용/백업/복구, 승인 무효화) |
| 실제 Advisor 분석 | Claude/Codex(team CODEX_HOME)/OpenCode 성공, 스키마 검증 통과 |
| OpenCode 권한 경계 | advisor agent로 write/edit/bash/webfetch/patch 비활성, write 시도 거부·파일 미생성 확인 |
| 실제 Manager-연결 Native | Claude 4역할 완료, Manager 종료 후 지속, 재실행 재연결, Task completed+Handoff, `node --test` 6 pass |
| Maintenance 연결 | 완료 Manager Task `orch-f9f950fa-c28`이 preview `registeredTaskIds`에 포함, release 후 정리 후보 0 |
| Local AI | 설치/한국어 번역/코드 보존/피크 RAM 660.6MB/dispose 해제/제거 확인(격리 userData, 모델 제거) |
| WSL/tmux | 실제 새 tmux 세션 pane cwd `/home/uah/src/…` 확인 후 해당 세션만 종료 |
| `--tasks-test` | 12단계 pass |
| `--workspace-test` / `--maintenance-test` | 10 / 4단계 pass |

## 5. 남은 실제 사용자 검증 목록 (단일 목록)

1. 실제 사용자 하네스 파일에 실제 Advisor 결과를 연결해 Diff→승인→적용→복구 GUI 흐름 1회(실제 분석과 적용/복구 자동 검증은 완료, 실제 파일 적용은 사용자 선택 필요).
2. Portable 첫 화면을 사용자 체감 기준으로 재확인(측정값: unpacked 443ms/FCP 544ms, Portable 18.7s).

## 6. 최소 AI 통합 검증 계획 (승인 후 실행 완료)

- Advisor Claude 1회, Codex 1회(사용 가능한 `CODEX_HOME`), OpenCode 1회.
- Manager-연결 Claude Native 1 task(4역할) + Manager 종료/재실행 재연결 + Handoff 동기화.
- 추가 모델 호출 없이 lifecycle/improvement/UI 회귀.
## 7. Dogfooding UX update (V0.13.2)

- Registry 루트를 설정/WS_ROOT가 없을 때 ws CLI 설치 위치와 상위 폴더에서 자동 감지한다(예: F:\\Development\\Tools\\ws\\ws.py → F:\\Development). 실제 Registry/projects.json이 있는 경로만 채택하며 UI에 자동 감지로 표시한다.
- Workspace의 긴 설명문을 접힘 영역으로 이동하고, 상세 메타데이터(counts/origin/계획 경로/Registry 기록)와 WSL/Task 실행을 고급 영역으로 정리했다. 기본 화면은 경로·상태·실행 버튼·Git 결과 중심이다.
- 컨텍스트 파일 안내: Claude Code는 CLAUDE.md, Codex/OpenCode는 AGENTS.md 규칙을 주로 사용한다. 이 저장소 루트와 사용자 홈의 파일은 Harness Inspector/스캔에서 확인한다.

## 8. Portable

manager/release/Harness-Manager-0.13.2-portable.exe (215,915,037 bytes, SHA-256 307290CEF21270260A5E06ABE862246A9693F4A91943BC14931A3BB3202ED541), --smoke-gui exit 0. 코드 커밋 2653ae2c9bccc1393edbd9554e3ccbda022e9733. 이전 Portable은 보존한다.

일상 사용용 unpacked: manager/release/Harness-Manager-0.13.2-unpacked-win-x64.zip (381,132,207 bytes, SHA-256 DD266395215C620FD7660B01C7383B89285743CD91438A46CDC5BFEE8680F738). 압축 해제 후 Harness Manager.exe를 직접 실행한다. Portable과 달리 매 실행 압축 해제가 없어 첫 화면이 빠르다.

