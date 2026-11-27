# ChatGPT 독립 검토 요청

이 저장소의 구현자는 자체 검증 결과를 제출합니다. 이 문서는 **독립 검토 요청**이며 독립 승인 결과가 아닙니다. 현재 상태는 PARTIAL_FOR_REVIEW입니다. 기존 Orca·프로젝트·설정·보드에 적용하지 마십시오.

검토 대상은 최종 제출 커밋의 runtime/, evals/, docs/입니다. [보고서](REPORT.md), [요구사항](PRD.md), [WBS](WBS.md), [실제 증거](evidence/)를 먼저 대조하십시오. 커밋은 로컬에만 있으며 push/PR 생성은 하지 않았습니다.

검토 질문:

1. SQLite 배정 트랜잭션, 전체/프로젝트 슬롯, canonical Issue 유일성, Controller/worker 리스가 경쟁·재시작에서 중복 실행을 막는가?
2. stale 결과·ACK 재전송·종료 확인 전 재배정·반복 QA 실패 처리에 빠진 경로가 있는가?
3. 사용자 명령과 실제 검증이 분리되며, 판단 대기 작업만 멈추는가?
4. GitHub allowlist·Outbox·uncertain 복구·최신 상태 coalescing·동시 sync·카드 drift 복구가 실제 API에서도 성립하는가? mock transport의 한계는 무엇인가?
5. Context 경로·프로젝트·역할·작업 격리에 symlink/대소문자/길이/이전 결과 누출이 있는가?
6. resource ledger의 검증과 temp/worktree 정리가 충분한가? 미구현 Windows Job Object/POSIX group/원격 Supervisor 때문에 실제 실행을 계속 막아야 하는가?
7. null 비용, 실제 provider 제한, 세션 재개가 구현 설명보다 과장되어 있지 않은가?
8. 보고서가 미구현/미검증/실패를 구별하는가? 최종 코드와 tests-final/source-manifest가 일치하는가?

검토자는 발견 사항을 심각도, 파일/줄, 재현 조건, 영향, 권장 수정, 필요한 재검증으로 기록해 주십시오. mock 통과를 실제 API 또는 독립 QA 통과로 바꾸지 마십시오. 적용 승인은 사용자에게 남깁니다.

우선 적용 보류 조건: 세 CLI 실작업 인증·컨텍스트·권한·재개 검증, 소유 프로세스 트리의 강제 종료/Controller crash 후 회수, 실제 원격 PC, 지정 테스트 보드 Issue/PR/Projects 및 미디어 쓰기, 남은 시험 폴더 정리.
