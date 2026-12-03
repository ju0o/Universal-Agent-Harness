# Harness Manager — V0.13.0 Master Stabilization (Stabilized Beta)

기준 V0.12.3 코드 `23ebe4d`, provenance `0ea88a3`. 기능 추가만으로 완료를 판정하지 않고, 실제 제품 흐름의 결함을 수정하고 실제 Claude 실행으로 Native Orchestration을 검증했다. 병합·공개·V1.0은 하지 않는다.

## ST-00 현황 분류

| 영역 | 판정 | 근거 |
|---|---|---|
| Harness Inspector / Improvement | 구현 완료·자동 검증 | `npm test`, `--inspector-test`, `--improvement-test` |
| AI Advisor | 부분 구현 | Claude 직접 실행 경로 존재, Codex/OpenCode는 수동. 실제 모델 E2E는 미검증 |
| Experience Loop | 부분 구현 → 보완 | 완료 Task 결과/Handoff를 분석 입력에 포함하도록 수정. 모델 학습으로 표현하지 않음 |
| Local AI 번역 | 구현 완료·자동 검증 | 설치/캐시/자기검증/코드 보존 테스트. 실제 모델 다운로드 smoke 존재 |
| Workspace | 결함 수정 | WSL tmux cwd, spawn 오류, UNC, 중복 경로, summary 키, CRLF, 폴더 열기 guard 수정 |
| Tasks | 결함 수정 | 시작 시각, 실행/연결 실패 구분, liveState unknown, verified 소유권 |
| Native Orchestration | **실제 검증 완료(Claude)** | 실제 프로젝트에서 planner→builder→evaluator→finish, 실제 `node --test` 종료 코드 0 |
| Maintenance | 결함 수정 | temp root 충돌, symlink 순회, kill 재검증, lock touch, O(n²) 제거, journal 부분결과, UI 확인 |
| SSH/원격 | 제외 유지 | UI·실행 경로 미노출, 기존 자산 보존 |
| POSIX/WSL 실행 | 부분/미검증 | 코드 경로만 보완, 실제 WSL·macOS·Linux 실행은 NOT_TESTED |

## ST-01 Harness & AI Advisor

- Advisor 직접 실행은 Claude만 지원하며 Codex/OpenCode는 복사/수동 가져오기임을 UI에 명시(기존 동작 유지, 과장 없음).
- Improvement 적용 전 최신 파일 텍스트를 정확히 비교하도록 수정(트림 기반 dead guard 제거). 복구는 현재 해시를 함께 전달해 동시 변경을 거부.
- Experience Loop는 이제 선택한 Memory/메모 + **완료 Task의 result/handoff**를 함께 정적 분석한다. 실제 모델 학습으로 표현하지 않는다.
- Local AI: dispose를 await해 Windows 파일 잠금 재설치/삭제 실패를 줄이고, 다운로드에 10분 timeout을 추가했으며, 설치 파일 존재·크기 재검증과 inline sentinel 유실 시 명시적 오류를 추가했다.
- 테스트 격리: fixture 실행 시 userData를 자동 격리해 실제 사용자 프로필/번역 설정을 덮어쓰지 않도록 수정.

## ST-02 Workspace & Tasks

- Registry lock: 60초 stale(ws.py와 동일), 고유 token 소유 확인 release, `touch()` 추가. 이전 소유자가 새 lock을 삭제하는 lost-update 경로 수정.
- WSL tmux: Windows 경로를 POSIX 경로로 변환하고 WSL 내부에서 디렉터리를 검증. `wsl.exe` spawn 실패는 성공으로 보고하지 않음.
- Git: WSL 내부 경로(`/home/...`)는 host `existsSync`로 선판정하지 않고 `wsl git`으로 검사. UNC(`\\wsl$\...`)는 Windows 경로로 보존하고 POSIX 내부로 오분류하지 않음.
- Registry write: 기존 CRLF/마지막 개행 스타일을 보존하고 `summary.protected_projects`를 CLI와 동일하게 기록.
- Project DTO: checkout/worktree 경로를 native로 정규화해 동일 저장소 중복 Git 검사를 제거.
- 폴더 열기: 실제 디렉터리만 허용(파일 실행 방지).
- Task: `started` 상태에도 시작 시각 기록, 프로세스 연결 실패 시 `started`로 올리지 않고 `unknown` 처리, liveState는 증거 불가 시 `unknown`, 소유권은 `verified === true`만 노출.

## ST-03 Native Orchestration

수정:
- 실제 사용자 프로젝트 실행(`run-native`)에서 synthetic marker를 요구하지 않고, marker workspace는 거부.
- 역할별 Provider/Account/Model을 Task `plan`과 실행 config에 고정.
- **독립 verifier**: Evaluator/Finish 전에 Controller가 `verifier` 명령을 직접 실행하고 종료 코드/artifact를 Handoff checks로 강제한다. AI 자기 보고와 분리.
- timeout 30초–30분(명시 설정), 기본 5분. `runManaged` 상한도 30분으로 확장.
- Job registry: 실행 중 job을 evict하지 않고 종료된 job만 정리. 종료 시 native task/config 파일 삭제 및 오래된 파일 정리. App 종료 시 실행 중 job child 종료.
- UI polling은 job이 사라지면 interval을 해제.
- 중복 실행은 기존 Controller lease로 차단되며, 두 번째 실행은 실패로 기록된다.

실제 E2E (사용자 승인, Claude Code, Windows):
- 작업 공간: `F:\Development\Projects\uah-add-native-test`
- task `task-native-add`, 역할별 provider `claude`, verifier `node --test`
- 결과: `done`, attempt 4, failures 0, decisions 0
- 생성 파일: `src/add.js`, `test/add.test.js`
- 직접 재실행: `node --test` → exit 0, tests 3, pass 3, fail 0
- 실제 프로세스 증거: 각 역할 `code 0, reason exit, allExited true, remaining 0`
- verifier 증거: evaluator/finish `node --test` code 0
- 모델 텔레메트리 비용 합계(기록값): 약 $1.02

## ST-04 Maintenance

- task temp root에 taskId SHA-256 접미사를 붙여 서로 다른 task의 temp 충돌/교차 삭제 방지.
- `dirSize`는 symlink를 따라가지 않고 깊이/항목 상한을 둔다.
- 프로세스 종료 직전 start time/executable/host를 재검증해 PID 재사용 TOCTOU를 축소.
- preview는 tasks/registry를 한 번만 읽고 active refs를 재사용(O(n²) 제거). 실행 중 lock touch.
- journal 실패 시 이미 수행된 결과를 숨기지 않고 `ok:true + warning`으로 부분 결과를 반환.
- UI는 선택 정리 전 확인 대화상자를 표시하고 부분 결과를 오류 경로에서도 보여준다.
- POSIX strict process 증거(`ps` start/executable)는 여전히 미구현 → POSIX 정리는 보존된다.

## ST-05 UI/UX & Performance

- Orchestration 엔진 JSON/tree/delivery는 접힌 고급 영역으로 이동. CLI/State/JSON도 기존 고급 접힘 유지.
- Maintenance 파괴 작업 확인, 부분 결과 표시.
- WSL 배포판 탐색을 30초 캐시해 시작/탭 전환 시 `reg.exe` 반복 호출 감소.
- 시작 시간/CPU/RAM/화면 전환의 정량 측정은 이번 빌드에서 NOT_TESTED.

## ST-06 Integration & Release

- `npm test` 199/199 (manager), runtime 177 pass/0 fail/35 platform skip.
- UI fixtures: tasks 11단계, workspace 10단계, maintenance 4단계 pass.
- 실제 Claude E2E 1회 성공(위 증거).
- Portable 0.13.0을 별도 빌드해 smoke 예정. 이전 Portable은 보존.

## 남은 결함 / 미지원 / 미검증

- Native job은 아직 `tasks.json` 소유권에 등록되지 않아 Maintenance에서 직접 회수되지 않는다. 앱 종료 시 child kill만 수행하며, UahJob/provider grandchild는 timeout/엔진 기록에 의존한다.
- POSIX strict cleanup, WSL 실제 실행, macOS/Linux Native, Codex/OpenCode 실제 E2E, Windows 등록 account profile, 세션 재개는 NOT_TESTED.
- Advisor Codex/OpenCode 직접 실행, Local AI 한국어 품질의 정량 평가, 대용량 문서 성능은 미검증.
- 대화형 로그 스트리밍, 상시 감시, SSH/원격 실행은 범위 제외.

## Portable

`manager/release/Harness-Manager-0.13.0-portable.exe` (215,906,483 bytes, SHA-256 `7EA26976340B2947E00455CC47900C3A61BFA350C40C787CD55E979ECEC80966`), `--smoke-gui` 종료 코드 0. 코드 커밋 `4b0a503a91b0094f8bad739a72584206a53b8d03`. 이전 Portable은 보존한다.
