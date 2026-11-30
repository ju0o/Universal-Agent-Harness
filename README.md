# Universal Agent Harness

> **2026-11-29 제품 피벗 — Harness Manager (정본).** 기존 공식 AI 업무 환경을 사람이 탐색·편집·복구하는 Native-first 로컬 앱으로 관리한다. [제품 정의](docs/HARNESS_MANAGER_PRD.md) · [신규 WBS](docs/HARNESS_MANAGER_WBS.md) · [Epic #27](https://github.com/ju0o/Universal-Agent-Harness/issues/27). 구현은 [Draft PR #35](https://github.com/ju0o/Universal-Agent-Harness/pull/35)에서 진행 중이며 미병합·미배포다. 이전 #18~#24의 자체 Passive 확장은 신규 기본 범위가 아니다. 기존 실행 자산은 독립 Orchestration으로 보존한다.


> **이전 제품 방향 기록 (2026-11-28).** Passive Harness와 Active Orchestration 분리 설계의 당시 기준입니다. 현재 정본과 작업 상태는 위 Harness Manager PRD/WBS 및 Draft PR #35를 따릅니다.

## Harness Manager 빠른 시작

Windows에서 기존 앱을 실행하려면 다음을 사용합니다. 현재 구현 브랜치와 PR #35는 Draft이며, 미병합·미배포입니다.

```powershell
Set-Location manager
npm install --no-audit --no-fund
npm start
```

앱은 실행된 OS의 공식 설정 경로를 탐색하며 tmux나 AI CLI를 자동 실행하지 않습니다. 기존 CLI 환경의 계정 분리는 `docs/cli-environment/` 아래 ACCOUNTS, TMUX, QUICKSTART 및 HANDOFF 문서를 참고하세요.

## 이전 Orchestration 구현 및 검증 기록

아래 CLI·상태 저장소 안내는 이전 독립 협업 도구의 기록이며 Harness Manager가 AI를 실행한다는 뜻이 아닙니다.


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
