# Harness Manager V0.7.0 — Harness Improvement

기준 커밋 `63a5bf7`, 작업 브랜치 `feat/harness-manager-20261129`, Epic [#27](https://github.com/ju0o/Universal-Agent-Harness/issues/27), Draft PR [#35](https://github.com/ju0o/Universal-Agent-Harness/pull/35). WBS: [HM-07 / #36](https://github.com/ju0o/Universal-Agent-Harness/issues/36), [HM-08 / #37](https://github.com/ju0o/Universal-Agent-Harness/issues/37).

V0.6의 구현과 검증 결과를 보존했다. 인증 조사와 합성 모델 호출은 반복하지 않았다. 실제 모델 호출 검증은 사용자가 GUI에서 직접 점검 버튼으로 진행한다.

## 1. V0.6 실제 사용 흐름 보완

- GUI 흐름(점검 범위 선택 → 전송 자료 미리보기 → 실행 → 결과 파싱·표시 → 사용량 확인 → 기록 열람)은 V0.6에서 연결된 그대로 유지한다. 모델 없이 검증 가능한 부분은 합성 fixture로 검증했다.
- 사용량 표시는 공급자의 캐시 항목을 응답 토큰과 분리했다. `parseAdvisorReport`가 `usage.cache_creation_input_tokens`·`cache_read_input_tokens`를 별도 필드로 보관하고, UI는 `캐시 생성 X · 캐시 읽기 Y (응답 토큰과 별도)`로 표시한다. 단위 테스트로 캐시 분리 파싱을 확인했다.
- 전송 자료 미리보기·민감값 마스킹·확인 체크·취소·기록 흐름은 그대로다.

## 2. Harness Improvement 구현

Inspector와 Advisor의 발견을 실제 개선안으로 연결한다. 개선안은 결정적 정적 규칙(`manager/electron/improvement.ts`)으로 생성하며, AI 호출 없이 확인할 수 있는 항목은 모델을 사용하지 않는다.

- 기존 Context, Skills, Rules, Roles 개선: `fix-reference` 안이 현재 파일 내용을 그대로 제시하고 사용자가 직접 고치도록 한다.
- 중복 지침 통합: `merge-duplicate` 안이 공유 문단을 남길 파일 1곳에만 두고 나머지 파일에서 제거하는 초안을 만든다.
- 신규 Skill·Rule·Role 초안 생성: 탐색 범위 밖 참조(`reference-not-in-inventory`)에 한해 `new-draft` 안으로 경로·내용을 사용자가 정해 만든다. 기존 생성·검증 흐름을 재사용한다.
- 적용 범위 변경: 안 자체는 범위를 바꾸지 않는다. 범위 판단이 필요하면 검토용으로만 제시한다.
- 불필요한 설정과 Hook 정리 제안: 만들지 않는다. deprecated/ignored/역할 겹침 후보는 `keep-and-verify` 안으로 유지 의견을 제시하고 변경 대상을 비워 둔다.
- AI가 무조건 변경·추가를 강제하지 않는다. 유지가 적절하면 유지 안을 제시하고, 어떤 안도 자동 적용하지 않는다.

## 3. 개선안 구조

모든 개선안은 다음을 포함한다.

- 발견한 문제와 판단 근거(Inspector finding 요약·증거)
- 대상 공급자 및 계정
- 변경 대상 실제 파일(Manager 스캔에서 확인된 경로만; 확인되지 않으면 빈 목록)
- 변경 전후 비교(편집 가능 안은 현재 내용을 전/후에 그대로 제시)
- 추천 이유와 예상 효과
- 추가 확인 필요 사항

반환된 파일 경로나 변경 내용을 그대로 실행하지 않는다. 적용은 사용자가 승인한 뒤 기존 읽기·쓰기 IPC(해시 대조·백업 우선)로만 수행한다.

## 4. 사용자 관리 흐름

개선안 선택 → 상세 확인 → 변경 내용 수정 → 승인 또는 보류·반려 → 적용 → 변경 이력 확인 → 복구.

- 기존 파일 편집, 동시 변경 확인(`simultaneous-change` 거부), 백업, 복구 인프라를 재사용한다.
- 승인 이후 대상 파일이 바뀌면 최신 내용을 다시 읽어 비교하고 덮어쓰지 않는다.
- 사용자 승인 전에는 실제 하네스를 변경하지 않는다. 적용 버튼은 승인 상태에서만 활성화된다.
- 변경 이력은 사용자 데이터(`improvement-history.json`, 최대 100건)에 보관한다.

## 5. 실제 Codex 문제 활용

V0.6 dogfooding 후보를 초기 검증 대상으로 연결했다.

- `deprecated-config-key` / `ignored-config-key` / `role-definition-overlap` / `duplicate-config-section` 발견은 `keep-and-verify` 안으로 유지 의견을 제시한다. 실제 파일·계정·범위·근거를 함께 표시한다.
- 역할 파일명과 설정 내 역할 정의를 구분한다. 이름이 같다는 이유로 실제 충돌을 확정하지 않으며 자동 삭제하지 않는다.

## 6. Codex / OpenCode Advisor (도움말만 대조, 모델 미호출)

- Claude 직접 실행 구성을 기준으로 삼는다. Codex와 OpenCode도 기존 인증 사용 방안을 독립 검토했다.
- Codex `0.172.0` `exec` 도움말: `--sandbox read-only|workspace-write|danger-full-access`, `--ephemeral`, `--ignore-user-config`(단, auth는 여전히 CODEX_HOME 사용), `--ignore-rules`, `--json`, `--output-schema`, `--dangerously-bypass-approvals-and-sandbox`, `--dangerously-bypass-hook-trust`를 확인했다. read-only sandbox에서도 모델 생성 셸 실행과 신뢰된 프로젝트의 MCP 초기화를 배제한다고 단정할 수 없어 직접 실행은 보류하고 수동 분석 흐름을 유지한다. 별도 API Key·신규 로그인을 강제하지 않으며 다른 계정으로 자동 전환하지 않는다.
- OpenCode `1.19.6` `run` 도움말: `--pure`(외부 플러그인 제외), `--format json`을 확인했다. 도구 실행 제한 플래그가 없어 직접 실행은 보류하고 수동 흐름을 유지한다.
- 두 공급자 모두 Inspector와 수동 분석 결과 가져오기는 정상 동작한다. 동일 합성 실험을 반복하지 않았다.

## 7. UI/UX

- 8개 기능 대시보드와 Advisor 구조를 유지하고 `개선` 탭을 추가했다.
- 개선안은 문제별 카드로 보이고 상세 화면에서 근거·변경 전후·예상 효과를 확인한다. 설정 원문을 직접 이해해야만 쓸 수 있는 화면을 지양하고, 근거·범위·확신·해결 경로를 카드에 함께 둔다.

## 8. 검증

| 확인 | 결과 |
|---|---|
| `npm test` | 126/126 통과, 38 suites (개선 엔진 5건, 캐시 분리 1건 포함) |
| `npm run build` | 통과 (TypeScript + Vite production bundle) |
| `electron . --improvement-test` | pass (합성 중복 → 개선안 생성 → 승인 전 적용 차단 → 승인 → 적용·백업 → 복구, 격리 fixture) |
| `electron . --smoke-gui` | loaded, 종료 코드 0 |
| 실제 사용자 환경 읽기 전용 분석 | 격리 fixture로 검증. 실제 사용자 설정 변경 없음 |
| Packaged Portable `--smoke-gui` | 종료 코드 0 (아래 결과물 참조) |

## 9. 결과물

- V0.7.0 Portable: `manager/release/Harness-Manager-0.7.0-portable.exe`, Windows x64, 94,389,962 bytes, SHA-256 `97342B5316BA712DAA3A1A48E28BB42E592D00A4B32EE523A7227CED37A3FC99`, 패키지 `--smoke-gui` 종료 코드 0. 리뷰 지적(새 초안 승인 게이트) 반영 후 최종 코드로 재빌드했다. 이전 0.7.0 빌드 사본은 `manager/release/backup/`에 타임스탬프 사본으로 보존된다.
- 기존 0.6.0 Portable과 `release/backup/` 사본은 보존한다. `guard-release.mjs`가 같은 버전 덮어쓰기 전 백업을 남긴다.
- 독립 리뷰는 사용 가능한 리뷰어로 진행하고, PR #35는 Draft 유지, 병합·공개 전환 없음.
