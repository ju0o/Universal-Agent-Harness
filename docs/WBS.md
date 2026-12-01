# 이전 Orchestration WBS — 보존 기록

> **2026-12-01 Master WBS는 [Harness Manager WBS](HARNESS_MANAGER_WBS.md)입니다.** 최신 Local-first 핵심 로드맵은 V0.5 Inspector, V0.6 Native AI Advisor, V0.7 Harness Improvement, V0.8 Experience Loop, V1.0 Local-first Harness Manager입니다. SSH, Shared Environment(#32), Orchestration(#33)은 선택 확장으로 분류되며 V1.0 필수 조건이 아닙니다. 이 문서 아래의 작업 분해는 이전 Orchestration 구현·검토 이력 보존용이며 현재 제품 로드맵으로 사용하지 않습니다.


> **역사 기록.** 아래 작업 분해와 검증 상태는 이전 Orchestration 프로그램의 기록이다. 현재 Harness Manager WBS/제품 방향이나 신규 완료 기준으로 해석하지 않는다.


아래 표는 당시 원격 쓰기용 테스트 보드가 지정되지 않았던 이전 Orchestration 단계의 로컬 기록이다. 현재 Harness Manager의 Master WBS를 대체하지 않는다.

| ID | 작업 / 완료 조건 | 선행 | 우선순위 | 현재 상태 |
|---|---|---|---|---|
| W00 | 설치 버전·지원 명령·설정 영향·재사용 조사 | 없음 | P0 | 로컬 조사 완료, 타 PC 미접근 |
| W01 | PRD·구조·데이터·사용 흐름·WBS | W00 | P0 | 작성 |
| W02 | 중앙 상태, 슬롯, 잠금, 중복 방지 | W01 | P0 | 코드 및 로컬 SQLite 검증 |
| W03 | 릴레이, 원인별 반환, ACK, 반복 한도 | W02 | P0 | mock 통합 검증 |
| W04 | 판단 대기·독립 진행·제어 분리 | W03 | P0 | mock 통합 검증 |
| W05 | Provider 공통 컨텍스트와 실제 자동 실행 | W00,W03 | P0 | 인자/파서 구현, 실제 실행 검증 미완료 |
| W06 | GitHub Issue·PR·Projects 및 복구 | W02 | P0 | 모듈/mock + 실제 조회, 실제 쓰기 미검증 |
| W07 | Before/After·미디어 증거 등록 | W06 | P1 | 증거 형식 검사, 실제 첨부 미구현/미검증 |
| W08 | context/memory 선택과 검증 | W01 | P1 | 모듈 및 Controller 선택 주입 통합 검증 |
| W09 | 자원 소유권·정리·장애 회수 | W02 | P0 | 직접 자식/임시/dirty 보존 검사, 트리·Supervisor 미완료 |
| W10 | 상태·세션·로그·판단·안전 중단 CLI | W02,W04 | P1 | 로컬 CLI 구현, demo 검증 |
| W11 | 중앙-원격 워커 프로토콜 / SSH | W03 | P1 | 로컬 stdio 검증, 실제 원격 미검증 |
| W12 | 환경 불변·실패 주입·제출 | W02–W11 | P0 | 증거 수집, PARTIAL_FOR_REVIEW |
| W13 | ChatGPT 독립 검토 | W12 | P0 | 요청서 작성, 독립 판정 대기 |

남은 완료 기준을 삭제하거나 mock 통과로 대체하지 않는다. 기능 범위의 완료와 시험 성공을 구분한다.
