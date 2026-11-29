# Harness Manager WBS

Master Epic #27. 제품 정의: [HARNESS_MANAGER_PRD.md](HARNESS_MANAGER_PRD.md).

| 단계 | Issue | 목표 | 선행 |
|---|---|---|---|
| M0 | #27 | 제품 전환, 구 자산 보존 및 신규 WBS | 없음 |
| M1 | #28 HM-01 | Claude Code 실제 읽기 전용 Scan & Explore 및 Compact UI | M0 |
| M2 | #29 HM-02 | 공식 파일 편집/생성/검증/복구, 첫 실사용 후보 | HM-01 |
| M3 | #30 HM-03 | 실제 적용 범위와 충돌 분석 | HM-01/02 |
| 확장 | #31 HM-04 | Codex/OpenCode 지원, OS 매트릭스 | Claude 핵심 흐름 |
| M4 | #32 HM-05 | 선택적 공유 자산 및 Identity | M2 |
| M5 | #33 HM-06 | 기존 독립 Orchestration 선택 연결 | M2, 기존 자산 |

M1 → M2를 우선 완료한다. M3/공급자 확장은 계약 확정 뒤 독립 범위 병렬 가능, M4/M5는 기본 Manager를 지연하지 않는다. 구현/자동검사/실제 사용/배포를 분리하여 기록. 소유 프로세스 정리, 기존 미커밋/미병합 보존. 기존 운영 환경 변경, 기본 브랜치 병합, 배포는 별도 승인. 필요하지 않은 새 에이전트 생성·반복 승인·비용 발생을 피한다.
