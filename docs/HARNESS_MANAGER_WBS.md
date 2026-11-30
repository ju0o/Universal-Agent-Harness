# Harness Manager WBS

Master Epic #27. 제품 정의: [HARNESS_MANAGER_PRD.md](HARNESS_MANAGER_PRD.md).

| 순위 | Issue | 목표 | 현재 구현/증거 | 남은 완료 기준 |
|---|---|---|---|---|
| M0 | #27 | 제품 정의·구 자산 보존·WBS | PRD/WBS와 Draft PR #35 존재 | 범위·상태 동기화; 미병합·미배포 |
| P0 · M1 | #28 HM-01 | Windows/WSL/macOS/Linux 실행환경 구분, 공급자 설정 경로, 실제 CLI 연결 | Windows GUI에서 Windows Native, WSL Native, `WSL → Windows CLI wrapper`를 구분. 연결된 WSL `.bash_aliases`의 리터럴 함수 경로만 읽어 래퍼 실행 파일과 별칭을 탐지. 실제 래퍼 HOME·CODEX_HOME 대상은 Windows 설정 루트; WSL Native는 별도 Linux HOME. WSL CLI 명령은 실행하지 않음. 실제 GUI 선택/탐색 흐름 통과 | MainPC Windows/WSL wrapper 흐름 검증. macOS/Linux Native Manager, ASUS 및 WSL Native CLI 인증·실행은 미검증. 원격 호스트 관리 미착수 |
| P0 · M2 | #29 HM-02 | 공식 파일 편집/생성/검증/복구 | 격리 GUI에서 열람→diff→저장→재열람→복구. 사용자/프로젝트 범위의 누락 지침 파일 생성, 공식 `skills/<id>/SKILL.md` 생성, Claude Skill 자동 호출 토글, 스캔 항목 Markdown/TOML 삭제 및 동일 폴더 백업 복구를 검증. 원자 저장, 해시 충돌 거절, JSON 형식 검사; 미발견 경로는 거절. 2026-11-30: Claude command Hook의 event/matcher/command/timeout 추가·편집·제거 UI. Helper 단위 테스트와 격리 GUI CRUD 통과(명령은 실행하지 않음). 전체 UI 흐름에서 설정/Skill 복구와 Codex 5프로필 탐색·전환 확인. |
| P1 · M3 | #30 HM-03 | 실제 적용 범위와 충돌 분석 | Claude 설정 레이어 우선순위/충돌 진단 유지; Windows GUI의 WSL 설정 레이어 읽기는 worker에서 수행 | Claude Native 실제 적용 미확인. Codex/OpenCode 우선순위와 충돌은 확인되지 않은 상태로 남기며 공식 근거가 생긴 범위만 구현 |
| P0 · HM-04 | #31 | Codex 다중 `CODEX_HOME` 발견·등록·전환·설정 관리, OpenCode 지원 및 OS 경로 검증 | Windows GUI의 다중 홈 탐색에 더해 실제 WSL `codex1/2/3` 래퍼에서 각각 선언한 Windows `CODEX_HOME`을 별칭으로 연결. 세 별칭 모두 각기 다른 설정 루트와 인증 파일 존재 확인. 인증 파일 내용과 모델 호출은 금지/미수행. 사용자 설정 탐색/편집/복구·Codex2/3 전환 흐름 통과 | OpenCode 전용 계정 탐지 여부와 macOS/Linux Native UI는 미검증. Windows/WSL wrapper 외 계정 등록/삭제는 Manager 메타데이터만 관리. WSL Native Codex 인증은 별도 |
| P2 · M4 | #32 HM-05 | 선택적 공유 자산 및 Identity | 미착수 | 명시적 공유/해제와 프로젝트 격리; 기본 기능 지연 금지 |
| P2 · M5 | #33 HM-06 | 독립 Orchestration 선택 연결 | 기존 실행 자산 보존, Manager 연결 미착수 | 요청된 경우에만 기존 자산 경로/상태 안내와 선택 실행; Manager와 독립 동작 |

2026-11-30 갱신: MainPC Windows GUI에서 Windows Native, WSL Native, 실제 셸 정의로 탐지한 WSL→Windows wrapper를 각각 표시한다. wrapper 모드에서는 Windows 사용자 설정 경로를 사용하며 WSL Native HOME과 섞지 않는다. `codex1/2/3` 별칭·실행 파일·세 CODEX_HOME 매핑을 현재 `.bash_aliases`에서 읽기 전용 확인했고, GUI 프로필 선택에서 각 설정 루트로 전환했다. Codex 인증 파일은 세 경로에서 존재 여부만 확인했으며 내용은 열지 않았다. Claude/OpenCode wrapper 설정 경로 역시 실제 GUI의 홈 화면에 표시했다. CLI, hook, MCP 서버는 실행하지 않았다.

UI fixture에서 설정 편집·저장·재열람·백업 복구, 프로젝트 Skill 생성·지원되는 자동 호출 비활성화/활성화·삭제·복구까지 검증했다. 실제 사용자 설정은 변경하지 않았다. 기능별 생성/삭제 지원은 provider-scope에 제한되어 있으며 Hooks/MCP/Settings의 전용 구조 편집, 전체 provider matrix, 적용·충돌 진단, macOS/Linux Native Manager, remote hosts, 선택적 공유 자산, orchestration lineage는 미완료다. ASUS는 보류한다. tmux는 변경하지 않았다. 앱은 세션·창·Pane이나 AI를 자동 생성하지 않는다. PR #35는 Draft이며 병합·배포하지 않는다.

2026-11-30 개인용 V0.1 후보: `manager/release/Harness-Manager-0.1.0-portable.exe` (Windows x64, 94,326,031 bytes; SHA-256 `0221831850DE823B4546DF62C4DD1840374906132CB69FA9F74028067868ACEB`). Electron Builder Portable 산출 및 패키지 내부 앱 `--smoke-gui` 종료 코드 0. ASAR 130개 항목 검사에서 로컬 인수인계 문서/인증 파일 경로 패턴 0건. 72/72 단위·통합 테스트, Claude Hook/MCP GUI CRUD, Codex Agent 생성 GUI, OpenCode project MCP JSON GUI CRUD 검증. 코드 서명·전용 아이콘이 없어 SmartScreen 경고 가능. P1은 부분 완료: Codex MCP 전용 CRUD, Codex/OpenCode Hooks 관리, OpenCode 역할, 구조화 Settings 완성, 전 공급자 Memory 관리, Mac/Linux Native 및 원격·충돌·공유·Orchestration 후속 기능은 남아 있다. 개인용 실행 후보이며 공개 배포나 P1 전체 완료를 뜻하지 않는다.

2026-11-30 P1 추가: Hooks는 Claude Code 명령 Hook의 사용자/프로젝트 설정에서 event/matcher/command/timeout 생성·수정·제거를 지원(명령 미실행, 격리 GUI 검증). Tools는 Claude 프로젝트 `.mcp.json`의 stdio/HTTP/SSE 항목 추가·편집·제거, OpenCode JSON 파일의 `mcp.servers` local/remote 항목 추가·편집·제거 및 disabled 전환을 지원한다. 비밀 필드는 편집 화면에서 노출하지 않고 연결 상태는 미확인으로 표시(각각 격리 GUI CRUD 통과, 서버 미실행). JSONC 설정은 주석 보존을 위해 구조화 저장을 제공하지 않고 원본 편집을 사용한다. Roles는 Claude Markdown 흐름을 유지하고 Codex 사용자/프로젝트 `.codex/agents/<id>.toml` 생성 UI를 추가; 필수 `name`, `description`, `developer_instructions` 직렬화 및 격리 `CODEX_HOME` GUI 생성 통과. 전용 Codex 기존 Agent 편집은 원본 TOML 편집을 사용한다. Codex MCP 전용 CRUD, Codex/OpenCode Hooks 관리, OpenCode 역할, 구조화 Settings 전체 입력 UI, 모든 공급자의 Memory 관리, Mac/Linux Native·원격·충돌·공유·Orchestration 기능은 여전히 미완료/미검증이다.
