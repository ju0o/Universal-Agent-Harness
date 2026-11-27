# Universal Agent Harness — 독립 검토 단계

## 현재 작업 승인 — 최종 안정화 (2026-11-27)

사용자의 최신 지시에 따라 `e4ab42e43adb73670b7dbef97ddcd338d89303ae`를 보존하고 신규 기능/아키텍처 확장 없이 안정화한다. `ju0o/Universal-Agent-Harness`의 비공개 `review/*` 기준·통합 브랜치와 이번 Orca 작업자의 `ju0o/uah-final-*` 개발 브랜치 push, 기존 Issue #1~#9 갱신, 관련 Bug Issue 및 Draft PR 등록은 승인되었다. 기존 테스트 저장소/Project 6의 승인된 합성 검증도 유지한다. 운영 보드·프로젝트 변경, main push/병합, 배포, Actions 실행은 금지한다. 아래 이전 단계의 push 제한보다 이 최신 승인이 우선한다.

작업 범위와 소유권은 `docs/final-stabilization/HANDOFF.md`를 따른다. 실제 WSL 4개 실패를 timeout 확대·SKIP·내구성 약화로 숨기지 않는다. 각 작업자는 자기 Worktree와 명시적 소유 파일만 수정한다. 기존 보존 파일/캐시/검토 Worktree를 유지한다.

최신 승인 범위(2026-11-27): 별도 `UAH-Ubuntu-24.04`와 ASUS/Mac 테스트 CLI 도구·Worker 설치는 허용된다. 기존 Windows/Orca 전역 환경과 운영 프로젝트는 유지한다. 상세 현황은 `docs/cli-environment/REPORT.md`와 `WBS.md`에 있다. 원격 push는 별도 사용자 승인 전 금지하며, 원격 SSH Git bundle 전달은 테스트 동기화로 승인되었다. 기존 70개 검사를 유지하고 실제/Mock/platform skip을 구분한다. 아래 이전 단계의 설치 제한을 이번 신규 테스트 환경 설치 승인까지 확대 해석하지 않는다.

MainPC에서는 `C:\Users\user\AGENTS.md`를 사용자 정책의 정본으로 읽는다. 플랫폼 지침과 사용자의 현재 작업 범위가 우선한다.

- 현재 단계는 독립 구현·검증이며 `PARTIAL_FOR_REVIEW`를 유지한다. 기존 Orca, 다른 프로젝트, 개인 세션과 전역 설정을 변경하지 않는다.
- `.jutell.json`과 `.agents/skills/beginner-bridge/SKILL.md`가 있으면 읽는다. 현재 두 파일이 없으므로 활성 프로필을 추정하거나 생성하지 않는다.
- 작업 전 Git 상태와 공통 Git 디렉터리의 소유권 기록을 확인한다. 기존 dirty/ignored 자료와 다른 작업의 변경을 보존한다.
- 실제 쓰기가 허가된 테스트 저장소·보드가 없으면 GitHub는 읽기 전용과 mock으로 검증한다. 이번 승인 대상은 `ju0o/uah-integration-test-20261127`과 `ju0o`의 비공개 Project 6뿐이다. 합성 코드·이미지, Issue 최대 3개, Draft PR 최대 2개 및 필드/상태 복구가 승인되었다. 해당 테스트 저장소의 Actions는 비활성화한다. 운영 쓰기·병합·삭제·배포·유료 구매·자동 시작 서비스·전역 설치는 하지 않는다.
- 세 CLI의 결과 형식·인증·사용량·종료 동작을 동일하다고 가정하지 않는다. Mock 응답, 실제 OS 프로세스, 실제 모델 호출을 구분한다.
- 테스트 성공 조건을 낮추지 않는다. 기준 커밋 1a20b718의 기존 64개 회귀 검사를 유지하고 실제 실행 실패도 증거로 남긴다.
- 프로세스 회수는 확인된 소유권과 프로세스 인스턴스를 기준으로 한다. 숫자 PID만으로 다른 프로세스를 종료하지 않는다.
- 미커밋·미병합 변경, 검토 자료, 사용자 보존 지시가 있는 파일은 삭제하지 않는다. 기존 Cleanup BLOCKED 3개 파일은 재삭제·우회를 시도하지 않는다.
- 자격 증명·개인 세션·전역 설정 원문을 제출 자료에 포함하지 않는다.
- 적용은 독립 검토와 사용자 승인 이후 별도 단계다. 상태·실패·미검증 사항은 쉬운 한국어로 보고한다.

최초 보고서는 `docs/REPORT.md`, ebfaee70 보고서는 `docs/followup/REPORT.md`, 최신 실제 연동 보고서는 `docs/integration/REPORT.md`를 읽는다. 이전 증거를 이번 결과로 덮어쓰지 않는다. 기존 승인만으로 운영 적용을 승인받았다고 해석하지 않는다.

최종 통합 안정화의 증거와 제한은 `docs/stabilization/REPORT.md`에 있다. 실제 원격 SSH/OS 검증과 Mock 원격 Worker를 구분한다. OpenCode 사용 한도를 반복 호출로 확인하지 않는다.
