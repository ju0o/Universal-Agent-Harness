# Harness Manager — 제품 정의 (2026-11-29)

**신규 제품 방향 정본.** [Master Epic #27](https://github.com/ju0o/Universal-Agent-Harness/issues/27), 구현은 [Draft PR #35](https://github.com/ju0o/Universal-Agent-Harness/pull/35)에서 이어간다. 이전 Passive/Active 제품 정의 및 구현은 보존 자산이며 Manager의 완료 증거와 분리한다.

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
    Diagnostics             발견/예상 적용/실제 로딩 구분
  공유 라이브러리            선택 기능
  Agent Identity            선택 기능
  Orchestration             독립 기능
```

Home/Projects에는 공급자·버전에서 실제 지원하는 Instructions/Context, Memory, Skills, Hooks 또는 Plugins, Agents, Rules, MCP/Tools, Settings를 노출한다. 역할은 제3의 저장 범위가 아닌 기존 역할 설정의 모아보기. 없는 항목은 빈 상태, 미지원은 미지원, 미확인은 unknown. 프로젝트나 전역을 혼동하지 않는다.
상세: 항목 이름/쉬운 설명/실제 파일 경로/적용 범위/원문/편집/변경 미리보기/저장/복구. 파일 존재만으로 실제 AI 적용을 단정하지 않는다.

## 구현 경계
- `manager/`: 기존 PR #35의 Electron + React/Vite/TypeScript 앱을 재사용한다. 별도 GUI이며 AI 실행·터미널·tmux 관리 엔진을 만들지 않는다. Node `process.platform`, HOME 및 공식 환경 변수를 기준으로 Windows, WSL, macOS, Linux의 현재 실행 환경을 표시한다. Windows에서 WSL Native 설정을 Windows 계정과 합치지 않는다. Codex는 `CODEX_HOME` 경로별 설정 홈을 탐색·등록·전환하되 인증 내용은 읽지 않는다.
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

## 다중 호스트 — V0.4.0

Windows 앱은 사용자가 등록한 기존 OpenSSH Host alias를 통해 macOS/Linux Native 환경에 연결할 수 있다. 새로운 원격 서버, 상시 daemon, relay, 원격 shell UI, CLI 실행 기능은 추가하지 않는다. 요청은 시간·출력량을 제한한 SSH 요청 단위로 처리한다. 실행환경 선택은 기존 상단 메뉴를 재사용하며, 호스트/계정/프로젝트 경로는 서로 다른 식별자로 유지한다.

원격 탐색은 기존 공급자 스캐너가 읽는 공식 설정 구조의 제한된 snapshot만 사용한다. 인증 파일, 세션 데이터, JSONL/SQLite 및 비밀 저장소는 읽거나 전송하지 않는다. Hook, MCP, Plugin, AI CLI 및 모델은 조회를 위해 실행하지 않는다. 원격 파일 변경은 최신 탐색 결과의 허용 경로, 경계/심볼릭 링크 확인, 동시 변경 hash, 포맷 검증, 같은 디렉터리 백업 및 복구를 적용한다. 오프라인, timeout, SSH 인증, 권한 부족, 지원 런타임 부재를 서로 구분한다.

지원되는 전체 설정 우선순위/관리자 정책 조회가 확인되지 않은 원격 기능은 미지원으로 표시한다. 원격 프로젝트 폴더 탐색, 모든 Linux 배포판의 실제 검증, 원격 Host alias 형식 확장은 검증 근거가 생길 때까지 구현 완료로 간주하지 않는다. 2026-12-01 실제 Host 검증의 상세 범위는 [V0.4.0 보고서](HARNESS_MANAGER_V0.4.0.md)에 있다.

## 사용자 데이터 보존 및 완료 기준
읽기 전용 감지는 모델 호출 없이 수행. 사용자가 지정한 경로와 실제 config override를 존중한다. 비밀값/인증 파일/개인 세션 전문은 노출·수집·편집하지 않는다. 파일 편집 전 실제 경로, diff, 문법 검증을 제공한다. 기존 미인식 필드/사용자 줄을 보존하며 동시 수정 감지, 원자적 저장, 로컬 백업·복구를 검증한다. Hook은 읽거나 편집하는 것만으로 실행하지 않는다. 앱 제거가 기존 AI 설정이나 기억 삭제로 이어지지 않는다.
M1/M2 완료는 실제 설치 환경의 OS·CLI·설정 루트 발견→Home/Project→공식 파일 열람→미리보기→저장→복구 및 앱 실행 검증으로 판단한다. 여러 Codex 홈은 각각 독립 설정 대상으로 표시하고 auth 파일은 존재 여부만 확인한다. Windows Native 검증, WSL/macOS/Linux 경로 테스트, 각 Native OS의 실사용 검증을 구분한다. 모델 호출은 실제 적용 검증에 필요하고 사용자가 선택한 경우만. 첫 사용 가능 버전을 후속 기능 때문에 지연하지 않는다.

## 이전 작업 보존
PR #10 head 8648caf60c788ded245071eac68fea3fc82d36cf, PR #26 head eb9a6bad142a151e484d40bb212387730b72c07e, PR #25 head cf7950b6c4c14e8597e4016532fca34a32c20624 는 전환 시점 기록이다. PR #14~#16 포함 기존 브랜치/증거/미완료 검증은 보존. #18~#24는 이전 계획으로 보류·재분류, #22/#23의 독립 협업 자산은 HM-06에서 참조. 기존 개발 후보에서 직접 Manager를 확장하지 않고 별도 영역으로 시작한다. 새 PR과 검증 근거를 남긴다.
