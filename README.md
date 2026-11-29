# Universal Agent Harness

> **2026-11-29 제품 피벗 — Harness Manager (신규 정본).** 기존 공식 AI 업무 환경을 사람이 탐색·편집·관리하는 Native-first 로컬 도구로 전환한다. [신규 제품 정의](docs/HARNESS_MANAGER_PRD.md) · [신규 WBS](docs/HARNESS_MANAGER_WBS.md) · [Epic #27](https://github.com/ju0o/Universal-Agent-Harness/issues/27). 아래 내용은 이전 제품 방향 및 기존 구현 기록으로 보존한다. 이전 #18~#24의 자체 Passive 확장은 신규 기본 범위가 아니다. 기존 실행 자산은 독립 Orchestration에 보존한다. 첫 작업 #28. 이번 변경은 문서/계획 전환이며 코드 구현이나 병합·배포를 뜻하지 않는다.


> **신규 제품 방향 (2026-11-28) — 설계 확정, 구현 미착수.** 기존 CLI에 기본 적용되는 Passive Harness와 명시적으로 호출하는 Active Orchestration Skill을 한 저장소에서 독립 설치 가능하도록 분리합니다. 새 기준: [제품 정의](docs/PRODUCT_DEFINITION.md) · [Epic #18](https://github.com/ju0o/Universal-Agent-Harness/issues/18) · [첫 작업 #19](https://github.com/ju0o/Universal-Agent-Harness/issues/19). 아래 내용은 기존 실행 구현 및 검증 기록이며 신규 기능의 완료를 의미하지 않습니다.


CLI와 중앙 상태 저장소로 작업 배정·릴레이·검증·정리를 관리하는 독립 검토용 구현입니다. **현재 상태: PARTIAL_FOR_REVIEW.** 새 WSL의 Codex·Claude 실제 수정 릴레이와 세션 재개, MainPC·ASUS·Mac의 실제 Codex 병렬 개발을 확인했습니다. 이전 승인 GitHub 연동과 새 WSL 인증 상태는 구분합니다. 전체 소스 독립 승인과 운영 적용은 별도입니다.

Node.js 22.22 이상에서 저장소 내부만 사용합니다.

```powershell
npm ci --ignore-scripts --no-audit --no-fund
npm test
npm run demo
npm start -- status
npm start -- help
```

demo는 `.harness/`에 새 mock 프로젝트를 만들고 병렬 작업, QA 실패→수정→재검증, 의존 작업 실행을 보여 줍니다. 실제 AI 호출·GitHub 쓰기는 없습니다. 테스트가 끝난 demo 상태와 로그는 검토용으로 보존합니다.

- [최신 tmux 패널 보고서](docs/tmux-panels/REPORT.md), [한 장 사용법](docs/tmux-panels/ONE-PAGE.md), [실제 화면](docs/tmux-panels/screens/graph-history.png), [독립 검토 요청](docs/tmux-panels/REVIEW_REQUEST.md). Windows 전체 207개 중 172 PASS/35 SKIP, WSL 네 회귀 실패는 보존합니다.
- [이전 CLI 환경 보고서](docs/cli-environment/REPORT.md), [환경 사용법](docs/cli-environment/QUICKSTART.ko.md), [설치·복구](docs/cli-environment/INSTALL-RECOVERY.md)
- [이전 안정화 보고서](docs/stabilization/REPORT.md): 실제 실행, 설정 차이 조사, 측정과 남은 검증
- [이전 실제 연동 보고서](docs/integration/REPORT.md): 승인된 테스트 저장소 연동
- [최신 CLI 사용·복구](docs/integration/OPERATIONS.md), [독립 검토 요청](docs/integration/REVIEW_REQUEST.md)
- [최초 보고서](docs/REPORT.md), [57개 검사 기준 보고서](docs/followup/REPORT.md): 보존된 이전 단계
- [요구사항](docs/PRD.md), [구조](docs/ARCHITECTURE.md), [데이터 관계](docs/schema.dbml), [WBS](docs/WBS.md)
- [환경 조사](docs/PHASE0.md), [설치·사용·복구](docs/OPERATIONS.md)

하네스의 런타임은 Node 내장 모듈을 사용합니다. 새 Ubuntu에는 승인된 개발 도구를 설치했고 Agent/하네스는 전용 사용자 경로에 배치했습니다. 기존 Windows/Orca 전역 설치, 상주 서비스·스케줄러·Electron·GitHub Actions는 추가하지 않았습니다.

새 POSIX 테스트 환경의 실제 실행은 `harness start CONFIG.json`, 원격 배정은 `harness run-hosts CONFIG.json`입니다. 호스트별 계정과 소유 테스트 workspace가 필요합니다. 이전 Windows `run-isolated`는 Claude 전용이며 `run`과 `demo`는 Mock입니다. `projects`, `agents`, `tree`, `session`, `worker-logs`, `inbox`, `open`으로 프로젝트·실행·로그·판단 대기를 찾고 `delivery`로 구현·검증·병합·배포를 구분합니다. 개인 세션을 임의로 재사용하지 않습니다.

이번 환경 비교는 12개 중 10개 동일, Codex 설정 2개 변경입니다. 현재 백업에서는 하네스 외 작업 디렉터리의 신뢰 항목 추가를 확인했지만 전체 변경 원인·주체는 확정하지 못했습니다. 강제 복원하지 않았으며 환경 전체 미변경 PASS를 주장하지 않습니다. [최신 조사와 제한](docs/cli-environment/REPORT.md), [이전 표시 모드·신뢰 차이](docs/stabilization/REPORT.md)를 구분해 확인하십시오.
