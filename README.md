# Universal Agent Harness

CLI와 중앙 상태 저장소로 작업 배정·릴레이·검증·정리를 관리하는 독립 검토용 구현입니다. **현재 상태: PARTIAL_FOR_REVIEW.** 실제 개발 에이전트·원격 PC·실제 GitHub 보드 적용은 아직 준비되지 않았습니다. Orca나 전역 설정을 바꾸지 않습니다.

Node.js 22.22 이상에서 저장소 내부만 사용합니다.

```powershell
npm ci --ignore-scripts --no-audit --no-fund
npm test
npm run demo
npm start -- status
npm start -- help
```

demo는 `.harness/`에 새 mock 프로젝트를 만들고 병렬 작업, QA 실패→수정→재검증, 의존 작업 실행을 보여 줍니다. 실제 AI 호출·GitHub 쓰기는 없습니다. 테스트가 끝난 demo 상태와 로그는 검토용으로 보존합니다.

- [제출 보고서](docs/REPORT.md): 구현 상태, 실패, 증거, 남은 검증
- [요구사항](docs/PRD.md), [구조](docs/ARCHITECTURE.md), [데이터 관계](docs/schema.dbml), [WBS](docs/WBS.md)
- [환경 조사](docs/PHASE0.md), [설치·사용·복구](docs/OPERATIONS.md)
- [독립 검토 요청](docs/REVIEW_REQUEST.md)

개발 의존성만 설치하며 런타임은 Node 내장 모듈을 사용합니다. 전역 설치·상주 서비스·스케줄러·Electron·GitHub Actions는 없습니다.
