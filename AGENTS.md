# Universal Agent Harness — 독립 검토 단계

> **2026-11-29 제품 피벗 — Harness Manager (신규 정본).** 기존 공식 AI 업무 환경을 사람이 탐색·편집·관리하는 Native-first 로컬 도구로 전환한다. [신규 제품 정의](docs/HARNESS_MANAGER_PRD.md) · [신규 WBS](docs/HARNESS_MANAGER_WBS.md) · [Epic #27](https://github.com/ju0o/Universal-Agent-Harness/issues/27). 아래 내용은 이전 제품 방향 및 기존 구현 기록으로 보존한다. 이전 #18~#24의 자체 Passive 확장은 신규 기본 범위가 아니다. 기존 실행 자산은 독립 Orchestration에 보존한다. 첫 작업 #28. 이번 변경은 문서/계획 전환이며 코드 구현이나 병합·배포를 뜻하지 않는다.


> **2026-11-28 제품 방향:** 새 작업은 [제품 정의](docs/PRODUCT_DEFINITION.md)와 [#18](https://github.com/ju0o/Universal-Agent-Harness/issues/18)을 먼저 확인한다. #19가 첫 설계/코드 분류 작업이다. Passive Harness와 Active Orchestration의 독립 설치 및 선택 호출을 기준으로 한다. 아래 기존 정책과 증거는 보존하며, 과거 설치·실행 승인을 신규 작업 승인으로 확대하지 않는다. 이번 문서 정리는 구현/병합/배포 승인이 아니다.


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
