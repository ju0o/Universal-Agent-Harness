# Harness Manager WBS

Master Epic #27. 제품 정의: [HARNESS_MANAGER_PRD.md](HARNESS_MANAGER_PRD.md).

| 순위 | Issue | 목표 | 현재 구현/증거 | 남은 완료 기준 |
|---|---|---|---|---|
| M0 | #27 | 제품 정의·구 자산 보존·WBS | PRD/WBS와 Draft PR #35 존재 | 범위·상태 동기화; 미병합·미배포 |
| P0 · M1 | #28 HM-01 | Windows/WSL/macOS/Linux 실행환경 구분, 공급자 설정 경로, Claude 읽기 전용 탐색 UI | PR #35의 Windows Native 앱에서 현재 환경·HOME·공식 설정 경로 표시; OS 경로 resolver 테스트 통과 | WSL/macOS/Linux에서 앱 Native 실행 검증; 사용자가 지정한 프로젝트 경로의 실사용 확인 |
| P0 · M2 | #29 HM-02 | 공식 파일 편집/생성/검증/복구 | PR #35에 경로 허용, diff, 원자 저장, 백업/복구 및 격리 fixture UI 흐름 | fixture 전체 회귀 유지; 실제 사용자 파일 최소 편집/원복은 별도 승인·검증 |
| P1 · M3 | #30 HM-03 | 실제 적용 범위와 충돌 분석 | PR #35에 Claude 설정 우선순위/충돌 진단 | Codex/OpenCode 적용 규칙과 unknown 상태를 공급자별 근거로 확장 |
| P0 · HM-04 | #31 | Codex 다중 `CODEX_HOME` 발견·등록·전환·설정 관리, OpenCode 지원 및 OS 경로 검증 | 실제 Windows Codex 홈 선택/스캔 전환 UI 통과; 환경변수 제외 5개 홈, 포함 6개 홈 발견; 등록/해제 로직 단위 테스트 | 폴더 선택 등록 UI 직접 실행; WSL/macOS/Linux Native 앱 실행 및 각 OS 복수 홈 확인 |
| P2 · M4 | #32 HM-05 | 선택적 공유 자산 및 Identity | 미착수 | 명시적 공유/해제와 프로젝트 격리; 기본 기능 지연 금지 |
| P2 · M5 | #33 HM-06 | 독립 Orchestration 선택 연결 | 기존 실행 자산 보존, Manager 연결 미착수 | 요청된 경우에만 기존 자산 경로/상태 안내와 선택 실행; Manager와 독립 동작 |

현재 우선순위는 OS별 실행환경·설정 경로를 구분한 다음, Codex의 여러 `CODEX_HOME`을 사용자가 등록·전환해 각 공식 설정을 관리하는 것이다. 기존 탐색 UI, 편집/백업/복구, Claude·OpenCode 기능을 재사용한다. Windows Native 앱 UI/실제 설정 루트와 경로 resolver 테스트는 확인했으며 WSL Native 실행, macOS/Linux Native 실행은 미검증이다. 앱은 tmux 세션·창·Pane이나 AI를 자동 생성하지 않는다. 구현/자동검사/실제 사용/배포를 분리하고 미커밋·미병합 자산을 보존한다. 기본 브랜치 병합·배포는 이 작업 범위가 아니다.
