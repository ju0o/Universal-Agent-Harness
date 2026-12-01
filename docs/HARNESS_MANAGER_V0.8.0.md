# Harness Manager V0.8.0 — Native AI Experience Loop

기준 커밋 `b1ccbc8`, 작업 브랜치 `feat/harness-manager-20261129`, Epic [#27](https://github.com/ju0o/Universal-Agent-Harness/issues/27), Draft PR [#35](https://github.com/ju0o/Universal-Agent-Harness/pull/35). V0.7까지의 구현과 검증을 보존하고, AI 분석과 실제 하네스 개선이 하나의 사용자 흐름으로 연결되도록 했다.

## 1. 기존 개선 기능 보완

- Advisor의 실제 분석 결과를 `proposalsFromAdvisor`로 편집 가능한 개선안(`advisor-suggestion`)에 연결했다. AI가 cited한 sourceId를 실제 파일 경로로 역추적해, 내용이 열린 단일 파일일 때만 현재 내용을 그대로 제시한다. 여러 파일·미열람·미발견이면 읽기 전용 검토안만 만든다. preserve 유지 판단이면 변경 없는 유지안을 만든다.
- 현재 관리 대상과 AI 제안을 연결한다. 경로가 스캔에서 확인되지 않으면 개선안을 만들지 않고 버린다.
- 승인 이후 내용·대상 경로·범위가 바뀌면 승인을 무효화한다. 승인 시점의 초안·경로·범위를 스냅샷으로 고정하고, 편집이 생기면 초안 상태로 되돌린다. 적용 시 스냅샷과 다시 비교한다.
- 외부 파일 변경 발견 시 최신 내용을 다시 읽어 비교하고 다시 승인받는다. 다르면 덮어쓰지 않고 최신 내용을 보여준다.
- 신규 파일 생성에도 동일한 확인을 적용한다. 승인 후 같은 경로에 파일이 생겼으면 승인을 해제한다. 생성 실패·경로 문제는 기존 `createManaged` 범위 검사가 그대로 막는다.
- 기존 파일 복구에도 동일한 범위 확인을 적용한다. 현재 탐색 범위에 대상이 없으면 복구하지 않는다.
- 전역과 프로젝트의 동일 지침을 단순 중복으로 간주해 제거하지 않는다. 범위가 다르면 통합안을 만들지 않고 직접 검토안만 제시한다.
- 기존 Inspector 분석 로직을 `collectInspectorFiles`로 공유한다. StaticInspector와 ImprovementPanel이 같은 함수를 사용하며, 별도 복제본을 남기지 않았다.

## 2. Experience Analyzer

`manager/electron/experience.ts`가 사용자가 선택한 자료만 정적으로 분석한다.

- 분석 대상: 반복 작업(여러 기억의 공통 문단), 반복 오류(실패 표현 줄), 오래된 기억(180일), 모순 후보(부정어 제거 후 동일 문장), 미해결 메모. 전체 세션 기록을 수집하지 않으며, 체크한 Memory 파일과 직접 쓴 메모만 본다.
- Memory를 사실로 가정하지 않는다. 모든 후보에 근거·불확실성·제안 방향을 붙인다. 성공 판정은 하지 않는다.

## 3. AI 기반 개선안 생성

- 기존 Native AI Advisor를 그대로 사용한다. 별도 API Key·신규 로그인·자체 서버를 요구하지 않는다. 경험 후보는 `memory` 종류 자료로 Advisor 미리보기에 추가된다.
- AI가 경험과 기존 하네스를 비교해 제안하면, 그 finding을 위 1항의 연결 규칙으로만 개선안으로 만든다. 유지가 적절하면 유지안을 제시한다.
- 모든 개선안에는 경험의 출처·판단 근거·기존 관련 항목·변경 내용·예상 효과·불확실성이 포함된다. AI의 파일 경로나 변경 내용을 그대로 실행하지 않는다.

## 4. 개선 루프

Memory 및 경험 선택 → 분석 자료 확인 → AI 점검 → 개선안 생성 → 사용자 검토 → 적용 → 변경 이력 → 이후 재점검.

- 재점검 비교: 같은 제안 id의 이전 기록이 있으면 카드에 이전 상태·적용 시점을 표시한다. 적용 이후 내용이 바뀌었으면 `적용 이후 변경됨 — 다시 승인 필요`를, 그대로면 `적용 결과 유지 중`을 표시한다. 개선 효과를 확인하지 않은 상태에서 성공으로 판정하지 않는다.
- 사용자 피드백과 검증 결과는 개선안 기록(`improvement-history.json`, 최대 100건)에 남는다.

## 5. 공급자별 지원

- Claude 직접 실행 구성을 재사용한다. Codex `0.172.0` `exec` 도움말을 다시 대조했다: `--sandbox read-only`, `--ephemeral`, `--ignore-user-config`(단 auth는 여전히 CODEX_HOME 사용), `--ignore-rules`, `--json`, `--output-schema`가 있다. read-only sandbox에서도 모델 생성 셸 실행과 신뢰된 프로젝트의 MCP 초기화를 배제한다고 단정할 수 없어 직접 실행은 보류하고 수동 분석 흐름을 유지한다. 동일 조사·모델 호출을 반복하지 않았다.
- OpenCode `1.19.6` `run` 도움말: `--pure`, `--format json`을 확인했다. 도구 실행 제한 플래그가 없어 직접 실행을 보류하고 수동 흐름을 유지한다.

## 6. 선택적 Harness Review Skill

- 사용자가 원할 때만 보는 초안을 제공한다. `HARNESS_REVIEW_SKILL_DRAFT`는 파일을 바꾸지 않고 전송하지 않으며, 설치 방법을 안내만 한다. 자동 설치·자동 실행·상시 Hook·무한 루프·별도 데몬을 추가하지 않았다.
- 개선 탭의 `Harness Review Skill 초안 보기` 버튼이 `new-draft` 개선안으로 주입한다. 경로 지정·승인·생성은 기존 게이트를 그대로 따른다.

## 7. UI/UX

- Inspector·Advisor·Improvement를 별도 단절 화면으로 두지 않았다. Inspector 발견 카드의 `개선안으로`, Advisor 보고서의 `개선안으로 연결`, 개선안의 경험→Advisor 전송이 탭을 오가며 이어진다. Compact UI와 8개 기능을 유지했다.

## 8. 검증

| 확인 | 결과 |
|---|---|
| `npm test` | 134/134 통과, 40 suites (경험 분석 7건, Advisor 연결 3건 포함) |
| `npm run build` | 통과 (TypeScript + Vite production bundle) |
| `electron . --improvement-test` | pass (개선안 생성 → 승인 전 적용 차단 → 승인 → 적용·백업 → 복구 + Review Skill 초안 제시, 격리 fixture) |
| `electron . --smoke-gui` | loaded, 종료 코드 0 |
| 실제 사용자 환경 읽기 전용 분석 | 격리 fixture로 검증. 실제 사용자 설정 변경 없음 |
| Packaged Portable `--smoke-gui` | 종료 코드 0 (아래 결과물 참조) |

## 9. 결과물

- V0.8.0 Portable: `manager/release/Harness-Manager-0.8.0-portable.exe`, Windows x64, 94,397,459 bytes, SHA-256 `F5350EB30C4EE03F050C01CB695B821DBA7D06332D3E582ECF0957424D470BDF`, 패키지 `--smoke-gui` 종료 코드 0.
- 기존 0.7.0 Portable과 `release/backup/` 사본은 보존한다.
- 독립 리뷰는 사용 가능한 리뷰어로 진행하고, PR #35는 Draft 유지, 병합·공개 전환 없음.
