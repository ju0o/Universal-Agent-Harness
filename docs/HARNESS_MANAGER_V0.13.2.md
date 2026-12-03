# Harness Manager — V0.13.2 Remaining Stabilization

기준 코드 `c5345d7`, provenance `f9a8816`. V0.13.1의 구현·검증 결과를 보존하고, 남은 AI Advisor Native 연동과 수명주기 검증만 보완했다. 새 엔진/터미널/SSH/상시 감시는 추가하지 않았다.

## 1. AI Advisor

- Claude 직접 실행은 기존 safe-mode/정책 검사 경로를 유지한다.
- **Codex 직접 분석** 추가: 기존 인증을 사용하는 `codex exec --json --sandbox read-only --ignore-user-config --ignore-rules`로 임시 디렉터리에서만 실행한다. 프로젝트/설정 파일을 수정하지 않는다.
- **Codex 다중 프로필**: 선택한 `CODEX_HOME`을 실행 환경에 그대로 전달하고, 경로는 존재·개행/길이 검증 후에만 사용한다. 다른 프로필로 자동 전환하지 않는다.
- **OpenCode 직접 분석** 추가: `opencode run --pure --format json` + `OPENCODE_PERMISSION={"*":"deny"}`로 임시 디렉터리에서 실행한다. 기존 인증을 사용하며 모델을 선택할 수 있다.
- 실행 전 `--version`으로 CLI 자체를 확인하고, Provider/Model/AccountHome을 실제 인자/환경에 연결했다. Claude는 `--model`을 전달한다. 실패 시 기존 수동 프롬프트/가져오기 경로를 그대로 사용할 수 있다.
- Provider/Model 입력을 UI와 실행 인자에 연결했다. Account는 현재 `기존 인증 상속`만 사용하며, Advisor에서 등록 account profile을 선택하는 경로는 미구현이다.
- 분석 대상/전송 자료 미리보기/동의 체크는 기존 경로를 유지한다. 분석 결과는 기존 `parseAdvisorReport` 형식으로 변환해 저장하며, 승인·적용·복구는 기존 Improvement 경로를 그대로 쓴다.
- Adapter 단위 테스트(인자·JSONL 파싱) 2개 추가. **Claude/Codex/OpenCode 실제 모델 분석 E2E는 이번 빌드에서 NOT_TESTED**다. 사용량 발생 검증은 아래 최소 계획의 별도 승인 후 수행한다.

## 2. 수명주기 및 Maintenance

- `--lifecycle-test` 신규: 저장된 running job을 재연결하고, 재연결이 외부 프로세스를 죽이지 않으며, 프로세스 종료 후 exited로 조정되는지 실제 격리 프로세스로 검증했다. 3/3 pass.
- `--lifecycle-restart-test` 추가: **서로 다른 두 Manager 프로세스**를 실제로 실행한다. 첫 프로세스가 외부 장기 프로세스/job을 남기고 종료 → 외부 프로세스 생존 확인 → 두 번째 Manager 프로세스가 재연결·종료 조정. 2/2 pass. 동일 프로세스 내 가상 job 테스트와 구분한다.
- Manager 종료는 job을 종료하지 않는다(`before-quit` kill 없음). 재실행 시 `jobs.json`/로그로 재연결한다.
- PID 재사용 방어: 상태 판정은 저장된 PID 생존만 사용하고, 소유권/정리는 기존 start-time+executable 검증을 통과한 경우만 수행한다.
- 상태 구분: `done→completed`, `cancelled→failed`, `waiting_human→unknown`, 진행 중→`started`로 Manager Task에 동기화한다.
- 선택 Task만 실행(`tasks:[id]`), 프로젝트당 중복 실행 거부, 다른 ready Task/보호 자원 보존은 V0.13.1 구현을 유지한다.
- 실제 Manager-연결 AI 실행과 재시작 후 완료 Handoff 동기화는 NOT_TESTED다(격리 lifecycle fixture로 job 계층만 검증).

## 3. UI/UX 및 성능 실측

| 항목 | 측정값 | 비고 |
|---|---|---|
| 압축 해제된 앱 첫 화면 | ready-to-show 443ms, FCP 544ms | 실제 창 표시(`--startup-measure`), unpacked |
| Portable 첫 화면 표시 | 18,733ms | 실제 창 제목 표시까지, 압축 해제 포함 |
| Portable `--smoke-gui` | 23,752ms (V0.13.1 기준) | 헤드리스 smoke |
| Idle 10초 (V0.13.1 기준선) | CPU 0.08초, WS 328.3MB, 4 프로세스 | 측정 후 잔류 0 |
| Local AI 번역 전후 RAM | NOT_TESTED | 이 환경에 모델이 설치되어 있지 않음(설치 후 검증 항목) |
| Windows CLI | node 22.22.2, git 2.55.0, gh 2.92.0, codex 0.172.0, claude 2.1.332, opencode 1.19.6 | `doctor` |
| WSL/tmux | UAH-Ubuntu-24.04, tmux 3.4 | systemd user session 경고 관측. 실제 WSL 프로젝트/tmux 실행은 NOT_TESTED |

- 내부 JSON/CLI/State는 고급 접힘 영역 유지. 오류/부분 결과 표시는 V0.13.1 수정 유지.
- 첫 화면 렌더, Local AI RAM, WSL 실제 실행은 측정/검증하지 않았으므로 최적화 완료로 주장하지 않는다.

## 4. 검증

| 항목 | 결과 |
|---|---|
| manager `npm test` | 201/201 |
| runtime tests | 178 pass / 0 fail / 35 platform skip |
| `--lifecycle-test` | 3/3 pass (재연결, 외부 프로세스 보존, 종료 조정) |
| `--tasks-test` | 12단계 pass |
| `--workspace-test` / `--maintenance-test` | 10 / 4단계 pass |
| V0.13.0 Claude Native E2E | 보존: `done`, 4 roles, `node --test` exit 0(3 pass) |

## 5. 남은 실제 사용자 검증 목록 (단일 목록)

1. Claude Advisor: 실제 하네스 파일 1~2개로 분석→제안→Diff→승인→적용→복구 1회. 예상 사용량 소액(기존 `--max-budget-usd 0.05` 상한).
2. Codex Advisor: 동일 소스로 1회. 기존 Codex 인증/모델 확인 필요.
3. OpenCode Advisor: 모델 지정 후 1회. 기존 인증/모델 확인 필요.
4. Manager-연결 Native Orchestration: 테스트 프로젝트에서 1회 실행 후 Manager Task·Handoff·Maintenance 연결 확인. V0.13.0 Claude 경로 재사용.
5. Manager 종료/재실행 중 실제 Agent 지속·재연결: 위 실행을 창 닫고 재실행해 확인.
6. Local AI 번역: 모델 설치 후 번역 전후 RAM과 해제 후 파일 잠금/메모리 확인.
7. WSL 프로젝트/tmux 실제 열기: UAH-Ubuntu-24.04에서 1회.
8. Portable 첫 화면 렌더 시간: 실제 창 표시 기준 1회.

## 6. Portable

manager/release/Harness-Manager-0.13.2-portable.exe (215,908,000 bytes, SHA-256 94C277CDC6A8E2E08EC51087A50C83A08470BE711267FAD300F77A79A7132506), --smoke-gui exit 0. 코드 커밋 b18cbb9b9fa1b3bdb278ad94b4f99668e495c65 이후의 V0.13.2 보완 커밋은 provenance에 기록한다. 이전 Portable은 보존한다.

일상 사용용 unpacked: manager/release/Harness-Manager-0.13.2-unpacked-win-x64.zip (381,130,784 bytes, SHA-256 BFF425869212E0B3DC0ACBD92865B10EAEEB72194DE42C63D666E3E15F148584). 압축 해제 후 Harness Manager.exe를 직접 실행한다. Portable과 달리 매 실행 압축 해제가 없어 첫 화면이 빠르다.
