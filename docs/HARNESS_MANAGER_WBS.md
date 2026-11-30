# Harness Manager WBS

Master Epic #27. 제품 정의: [HARNESS_MANAGER_PRD.md](HARNESS_MANAGER_PRD.md).

| 순위 | Issue | 목표 | 현재 구현/증거 | 남은 완료 기준 |
|---|---|---|---|---|
| M0 | #27 | 제품 정의·구 자산 보존·WBS | PRD/WBS와 Draft PR #35 존재 | 범위·상태 동기화; 미병합·미배포 |
| P0 · M1 | #28 HM-01 | Windows/WSL/macOS/Linux 실행환경 구분, 공급자 설정 경로, Claude 읽기 전용 탐색 UI | Windows GUI에서 Windows Native와 연결한 WSL Native 대상을 구분. WSL 홈 연결→대상 선택→Claude 설정 스캔 GUI 흐름 통과. 별도 worker로 탐색하며 CLI/MCP 명령은 실행하지 않음. WSL UNC에서 Claude/Codex/OpenCode 설정을 한 번씩 읽기 전용 스캔함 | 현재 WSL에 인식된 공급자 설정 파일은 없음. WSL CLI 실행/버전/인증, macOS/Linux Native Manager, WSL 프로젝트 경로 실사용은 미검증 |
| P0 · M2 | #29 HM-02 | 공식 파일 편집/생성/검증/복구 | 격리 fixture GUI에서 파일 열람→diff→저장→재열기→복구와 디스크 원문 복원을 검증. 원자 저장, 해시 충돌 거절, 백업 및 형식 검사 테스트 통과 | 실제 사용자 설정 쓰기는 수행하지 않음. 발견된 모든 공식 항목의 생성/삭제 UI와 공급자별 설정 의미 검증은 미완료; 파일별 허용 범위와 비활성화 의미를 완성 |
| P1 · M3 | #30 HM-03 | 실제 적용 범위와 충돌 분석 | Claude 설정 레이어 우선순위/충돌 진단 유지; Windows GUI의 WSL 설정 레이어 읽기는 worker에서 수행 | Claude Native 실제 적용 미확인. Codex/OpenCode 우선순위와 충돌은 확인되지 않은 상태로 남기며 공식 근거가 생긴 범위만 구현 |
| P0 · HM-04 | #31 | Codex 다중 `CODEX_HOME` 발견·등록·전환·설정 관리, OpenCode 지원 및 OS 경로 검증 | Windows GUI에서 기본 `.codex`, `.codex-apple`, `.codex-team`을 포함한 다중 홈 탐색 및 스캔 전환 통과. 인증 파일 내용은 열지 않고 존재 여부만 받음. WSL Native 기본 `.codex`는 경로 분리됨 | 다른 기존/레거시 프로필도 발견 목록에 보임. 등록 폴더 선택 UI 직접 동작, WSL Native Codex CLI 인증 및 macOS/Linux Native UI는 미검증. 공급자별 생성/삭제 흐름 미완료 |
| P2 · M4 | #32 HM-05 | 선택적 공유 자산 및 Identity | 미착수 | 명시적 공유/해제와 프로젝트 격리; 기본 기능 지연 금지 |
| P2 · M5 | #33 HM-06 | 독립 Orchestration 선택 연결 | 기존 실행 자산 보존, Manager 연결 미착수 | 요청된 경우에만 기존 자산 경로/상태 안내와 선택 실행; Manager와 독립 동작 |

현재 Windows GUI는 Windows 설정 홈과 명시 연결한 WSL 파일 경로를 구분한다. `codex1/2/3`는 Windows CLI 래퍼의 `.codex`/`.codex-apple`/`.codex-team` 설정 홈을 사용하며 Linux Native Codex와 같은 계정으로 취급하지 않는다. WSL Native 홈 연결과 Claude 설정 읽기 흐름을 GUI에서 검증했고, 직접 읽기 전용 스캔에서 `.claude`, `.codex`, `.config/opencode` 아래 Manager가 인식한 공식 설정 파일은 발견되지 않았다. 기존 인수인계에 기록된 CLI 경로는 UI 참고 정보이며 현재 실행·버전 확인 증거가 아니다. Codex Windows 프로필 선택 및 격리 편집/저장/복구도 검증했고 실제 사용자 설정은 변경하지 않았다. 모든 기능의 CRUD 완성, 실제 적용, WSL CLI 인증, macOS/Linux Native 앱 검증은 아직 남아 있다. 앱은 tmux 세션·창·Pane이나 AI를 자동 생성하지 않는다. 기본 브랜치 병합·배포는 이 작업 범위가 아니다.
