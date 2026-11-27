# Universal Agent Harness

CLI와 중앙 상태 저장소로 작업 배정·릴레이·검증·정리를 관리하는 독립 검토용 구현입니다. **현재 상태: PARTIAL_FOR_REVIEW.** 승인된 비공개 테스트 대상에서 실제 Claude 수정·QA 릴레이와 GitHub 연동을 확인했습니다. 운영 적용과 원격 PC 검증은 남아 있습니다.

Node.js 22.22 이상에서 저장소 내부만 사용합니다.

```powershell
npm ci --ignore-scripts --no-audit --no-fund
npm test
npm run demo
npm start -- status
npm start -- help
```

demo는 `.harness/`에 새 mock 프로젝트를 만들고 병렬 작업, QA 실패→수정→재검증, 의존 작업 실행을 보여 줍니다. 실제 AI 호출·GitHub 쓰기는 없습니다. 테스트가 끝난 demo 상태와 로그는 검토용으로 보존합니다.

- [최신 제출 보고서](docs/integration/REPORT.md): 실제 연동, 실패, 증거, 남은 검증
- [최신 CLI 사용·복구](docs/integration/OPERATIONS.md), [독립 검토 요청](docs/integration/REVIEW_REQUEST.md)
- [최초 보고서](docs/REPORT.md), [57개 검사 기준 보고서](docs/followup/REPORT.md): 보존된 이전 단계
- [요구사항](docs/PRD.md), [구조](docs/ARCHITECTURE.md), [데이터 관계](docs/schema.dbml), [WBS](docs/WBS.md)
- [환경 조사](docs/PHASE0.md), [설치·사용·복구](docs/OPERATIONS.md)

개발 의존성만 설치하며 런타임은 Node 내장 모듈을 사용합니다. 전역 설치·상주 서비스·스케줄러·Electron·GitHub Actions는 없습니다.

실제 실행은 `run-isolated <config.json>`의 명시적인 Windows 테스트 프로필에서만 사용합니다. `run`과 `demo`는 mock입니다. `projects`, `workers`, `tree`, `session`, `worker-logs`, `decisions`, `board`로 프로젝트·실행·로그·판단 대기를 찾습니다. Provider 세션 자체의 재개는 아직 지원하지 않습니다.

이번 환경 비교는 12개 중 10개가 일치했고 Codex 설정 2개는 이전 기준과 달랐습니다. 변경 주체가 확인되지 않아 환경 전체 미변경 PASS를 주장하지 않습니다. [환경 차이와 제한](docs/integration/FAILURES.md)을 먼저 확인하십시오.
