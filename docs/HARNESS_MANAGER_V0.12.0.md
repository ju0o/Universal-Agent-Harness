# Harness Manager — V0.12.0 Product Integration

기준 V0.11.2 코드 `69b57a7`, 문서 `b954ffc`. PR #35, Epic #27, Project 6, Master WBS 유지. 이번 릴리스는 제품 구조 통합이며 기존 기능을 유지한다.

## 1. 제품 구조 (4개 섹션)

메인 메뉴를 **Harness · Workspace · Tasks · Maintenance**로 고정했다. 기존 Compact UI/디자인을 유지하고, 중복 메뉴(별도 Projects 탭, 별도 실행환경 메뉴)를 통합했다.

- Harness: 기존 Inspector·Advisor·Improvement·Experience Loop와 무료 번역 유지. 하위 보기: 기능 / 탐색 범위 / 상태 / Advisor / 개선.
- Workspace: 기존 ws Registry/CLI 정본 기반 프로젝트 조회·검색·등록·경로·Git 상태.
- Tasks: 단일 Agent 작업 기본 + 선택적 Orchestration 영역.
- Maintenance: W4 유지(완료 Task 소유 자원 정리 후보·이력, 보호/Archive, 미검증 조회 전용).

## 2. SSH / Devices 제외

- SSH 원격 연결·원격 컴퓨터 관리를 제품 범위에서 제외한다. UI에서 SSH 타깃을 필터링하고 SSH 등록/확인/제거 화면을 제거했다(코드·Git 이력은 보존).
- Windows Native, WSL Native, WSL→Windows 래퍼의 로컬 환경 지원은 유지한다. macOS/Linux 로컬은 기존 스캔 경로로 유지한다.
- 사용자의 실제 SSH 설정·인증·기존 원격 연결은 변경하지 않는다.
- PRD/WBS에서 W5 #44를 "다중 호스트 원격 관리" 범위에서 제외로 수정했다. 제품은 각 컴퓨터에 독립 설치해 사용한다.

## 3. Harness — AI Advisor 통합

기존 흐름(환경 탐색 → 문제 발견 → 자료 선택 → AI 분석 → 개선안 확인 → 승인·수정·반려 → 적용 → 백업·복구)을 그대로 유지한다. AI는 기존 사용자 계정/Native CLI로만, 사용자가 명시적으로 요청할 때만 실행한다. Claude Code·Codex·OpenCode의 실제 지원 범위를 구분하고 별도 유료 API·인증을 강제하지 않는다. 로컬 번역 엔진(무료)과 Advisor(선택적 AI)는 별개다.

## 4. Tasks — Orchestration 통합 (기존 자산 재사용)

기존 Universal-Agent-Harness Orchestration 자산(`runtime/` Controller·Worker·Store·tmux, `workflows/standard.json`, `agents/roles.json`, #33)을 먼저 확인하고 **새 실행 엔진을 만들지 않았다**. Tasks에 선택적 Orchestration 영역을 추가했다.

- 표시(재사용): 고정 워크플로우 `planner → builder → evaluator → finish`, 실패 경로 `builder/planner/pm`, 동일 실패 한도 3, 역할 설명.
- 지원(기존 CLI 계약): 고정 워크플로우, 역할, Provider·Account·Model 프로필(`accounts`), 의존성·예산 task(`task-add`), 실행/Worker 기록(`workers`·`tree`·`sessions`), 사용자 결정(`decisions`·`decide`), 일시정지·재개·취소(`pause`/`resume`/`cancel`), Handoff·Delivery(`delivery`), tmux panel/attach, Workspace project 연결(`project-add`).
- GUI 제공: 위 정의·지원/미지원 범위 확인과 **기존 Task ↔ 기존 Orchestration 작업 ID 연결 저장**(`orchestrationTaskId`). Workspace 경로 표시.
- 미지원(지원으로 표시하지 않음): Manager에서 Orchestration 실행 시작/중지/개입 제어, 임의 커스텀 그래프 편집, 부모·자식 임의 그래프 작성, GUI 내 Worker 로그 실시간 스트리밍. 실행·중지·개입은 기존 `harness` CLI에서 수행한다.
- 일반 단일 Agent 작업은 Orchestration 없이 그대로 사용 가능하다.

## 5. Maintenance 통합

W4를 유지한다. 완료 Task 종료 후 소유 자원(프로세스·Worktree·임시 자료) 후보와 이력을 연결하고, 보호/Archive를 모든 유형에 표시한다. 소유권·안전이 확인되지 않은 자원은 조회 전용(W4/V0.11.2 규칙 유지). V0.11.2 안전 보완(엄격 소유권, task temp root, merged+ignored, RMW 락)은 그대로 적용된다.

## 6. 공통 원칙 준수

Registry/ws CLI/Native CLI/tmux/사용자 인증 보존. 자체 터미널·상주 감시 추가 없음. 요청 없는 AI 실행 없음. 불필요한 신규 계층·중복 기능 없음. 진행 중 실제 Agent/프로젝트 작업 미방해.

## 7. 검증 (격리 환경, 실제 사용자 자원 미변경)

| 확인 | 결과 |
|---|---|
| `npm test` | 195/195 |
| `--workspace-test` | 10단계 pass (4섹션 nav 반영) |
| `--tasks-test` | 8단계 pass — Orchestration 정의/역할/지원·미지원 표시, Task↔Orchestration ID 연결 저장 포함 |
| `--maintenance-test` | 4단계 pass |
| build | TypeScript + Vite 통과 |
| 실제 Registry/SSH | SSH 미사용·미변경. Registry 읽기 전용 |

## 8. 미지원 / NOT_TESTED

- GUI에서의 Orchestration 실행·중지·개입 제어는 미구현(기존 CLI 사용). 임의 그래프 편집·Worker 로그 스트리밍도 미지원.
- 실제 대화형 터미널/tmux 사람 대상 연결, WSL `wsl git`/tmux 통합은 이전과 동일하게 NOT_TESTED.
- SSH/Devices 기능은 제외되어 이번 릴리스에서 검증하지 않는다(자산은 Git 이력 보존).

## 9. 코드·Portable 대응

Portable `manager/release/Harness-Manager-0.12.0-portable.exe` (215,751,081 bytes, SHA-256 `78B41B08AC90184268D025A83B4CB75EB627CA0B49AEDBC5BB94A5BEF7EB66A3`), `--smoke-gui` 종료 코드 0. 코드 커밋 `c34bdeeb7687c35dd410f0562cafe6aa01cb1317`. V0.11.2 이하 Portable은 보존한다.
