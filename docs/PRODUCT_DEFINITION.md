# Universal Agent Harness — 제품 정의 (2026-11-28)

> **2026-12-01 현재 방향.** Harness Manager는 단일 컴퓨터·단일 계정에서도 완결된 가치를 제공하는 Local-first Native AI 업무 환경 검사·개선 제품이다. 정본은 [Harness Manager PRD](HARNESS_MANAGER_PRD.md)와 [Master Roadmap](HARNESS_MANAGER_WBS.md), 이슈 추적은 [Epic #27](https://github.com/ju0o/Universal-Agent-Harness/issues/27) 및 [PR #35](https://github.com/ju0o/Universal-Agent-Harness/pull/35)다. V0.5 Inspector부터 V1.0까지가 핵심 경로다. 기존 SSH, Shared Environment(#32), Orchestration(#33)은 삭제하지 않고 선택 확장으로 보존한다.

## 현재 제품 정의 요약

사용자는 자기 컴퓨터에서 Claude Code, Codex 또는 OpenCode가 실제로 발견할 수 있는 업무 지침·기억·Skill·Hook·Role·Rule·Tool·설정을 탐색한다. Manager는 정적으로 확인된 파일 관계와 공급자 공식 로딩 규칙을 설명하고, 파일 존재와 실행 세션에 실제 적용되었음을 구분한다. 이후 사용자가 선택한 경우에만 이미 설치되고 인증된 공식 CLI를 이용하는 Advisor를 실행하며, AI가 제안한 변경은 사용자의 검토·승인 전에는 적용하지 않는다.

1인/1계정/1컴퓨터 환경을 먼저 지원한다. 다른 컴퓨터로 연결·공유하거나 작업자를 실행하는 것은 기본 설치, 기본 사용 흐름, V1.0 출시의 전제 조건이 아니다. 기존 Passive/Active 설계와 검증 문서는 당시 상태를 보존하는 역사 기록이며 현재 제품 범위의 정본은 아니다.


## 2026-11-28 당시 Passive / Active 제품 방향 — 역사 기록

**당시 방향 확정 / 구현 미착수.** 아래 내용은 2026-11-28 시점의 제품 논의와 근거를 보존한다. 현재 구현과 로드맵의 정본은 위 Harness Manager 문서다. 당시 계획의 정본은 [Epic #18](https://github.com/ju0o/Universal-Agent-Harness/issues/18), 첫 작업은 [#19](https://github.com/ju0o/Universal-Agent-Harness/issues/19)였다.

## 목적
AI 모델을 대체하거나 새 CLI를 만드는 것이 아니다. 기존 Claude Code, Codex, OpenCode를 그대로 사용하면서 개별 에이전트의 업무 능력과 경험 연속성을 강화하고, 필요할 때만 여러 CLI 에이전트가 소통·협업하도록 한다.

| 구성 | Passive Harness | Active Orchestration |
|---|---|---|
| 책임 | 지침, 컨텍스트, 경험, 검증 지원 | 작업 분배, 통신, ACK, 릴레이, 병렬 실행, 통합, 정리 |
| 활성화 | 일반 CLI 시작 및 작업 중 필요한 지식 로딩 | 사용자의 자연어 요청 또는 제안에 대한 승인 |
| 독립성 | Active 없이 동작 | Passive 없이 동작 |
| 저장 | 사람이 읽고 수정 가능한 파일 중심 | 기존 실행 상태 SQLite 등 재사용 |
| 범위 밖 | 강제 wrapper, 영구 Agent ID, 필수 DB, 상주 AI, 자동 다중 에이전트 | 강제 고정 역할 릴레이, 자동 유료 fallback/한도 우회 |

## 목표 사용자 흐름

```mermaid
flowchart TD
  U[사용자] --> A[기존 AI CLI]
  P[Passive Harness: 선택 설치] -. 기본 지침과 관련 경험 .-> A
  A --> T[일반 작업 및 검증]
  T --> M[재사용 가치 있는 경험 기록]
  A --> Q{명시적인 협업 요청 또는 승인?}
  Q -->|아니오| T
  Q -->|예| O[Active Orchestration Skill]
  O --> R[작업 분배 및 CLI 간 Relay]
  R --> W[독립 작업자 및 검증]
  W --> F[통합 및 소유 자원 정리]
```

### Passive Harness
- 공급자별 실제 진입점(CLAUDE.md, AGENTS.md, 지원되는 import/Hook 등)을 버전별로 검증한다. 기존 지침을 덮어쓰지 않는다. 공통 bootstrap을 실제 초기 컨텍스트에 포함시키고 상세 정보는 관련성에 따라 점진 로딩한다. 단순 파일 경로 안내와 실제 로딩 증거를 구분한다.
- Project+Role 중심으로 기록 범위를 정하고 실행별 ID로 이력을 구분할 수 있다. 클라우드 모델의 내부 기억/추론 이전이나 영구 개별 인격을 가정하지 않는다.
- Markdown/인덱스 중심으로 경험을 저장한다. 문제, 접근, 결과, 적용 범위, 증거, 검증 상태를 기록한다. 관련 경험만 제한적으로 읽고 검증 전 추정은 별도 보존한다. 개인 기억 및 비밀값은 저장소에 커밋하지 않는다.
- 매번 요약 모델을 호출하거나 모든 기록을 기억으로 승격하지 않는다. 기존 사용자·프로젝트 지침 및 내장 메모리/스킬과의 충돌을 검증한다. 필요할 때 가벼운 checkpoint를 남긴다.
- 사용량/세션 한도는 구분한다. 관측 가능한 공식 신호만 사용하며 모르면 unknown. 자동 공급자 교체는 초기 필수 기능이 아니다.

### Active Orchestration
- 독립적인 스킬 및 실행 도구. 사용자가 "오케스트레이션으로 진행해"라고 지시하거나 제안을 승인했을 때만 추가 작업자를 실행한다.
- 부모/자식 및 작업자 간 직접 메시지, 실제 수신 확인, 업무 인계, 의존성 및 병렬 실행, 실패 복구, 작업 완료와 정리. ACK를 업무 완료나 단순 DB 기록과 혼동하지 않는다.
- 기존 Controller/Store/worker/transport/provider adapter/tmux/GitHub/cleanup를 재사용 후보로 한다. 고정 Planner→Builder→Evaluator→Finish는 기존 흐름 중 하나이며 모든 작업에 강제하지 않는다.
- 소유 프로세스만 정리하고 미커밋·미병합·불명 자원을 보존한다. 사용자의 예산·권한 및 실제 제공자 한도를 존중한다.
- Passive가 설치된 경우 작업자별 bootstrap/경험 로딩을 검증한다. 설치되지 않은 경우에도 실행한다.

## 배포 구조 (제안, #19에서 확정)
```text
Universal-Agent-Harness/
  harness/         # 독립 지침, 기억, Hook, 공급자 연결, 설치, 검사
  orchestration/   # 독립 SKILL.md, runtime, relay, 설치, 검사
  docs/
  README.md
```
새 GitHub 저장소는 만들지 않는다. 각 컴포넌트는 상대 컴포넌트를 필수 설치하지 않는다. Git 폴더별 일반 clone을 약속하지 않으며 partial clone + sparse-checkout 또는 독립 패키지로 취득/설치/제거/복구를 검증한다. 경로와 배포 방식은 #19/#23에서 확정한다.

## 작업 순서
| ID | Issue | 선행/완료 기준 |
|---|---|---|
| SEP-01 | #19 | 기존 코드/테스트 분류 및 경계, 재사용 매트릭스 |
| PAS-01 | #20 | #19 → 일반 CLI 시작 시 실제 bootstrap 증명 |
| PAS-02 | #21 | #20 → 관련 경험 검색 및 새 세션 재사용 |
| ACT-01 | #22 | #19 → 기존 실행 자산 재사용, 실제 CLI 메시지/ACK/handoff |
| PKG-01 | #23 | #19 이후 설계, 구현 후 세 설치 조합 확인 |
| VAL-01 | #24 | 실험 설계 병렬 가능, 최종 단독/결합 E2E 및 벤치마크 |

## 기존 자산과 검토 상태
기존 [PR #10](https://github.com/ju0o/Universal-Agent-Harness/pull/10) head `8648caf60c788ded245071eac68fea3fc82d36cf`, PARTIAL_FOR_REVIEW, 미병합. PR #14/#15/#16은 기존 작업자별 후보 및 증거다. #1~#9 및 #11/#12/#13/#17은 Active의 기존 범위/회귀·검증 부채로 분류한다. 개별 PR과 이슈를 완료 처리하거나 기존 증거를 신규 구현 결과로 오인하지 않는다.
기존 후보는 Windows 186 PASS/35 SKIP, WSL 213 PASS/8 SKIP를 보고했으나 전체 독립 승인, 일부 원격 Claude/OpenCode 실행, Mac push, 실제 짧은 GitHub 응답 등은 미검증이다. 이 문서 변경은 런타임 검증이 아니다.

## 완료 판단
같은 모델/초기 코드/요구사항에서 Native CLI와 Passive 적용 전후를 비교한다. 실제 작업 성공률, 회귀, 호출 수, 관측 가능한 토큰, 시간, 사용자 개입, 경험 재사용을 측정한다. Active는 실제 CLI 간 통신과 후속 실행, 미호출 시 추가 작업자 0, 정리 및 독립 설치를 증명한다. Mock/실프로세스/실모델/실API를 구분한다. 성능 향상은 실험 전 보장하지 않는다.

## 작업 정책
새 설계가 향후 제품 범위의 기준이며 이전 PRD/아키텍처/WBS의 기존 구현 설명과 안전 규칙은 보존한다. 이번 변경은 정의/계획 정리다. 실제 분리, 구현, 기존 설치 변경, 병합, 배포는 별도 단계. #19부터 작은 단위로 진행하고 독립 작업의 불필요한 차단을 피한다.
