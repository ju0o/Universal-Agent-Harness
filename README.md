# Universal Agent Harness

CLI와 중앙 상태 저장소로 작업 배정·릴레이·검증·정리를 관리하는 독립 검토용 구현입니다. **현재 상태: PARTIAL_FOR_REVIEW.** Codex·Claude 실제 수정 릴레이, 세션 재개, 승인된 GitHub 테스트 연동을 확인했습니다. ASUS·Mac에서는 실제 SSH 및 정리를 Mock Worker로 검증했습니다. 전체 소스 독립 승인과 운영 적용은 별도입니다.

Node.js 22.22 이상에서 저장소 내부만 사용합니다.

```powershell
npm ci --ignore-scripts --no-audit --no-fund
npm test
npm run demo
npm start -- status
npm start -- help
```

demo는 `.harness/`에 새 mock 프로젝트를 만들고 병렬 작업, QA 실패→수정→재검증, 의존 작업 실행을 보여 줍니다. 실제 AI 호출·GitHub 쓰기는 없습니다. 테스트가 끝난 demo 상태와 로그는 검토용으로 보존합니다.

- [최신 제출 보고서](docs/stabilization/REPORT.md): 실제 실행, 설정 차이 조사, 측정과 남은 검증
- [이전 실제 연동 보고서](docs/integration/REPORT.md): 승인된 테스트 저장소 연동
- [최신 CLI 사용·복구](docs/integration/OPERATIONS.md), [독립 검토 요청](docs/integration/REVIEW_REQUEST.md)
- [최초 보고서](docs/REPORT.md), [57개 검사 기준 보고서](docs/followup/REPORT.md): 보존된 이전 단계
- [요구사항](docs/PRD.md), [구조](docs/ARCHITECTURE.md), [데이터 관계](docs/schema.dbml), [WBS](docs/WBS.md)
- [환경 조사](docs/PHASE0.md), [설치·사용·복구](docs/OPERATIONS.md)

개발 의존성만 설치하며 런타임은 Node 내장 모듈을 사용합니다. 전역 설치·상주 서비스·스케줄러·Electron·GitHub Actions는 없습니다.

실제 실행은 명시적인 격리 테스트 프로필에서 사용합니다. `run-isolated <config.json>`은 현재 Claude 전용이며 Codex 릴레이는 `evals/codex-relay-live.mjs`로 검증했습니다. `run`과 `demo`는 mock입니다. `projects`, `workers`, `tree`, `session`, `worker-logs`, `decisions`, `board`로 프로젝트·실행·로그·판단 대기를 찾고 `delivery`로 구현·검증·병합·배포를 구분합니다. Codex·Claude 세션 재개는 별도 격리 프로필의 명시적 세션 ID로 확인했습니다. 일반 역할 실행은 일회성 세션이며 기존 개인 세션에 붙지 않습니다.

이전 환경 비교에서 Codex 설정 2개가 달랐습니다. 현재 백업과의 차이는 특정 Orca 작업 디렉터리의 신뢰 항목 제거와 데스크톱 표시 모드 변경으로 확인했지만 최초 기준부터의 전체 차이는 복원할 수 없습니다. 환경 전체 미변경 PASS를 주장하지 않습니다. [조사 결과와 제한](docs/stabilization/REPORT.md)을 먼저 확인하십시오.
