# SEP-01 분류 매트릭스 (#19, 2026-11-28)

기준: PR #25 제품 정의, Epic #18, PR #10 head `8648caf60c788ded245071eac68fea3fc82d36cf` (PARTIAL_FOR_REVIEW, 미병합).
원칙: 기존 증거·미병합 변경 보존, 동일 파일 동시 수정 금지, 불필요한 새 런타임/DB/서비스 금지.

## 1. 책임 경계

- Passive Harness (`harness/`): 일반 CLI 시작 시 실제 초기 컨텍스트 로딩 + 파일 기반 경험 재사용. Active 없이 단독 동작.
- Active Orchestration (`orchestration/`): 명시적 호출 시에만 실제 CLI 작업자 생성·메시지·ACK·릴레이·정리. Passive 없이 단독 동작.
- 공유 금지: 두 컴포넌트는 서로를 필수 설치로 요구하지 않는다. 공통 계약은 파일 경로·JSON 스키마 수준으로만 둔다.

## 2. 기존 자산 분류

| 기존 경로 | 분류 | 판단 |
|---|---|---|
| `rules/common.md` | Passive 후보 (재작성) | 5줄 공통 규율을 `harness/bootstrap.md` + 공급자별 최소 연결로 대체. 원본 보존, 복사 아님. |
| `agents/*.md`, `agents/roles.json` | Passive 후보 (일부) | planner/builder/evaluator/finish 역할 개념만 참조. 고정 4단계 릴레이는 Active의 한 흐름으로 강등, 강제하지 않음. |
| `skills/verify/SKILL.md` | Passive 후보 | 검증 기록 규율을 `harness/memory/` 기록 형식에 반영. |
| `memory/` | Passive 후보 (형식만) | 기존 내용은 그대로 두고, `harness/memory/`에 Project+Role 중심 템플릿·인덱스·검색을 신설. 개인기억·비밀값 커밋 금지 유지. |
| `runtime/context.ts` | Passive 참조 | 범위 필터·예산·SHA 개념을 `harness/scripts/`의 단순 구현으로 재작성. 원본 런타임에 의존하지 않음. |
| `runtime/controller.ts`, `runtime/store.ts` | Active 재사용 후보 | 전체 Controller/Store(SQLite) 재사용은 ACT-01 전체 모드에서만. 최소 릴레이는 파일 기반 outbox/inbox로 먼저 증명하고 SQLite 의존을 강제하지 않음. |
| `runtime/transport.ts`, `runtime/worker.ts` | Active 재사용 후보 | 최소 릴레이는 `orchestration/relay/run.mjs`의 직접 스폰으로 증명. 원격 SSH 경로는 allowlist 있는 경우에만. |
| `runtime/claude-isolated.ts`, `runtime/codex-isolated.ts`, `runtime/opencode-isolated.ts`, `runtime/opencode-go.ts` | Active 재사용 후보 | 실제 CLI 호출 인자·격리 env의 정본. 최소 릴레이가 이 인자 형식을 따른다. 토큰·refresh 복사 금지 유지. |
| `runtime/providers.ts` | Active + Passive 참조 | 공급자별 호출·사용량 파싱 정본. Passive의 공급자별 진입점 문서가 참조. quota 불명 시 unknown. |
| `runtime/tmux.ts`, `runtime/panel.ts`, `runtime/cleanup.ts`, `runtime/cleanup-inspector.ts` | Active 재사용 후보 | 소유 프로세스·자원만 정리, 미커밋·미병합·불명 자원 보존 원칙 유지. |
| `runtime/github.ts`, `runtime/github-decisions.ts`, `runtime/delivery.ts` | Active 검증 부채 | #1~#9, #11/#12/#13/#17과 함께 Active 검증 부채로 분류. 이번 최소 구현 범위 밖. |
| `runtime/*isolated*`, `evals/*live*` | 검증 증거 | 실제/Mock/실프로세스/실모델/실API 구분 유지. 전체 70검사는 별도 회귀로만 실행. |
| `docs/*`, `README.md`, `AGENTS.md` | 보존 | 제품 정의가 신규 기준. 기존 문서는 덮어쓰지 않고 참조만 추가. |

## 3. 신규 파일 소유권 (동일 파일 동시 수정 방지)

- `docs/SEP-01-MATRIX.md`: #19 전용. 이후 변경은 #19에서만.
- `harness/**`: #20(PAS-01)·#21(PAS-02) 전용. Active 작업은 수정 금지.
- `orchestration/**`: #22(ACT-01) 전용. Passive 작업은 수정 금지.
- 설치·E2E 교차 검증(`#23`, `#24`)은 읽기 전용으로 검증하고, 수정이 필요하면 소유 Issue에서만 변경.

## 4. 의존성 계약

- Passive 단독 실행: Node 22+ (검색·검증 스크립트만), 실제 CLI 1종 이상. DB·상주 프로세스·추가 Agent 불필요.
- Active 단독 실행: Node 22+ , 실제 CLI 1종 이상. Passive 파일 불필요. SQLite는 전체 모드 선택 시에만.
- 공통 계약: `harness/memory/*.md` + `_index.json` 스키마, `orchestration/.orchestration/{outbox,inbox,ack}/<task>.json` 스키마. 두 컴포넌트 모두 사람이 읽고 수정 가능.

## 5. WBS 순서와 본 문서의 위치

SEP-01(#19) → PAS-01(#20) → PAS-02(#21), SEP-01 → ACT-01(#22). PKG-01(#23)은 SEP-01 이후 설계 가능하고 최종 설치 검증은 구현 후. VAL-01(#24) 실험 설계는 병렬 가능, 최종 판정은 구현 후. 본 문서는 #19의 완료 근거이며 #20~#24의 파일 소유·의존 기준으로 사용한다.

## 6. 미검증 (이번 문서에서 증명하지 않음)

- 공급자별 최신 진입점의 전 버전 동작, 전 OS 설치 경로.
- 실제 모델 호출 품질·토큰 비교, 실제 원격/유료 한도 동작.
- PR #10의 전체 회귀 결과와 PR #14~#16의 개별 후보 승인 여부.
