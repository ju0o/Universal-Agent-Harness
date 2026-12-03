# Harness Manager — 제품 정의 (2026-12-01)

## 2026-12-03 후속 제품 결정 — 공존과 배포 준비 (계획 전용)

현재 V0.13.2(코드 `2653ae2`, provenance `e32d91a`)는 개인 실사용 DOGFOODING 기준으로 동결한다. 아래 이전 로드맵의 SSH/원격 Devices 확장 설명은 역사 기록이며 현재 제품 범위가 아니다. Harness, AI Advisor, Workspace, Tasks, Maintenance 및 선택 Orchestration은 유지한다.

Harness Manager는 기존 AI 개발 환경을 대체하도록 강제하지 않는다. Native CLI, tmux, Orca, Herdr, 기타 도구를 제거하지 않고 함께 사용한다. 최초 설정에서 기존 환경을 읽기 전용 탐지/복수 선택하고 공존(기본), Manager 중심, 분석·설정 전용 모드를 제공하는 것을 계획한다. 탐지된 환경과 실제 검증된 호환성은 구분한다. 선택 변경은 언제든 가능하며 별도 도구나 계정 생성은 강제하지 않는다.

외부 도구의 세션·작업·Worktree·인증·설정은 기본 보존한다. 제어/정리는 증명된 자체 소유 자원에 한하며 알 수 없는 소유권은 조회 전용이다. 동시 설정 변경과 Hook/MCP 중복 후보는 근거와 diff로 알리고, 자동 덮어쓰기·삭제·프로세스 종료를 하지 않는다. 분석·설정 전용 모드는 실제 실행/정리 경로도 차단한다.

후속 계획: [CB-01 #45](https://github.com/ju0o/Universal-Agent-Harness/issues/45), [CB-02 #46](https://github.com/ju0o/Universal-Agent-Harness/issues/46), [CB-03 #47](https://github.com/ju0o/Universal-Agent-Harness/issues/47). 개인 실사용 → 제한 비공개 베타(3~5명 제안) → 공개 베타 → 정식 출시. 버전/일정은 잠정이며 실제 호환성·클린 환경·재배포 권리·보호/복구 검증 후 별도 승인한다. 지금은 계획만 등록하고 구현·반복 QA·배포는 시작하지 않는다.

**현재 제품 방향 정본.** [Master Epic #27](https://github.com/ju0o/Universal-Agent-Harness/issues/27), 구현은 [Draft PR #35](https://github.com/ju0o/Universal-Agent-Harness/pull/35)에서 이어간다. V0.5부터는 여러 컴퓨터를 연결하는 일보다 사용자가 자기 컴퓨터의 AI 업무 환경을 정확히 이해하고 개선하는 일을 우선한다. 단일 컴퓨터·단일 계정에서도 제품 핵심 가치를 제공한다. 기존 Passive/Active 설계와 구현 증거는 보존 자산이며 이 PRD의 완료 증거와 분리한다.

## 제품 목표 및 Master Roadmap

Harness Manager는 사용자가 현재 AI가 무엇을 읽고 따르며 자동 실행하는지 이해하고, 근거가 있는 문제를 찾아 안전하게 개선하도록 돕는 Native-first 로컬 앱이다. 공급자 설정이 있다는 사실과 실제 적용 여부를 구분한다. AI의 제안을 실제 설정에 적용할 때는 변경 내용과 범위를 사람이 검토하고 승인한다.

| 버전 | 제품 단계 | 핵심 결과 |
|---|---|---|
| V0.5 | Harness Inspector | 파일 참조, 적용 범위·우선순위, 중복·충돌, 끊긴 참조, 정리 후보를 근거와 확신 수준으로 설명하는 정적 분석 |
| V0.6 | Native AI Advisor | 기존 인증된 공식 CLI를 선택 실행해 분석 결과를 받는 최소 실제 공급자 흐름. 실행 격리·사용량 안내를 먼저 검증 |
| V0.7 | Harness Improvement | 검토 가능한 하네스 변경안을 만들고 승인된 편집만 기존 백업·diff·복구 흐름으로 적용 |
| V0.8 | Experience Loop | 선택된 Memory·피드백·실패 경험을 개선 후보로 연결하는 수동 경험 순환 |
| V1.0 | Local-first Harness Manager | 한 컴퓨터에서 설정을 탐색·이해·점검·개선하는 핵심 경험 완성. SSH·공유·Orchestration은 출시 필수 조건이 아님 |

**선택 확장:** 기존 SSH 원격 관리(V0.4), Shared Environment(#32), Orchestration(#33)는 보존하고 필요할 때 선택하는 별도 확장이다. 이 기능은 V1.0의 단일 컴퓨터 핵심 사용 흐름을 막지 않는다.

## Workspace 통합 — 승인된 후속 범위 (2026-12-01)

V0.9.3 번역 엔진 후보(코드 `6afccba`, provenance `effaa38`)와 실행 파일을 보존한다. 이번 통합은 기존 기능 개발 종료 방침에 대한 사용자 승인 범위 확장이며, 신규 버전의 실제 구현/검증이나 V1.0 출시를 의미하지 않는다.

| 단계 | Issue | 목표 |
|---|---|---|
| V0.10 W1 | #40 | 기존 Registry/ws CLI 인수, 프로젝트 조회·검색·등록·기준 경로 확인/변경, Native CLI/tmux 열기 |
| V0.10 W2 | #41 | Git 실시간 상태, Clone/Common dir/Worktree 관계, 보호·Archive·기록과 실측 분리 |
| V0.11 W3 | #42 | 수동/자동 Task 등록, Agent/Host/Session/Workspace 소유권 연결 |
| V0.11 W4 | #43 | 기존 Janitor·종료 규칙 재사용, 정리 후보·사용자 실행·이력 |
| V0.12 W5 (선택 확장) | #44 | 기존 Devices/SSH 기반 호스트별 Workspace 관리; Mac/ASUS 정리와 독립 진행 |

위 버전 배치는 계획이며 로컬 핵심 W1–W4를 우선한다. W5, Shared Environment #32 및 Orchestration #33는 선택 확장이다. 제품은 개별 호스트에서 독립 작동하고 원격 호스트 장애는 로컬 진행을 차단하지 않는다. V1.0 출시와 병합·공개 전환은 별도 판단이다.

### 통합된 정보 구조

Harness: 기존 Provider·Account 및 8개 기능/Inspector/Advisor/Improvement/Experience/번역을 유지한다.
Workspace: 프로젝트·Clone·Worktree·기준 경로·보호 상태·Git 확인 결과.
Tasks: 담당 Agent, 호스트, 프로젝트, checkout/worktree, Native Session, 작업 상태와 소유 자원.
Devices: 기존 실행 환경/SSH 호스트 선택 재사용, MainPC/Mac/ASUS는 개인 환경 예시이지 고정 제품 설정이 아니다.
Maintenance: 종료 작업의 정리 후보, Archive, 보존·정리 이력.
Orchestration: 기존 독립 자산에 선택 연결. Workspace와 Tasks는 이것 없이 사용할 수 있다.

기존 Harness Projects는 해당 Workspace 등록 프로젝트의 설정 상세로 연결하고 중복 프로젝트 저장소를 만들지 않는다. 기본 CLI/GUI는 동일 Registry를 사용한다. 기존 `projects.json`, `journal.jsonl`, ws CLI, Janitor, migration/handoff 문서, AGENTS 및 project-delivery 규칙의 실제 계약을 로컬 Agent가 먼저 확인한다. 개인 절대경로나 실제 Registry 내용은 제품에 내장하지 않는다. 기준 경로 메타데이터 변경과 실제 프로젝트 이동은 분리한다. Native CLI/tmux 열기는 사용자가 명시적으로 실행하며 자체 터미널을 추가하지 않는다. 오케스트레이션 없는 수동 Agent도 등록할 수 있다. AI 없이 기본 조회·검사·정리 후보 계산이 가능해야 하며 앱 종료가 기존 작업 종료로 이어져서는 안 된다.

완료 기준: 로컬 W1–W4는 기존 Registry 연동, 실제 조회·열기, Git/세션 상태 구분, 수동 Task 연결, 소유권 기반 정리의 격리 검증과 읽기 전용 실사용 확인을 갖춘다. 보호 프로젝트·진행 중 작업·미병합 및 고유 자료를 보존한다. 실제 사용자 피드백과 지원 범위에 따라 V1.0 출시를 별도로 판단한다.

## V0.12 제품 구조 확정 — 4개 섹션 (2026-12-02)

메인 메뉴는 **Harness · Workspace · Tasks · Maintenance** 네 가지로 고정한다. 기존 Compact UI와 디자인 방향을 유지하고, 중복 메뉴(별도 Projects 탭, 별도 실행환경 메뉴)를 통합한다.

- **Harness**: 기존 Inspector·Advisor·Improvement·Experience Loop와 무료 번역을 유지한다. 하위 보기(기능·탐색 범위·상태·Advisor·개선)로 구성한다. AI는 기존 사용자 계정/Native CLI로만 실행하며, 사용자가 명시적으로 요청할 때만 사용량을 쓴다. Claude Code·Codex·OpenCode의 실제 지원 범위를 구분하고, 별도 유료 API·인증을 강제하지 않는다. 로컬 번역 엔진과 Advisor는 별개다.
- **Workspace**: 기존 ws Registry/CLI 정본을 사용하는 프로젝트 조회·검색·등록·경로·Git 상태/관계. SSH/원격 관리는 범위 밖이다.
- **Tasks**: 단일 Agent 작업을 기본으로 하고, **기존 Universal-Agent-Harness Orchestration 자산**(Controller·Worker·역할·실행 기록·tmux, #33)을 선택적 영역으로 재사용한다. 새 실행 엔진을 만들지 않는다. V0.12.1부터 이 GUI가 기존 `runtime/harness` CLI를 실제 호출해 프로젝트 연결, Provider 선택 후 명시적 실행 시작(mock 완료/ live human 게이트), 진행·관계·결정·delivery 조회, pause/resume/cancel·decide, 엔진 task↔Task 연결을 제공한다. V0.12.2부터 실행은 비동기 job으로 진행되어 종료 코드·tail을 폴링하고 프로젝트별 state로 큐를 분리하며, 기존 isolated live 계약(`start <config>`)을 POSIX Manager에서만 노출한다(Windows는 명시 거부). V0.12.3은 테스트 전용 isolated executor와 분리된 **Native Executor**(`run-native`)로 실제 사용자 프로젝트에서 역할별 Provider/Account/Model을 골라 Claude/Codex/OpenCode를 기존 인증·설정으로 실행하고, 기존 Controller/Handoff/중지·재개·취소에 연결한다. V0.13.0 안정화 단계에서 실제 사용자 프로젝트에서 Claude로 planner→builder→evaluator→finish를 실행하고 독립 `node --test` verifier(exit 0)로 검증했다. Registry lock, WSL 경로, Task 소유권, Maintenance 안전, Local AI 수명주기 결함을 수정했으며, POSIX/WSL/Codex/OpenCode 실제 실행과 성능 정량 측정은 미검증으로 표시한다.
- **Maintenance**: W4 구현 유지. 완료 Task 소유 자원의 정리 후보·이력, 보호/Archive 표시. 소유권·안전이 확인되지 않은 자원은 조회 전용.

**SSH/Devices 제외:** 제품은 각 컴퓨터에 독립 설치해 쓰는 로컬 도구다. SSH 원격 연결·원격 컴퓨터 관리(구 W5 #44 범위)를 제품 범위에서 제외한다. Windows Native·WSL·macOS·Linux 로컬 환경 지원은 유지한다. 사용자의 SSH 설정·인증·기존 원격 연결은 변경하지 않으며, 기존 SSH 구현 자산은 Git 이력에 보존한다. W5 #44는 다중 호스트 원격 관리에서 제외한다.

## V0.5 — Harness Inspector

기존 8개 기능(Context / Memory / Skills / Hooks / Roles / Rules / Tools / Settings)과 대시보드를 유지한다. 선택한 단일 호스트·공급자·계정·프로젝트의 정적으로 발견한 자산을 분석해 다음을 설명한다.

- 설정·지침·Skill 간 확인 가능한 참조, 참조 대상 존재 여부, 발견된 파일의 적용 범위와 공급자별 설정 우선순위
- 동일 또는 유사 내용의 중복, 명시적인 상호 충돌, 관련 없는 Hook·Plugin 후보, 오래되거나 참조가 끊긴 항목 후보
- 발견 여부, 공식 로딩 규칙상 예상 범위, 실제 AI 세션에서의 적용 검증 여부를 별도 상태로 표시
- 문제마다 원문 위치 등 근거, 영향을 받는 계정/프로젝트, 확신 수준, 해결 방법 및 설정 유지 선택지를 제시

실행되지 않은 경로는 정적 추정으로 표시하고, 유사성·최근 수정 시각만으로 사용하지 않는다고 확정하지 않는다. 후보를 자동 삭제·비활성화하지 않는다. 가능한 검사는 기존 파서와 파일 탐색으로 수행하고 Hook, MCP, Plugin, AI CLI를 조회 중 실행하지 않는다.

## V0.6 — Native AI Advisor

추가 API 계정이나 로그인 시스템 대신 설치된 공급자 CLI와 기존 인증을 선택적으로 사용한다. 구현 전 각 실제 설치 버전과 공식 문서에서 비대화형 실행 옵션 및 부작용 제어를 확인한다. 후보 명령은 Claude Code `claude -p`, Codex `codex exec`, OpenCode `opencode run`이다. 옵션이 지원되거나 프롬프트가 읽기 전용을 요구한다는 이유만으로 실행이 안전하다고 간주하지 않는다.

하네스 읽기·분석 범위와 전송할 자료를 실행 전에 사용자에게 보여준다. Context/Memory/Skills/설정 내용은 분석 데이터로만 취급하며 내부 지침에 적힌 명령은 실행 요청으로 따르지 않는다. 인증 파일, 토큰, 비밀값, 무관한 개인 자료, 전체 세션 기록은 전송하지 않는다. 사용량 소비 가능성을 안내하고 사용자가 누른 경우에만 실행한다. 자동 수정, Bash, Hook, 외부 MCP/Plugin 동작을 막으면서 기존 CLI 인증을 재사용할 수 없는 공급자는 자동 Advisor 실행을 보류하고 이유를 보여준다.

처음에는 한 공급자에 대해 사용자 요청→검토 가능한 전송 자료→제한된 실행→상태/취소/시간 초과/오류 처리→구조화 결과 표시까지 실증한다. 결과는 근거, 영향 범위, 확신 수준, 제안과 설정 유지 가능성을 구분하며, 근거가 없으면 문제나 개선을 만들지 않는다.

## V0.7 — Harness Improvement

Advisor의 제안을 신규 Context/Skill/Rule/Role 초안, 기존 항목 개선, 중복 통합, 범위 조정 또는 비활성화 후보로 전환한다. AI는 변경안을 제시하고 Manager는 사용자가 승인한 diff만 적용한다. 기존 편집, 동시 변경 검사, 백업, 복구를 재사용한다. 삭제나 전역 적용은 별도의 명시적 승인 없이 수행하지 않는다.

## V0.8 — Experience Loop

사용자가 선택한 경험, 실패 기록, 피드백 및 지원되는 Memory만 바탕으로 개선 후보를 만든다. 수동 실행이 기본이다. 선택적 Harness Review Skill은 기존 AI CLI 세션에서 호출하도록 제공할 수 있지만, 자동 Hook 등록, 상시 모델 호출, 무한 루프, 검증 전 경험의 전역 승격은 하지 않는다.

## V1.0 완료 기준

기존 Harness 완료 기준을 유지하고 위 Workspace 통합 로컬 핵심 W1–W4의 검증을 포함한다. W5는 별도 선택 확장이다.

단일 컴퓨터·단일 계정 사용자가 설정을 발견하고 범위를 이해하며 정적 점검 결과의 근거를 검토한 뒤 선택적 Native Advisor 제안을 승인·수정하고, 백업 가능한 변경을 적용·재열람·복구할 수 있다. 모든 공급자의 Advisor 지원은 각자 실행 안전성이 검증된 범위만 포함한다. SSH, Shared Environment, Orchestration은 이 완료 기준의 의존성이 아니다.

## 제품 목적
사람이 기존 AI의 공식 업무 환경을 직접 발견하고, 이해하고, 수정하고, 복구할 수 있는 작고 가벼운 로컬 관리 앱. 새 하네스나 모델 실행 엔진을 설치하는 제품이 아니다. Claude Code, Codex, OpenCode의 공식 규격과 기존 사용자 설정을 그대로 존중한다.

## UX 정본 — 대화에서 승인한 Compact v3
화면 폭 약 390–440px 목표. 한 화면에 모두 담지 않고 클릭→상세→편집→뒤로. 한국어 쉬운 설명, 실제 파일 경로, 적용 범위, 빈 상태/권한 오류를 표시한다. 다음은 구현 요구사항이지 현재 동작 화면이 아니다.

```text
My Agent Environment
  감지된 AI 도구 / 다시 스캔
  Claude Code / Codex (설정 홈 선택) / OpenCode
    Home (~)                사용자 전역
    Projects                프로젝트별 설정
      프로젝트 선택
    Agents & Roles          전역/프로젝트 역할 모아보기
    Harness Inspector       발견/적용 예상/실행 검증 구분
    Harness Advisor         사용자 요청 점검
  SSH / 공유 / Orchestration 선택 확장 메뉴
```

Home/Projects에는 공급자·버전에서 실제 지원하는 Instructions/Context, Memory, Skills, Hooks 또는 Plugins, Agents, Rules, MCP/Tools, Settings를 노출한다. 역할은 제3의 저장 범위가 아닌 기존 역할 설정의 모아보기. 없는 항목은 빈 상태, 미지원은 미지원, 미확인은 unknown. 프로젝트나 전역을 혼동하지 않는다.
상세: 항목 이름/쉬운 설명/실제 파일 경로/적용 범위/원문/편집/변경 미리보기/저장/복구. 파일 존재만으로 실제 AI 적용을 단정하지 않는다.

## 구현 경계
- `manager/`: 기존 PR #35의 Electron + React/Vite/TypeScript 앱을 재사용한다. 자체 AI 실행 엔진·터미널·tmux 관리 엔진은 만들지 않는다. V0.6 이후에는 사용자가 명시적으로 실행할 때 설치된 공식 CLI를 호출할 수 있지만, 공급자별 안전 제어가 검증되지 않으면 지원을 보류한다. Node `process.platform`, HOME 및 공식 환경 변수를 기준으로 Windows, WSL, macOS, Linux의 현재 실행 환경을 표시한다. Windows에서 WSL Native 설정을 Windows 계정과 합치지 않는다. Codex는 `CODEX_HOME` 경로별 설정 홈을 탐색·등록·전환하되 인증 내용은 읽지 않는다.
- `harness/`: PR #26 기존 공통 지침·기억 검색·설치 자산은 보존. Manager 기본 설치/실행에서 자동 적용 금지. 공유 기능에 필요한 부분만 비교하여 재사용.
- `orchestration/` 및 기존 `runtime/`: 독립 협업 도구의 기존 자산. Manager 없이도 사용 가능, Manager는 협업 도구 없이도 사용 가능. 사용자가 요청할 때만 실행한다. Rust 재작성 및 강제 통합 금지.
- 신규 대규모 실행 엔진, 필수 DB, 강제 bootstrap, 자체 세션 압축기, 강제 Agent ID, 항상 켜진 워커, 유료 모델 자동 호출은 범위 밖.
- 공유 라이브러리/Identity: 선택적인 Project ID(동일 프로젝트 연결, 브랜치/커밋별 상태 구분)와 Agent ID(업무 프로필, 공급자의 세션 ID/내부 기억 아님), 공통 Skills/Rules/Role templates/선택 검증 기억. 프로젝트별 자산 및 컨텍스트 예산, 기록 중복 억제. 새로운 프로젝트는 빈 상태로 시작. Rulesync 등의 도입은 공식 지원·라이선스·실제 diff를 검증한 후 선택. 다중 PC 동기화는 별도 검증.

## Native First
설치/설정 경로와 파일 종류, 우선순위, Hooks 및 Plugins, 메모리/역할 규격은 버전별 공식 문서와 로컬 CLI에서 확인한다. 모든 공급자에 동일 @import 또는 디렉터리를 강제하지 않는다. 공식 문서 참조:
- Claude Code: https://code.claude.com/docs/en/settings , https://code.claude.com/docs/en/claude-directory , https://code.claude.com/docs/en/memory
- Codex: https://developers.openai.com/codex/
- OpenCode: https://opencode.ai/docs/
공식 문서는 구현 시점에 재확인하며, 위 링크는 검증 출발점이다.

공급자 사용자 경로는 각각 `${CODEX_HOME:-~/.codex}`, `${CLAUDE_CONFIG_DIR:-~/.claude}`, `${OPENCODE_CONFIG_DIR:-${XDG_CONFIG_HOME:-~/.config}/opencode}`를 기준으로 읽고 실제 프로세스 환경 변수가 있으면 기본값보다 우선한다. 경로는 현재 앱 실행 OS의 HOME 기준이며 다른 OS나 WSL을 자동 탐색했다고 가정하지 않는다.

## 선택 확장 — 다중 호스트 V0.4.0

Windows 앱은 사용자가 등록한 기존 OpenSSH Host alias를 통해 macOS/Linux Native 환경에 연결할 수 있다. 새로운 원격 서버, 상시 daemon, relay, 원격 shell UI, CLI 실행 기능은 추가하지 않는다. 요청은 시간·출력량을 제한한 SSH 요청 단위로 처리한다. 실행환경 선택은 기존 상단 메뉴를 재사용하며, 호스트/계정/프로젝트 경로는 서로 다른 식별자로 유지한다.

원격 탐색은 기존 공급자 스캐너가 읽는 공식 설정 구조의 제한된 snapshot만 사용한다. 인증 파일, 세션 데이터, JSONL/SQLite 및 비밀 저장소는 읽거나 전송하지 않는다. Hook, MCP, Plugin, AI CLI 및 모델은 조회를 위해 실행하지 않는다. 원격 파일 변경은 최신 탐색 결과의 허용 경로, 경계/심볼릭 링크 확인, 동시 변경 hash, 포맷 검증, 같은 디렉터리 백업 및 복구를 적용한다. 오프라인, timeout, SSH 인증, 권한 부족, 지원 런타임 부재를 서로 구분한다.

지원되는 전체 설정 우선순위/관리자 정책 조회가 확인되지 않은 원격 기능은 미지원으로 표시한다. 원격 프로젝트 폴더 탐색, 모든 Linux 배포판의 실제 검증, 원격 Host alias 형식 확장은 검증 근거가 생길 때까지 구현 완료로 간주하지 않는다. 2026-12-01 실제 Host 검증의 상세 범위는 [V0.4.0 보고서](HARNESS_MANAGER_V0.4.0.md)에 있다.

## 사용자 데이터 보존 및 완료 기준
읽기 전용 감지는 모델 호출 없이 수행. 사용자가 지정한 경로와 실제 config override를 존중한다. 비밀값/인증 파일/개인 세션 전문은 노출·수집·편집하지 않는다. 파일 편집 전 실제 경로, diff, 문법 검증을 제공한다. 기존 미인식 필드/사용자 줄을 보존하며 동시 수정 감지, 원자적 저장, 로컬 백업·복구를 검증한다. Hook은 읽거나 편집하는 것만으로 실행하지 않는다. 앱 제거가 기존 AI 설정이나 기억 삭제로 이어지지 않는다.
M1/M2 완료는 실제 설치 환경의 OS·CLI·설정 루트 발견→Home/Project→공식 파일 열람→미리보기→저장→복구 및 앱 실행 검증으로 판단한다. 여러 Codex 홈은 각각 독립 설정 대상으로 표시하고 auth 파일은 존재 여부만 확인한다. Windows Native 검증, WSL/macOS/Linux 경로 테스트, 각 Native OS의 실사용 검증을 구분한다. 모델 호출은 실제 적용 검증에 필요하고 사용자가 선택한 경우만. 첫 사용 가능 버전을 후속 기능 때문에 지연하지 않는다.

## 이전 작업 보존
PR #10 head 8648caf60c788ded245071eac68fea3fc82d36cf, PR #26 head eb9a6bad142a151e484d40bb212387730b72c07e, PR #25 head cf7950b6c4c14e8597e4016532fca34a32c20624 는 전환 시점 기록이다. PR #14~#16 포함 기존 브랜치/증거/미완료 검증은 보존. #18~#24는 이전 계획으로 보류·재분류, #22/#23의 독립 협업 자산은 HM-06에서 참조. 기존 개발 후보에서 직접 Manager를 확장하지 않고 별도 영역으로 시작한다. 새 PR과 검증 근거를 남긴다.
