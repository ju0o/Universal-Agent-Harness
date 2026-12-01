# Harness Manager V0.6.0 — 실제 점검 흐름 완성

기준 커밋 `a6d2c24`, 작업 브랜치 `feat/harness-manager-20261129`, Epic [#27](https://github.com/ju0o/Universal-Agent-Harness/issues/27), Draft PR [#35](https://github.com/ju0o/Universal-Agent-Harness/pull/35). WBS: [HM-07 / #36](https://github.com/ju0o/Universal-Agent-Harness/issues/36), [HM-08 / #37](https://github.com/ju0o/Universal-Agent-Harness/issues/37).

V0.7 신규 기능은 시작하지 않았다. 이번 문서는 V0.5 Inspector 보완과 V0.6 Claude Advisor 실제 점검 흐름의 완성 기록이다.

## 1. V0.5 Inspector 보완 (Dogfooding)

현재 Codex 실행 로그의 실제 경고를 Dogfooding 사례로 사용했다. 사용자 설정을 수정하지 않았고 원인을 단정하지 않았다.

- `[features].multi_agent` deprecated 경고 → 설정 구조에 해당 키가 있으면 `deprecated-config-key-candidate`(후보·정보)로 표시한다. V1 대체 동작을 계속 제어할 수 있어 삭제하지 않는다.
- `windows.sandbox_private_desktop` ignored 경고 → `ignored-config-key-candidate`(후보·정보)로 표시한다. 원인을 단정하지 않는다.
- 동일 계층 Agent Role 중복 정의 10종(explorer, lazycodex 5종, librarian, metis, momus, plan) → 설정의 `[agents.<name>]` 구조와 `agents/<name>.toml` 파일을 겹침 후보(`role-definition-overlap-candidate`)로 함께 표시한다. 실제 계정 설정에서 10개 모두 구조 검출을 확인했다. 어느 정의가 적용되는지는 Codex 로그·공식 문서 대조를 안내하고 삭제하지 않는다.
- 동일 파일 내 반복 섹션은 `duplicate-config-section-candidate`로 표시한다.
- 모든 신규 판정은 후보(certainty=candidate)이며 삭제·수정 권고를 포함하지 않는다. 실제 적용 여부는 `not-verified`를 유지한다.
- 값은 저장하지 않는다. TOML 파서는 섹션·키 구조만 읽고, 테스트는 값 문자열이 자식에 포함되지 않음을 확인한다.

## 2. Claude Advisor 실제 점검 (합성 1회, 승인됨)

동일 인증 조사는 반복하지 않았다. 기존 `claude.ai` 구독 로그인을 그대로 사용했고 API Key·신규 로그인을 강제하지 않았다.

- 실행 인자(설치 버전 `claude 2.1.332` 도움말 대조): `-p --restricted --safe-mode --strict-mcp-config --tools "" --disallowedTools * --permission-prompts none --no-session-persistence --output-format json`. `--max-turns`는 해당 버전에 없어 전달하지 않으며, `--bare`(OAuth 미사용)는 의도적으로 사용하지 않는다.
- 사전 점검 순서: 관리 정책 파일/레지스트리(HKLM/HKCU) 부재 확인 → `auth status`가 `loggedIn:true, authMethod:claude.ai`인지 확인 → `doctor`의 원격 관리 미수신 확인. 하나라도 모호하면 직접 실행을 막고 수동 흐름을 안내한다.
- 한국어 Windows의 `reg.exe` 메시지가 CP949로 나와 UTF-8 매칭이 깨지던 문제를 수정했다. `euc-kr`로도 해독해 `찾을 수 없`를 판정한다.
- 취소는 실행 id 기준으로 고정(sticky)된다. 사전 점검 단계에서 취소하면 `advisor-run-cancelled`로 끝나며 이후 모델 실행을 시작하지 않는다. 단위 테스트로 고정 취소 거부를 확인했다.
- 합성 2-자료 점검 1회를 실제 실행했다. GUI 버튼→미리보기→CLI 실행→파싱→화면 표시→사용량 확인→임시 디렉터리 정리 흐름과 동일한 `runClaudeAdvisor → parseAdvisorReport` 경로를 사용했다.
  - 미리보기: 2개 자료, 제외 0개, 예상 입력 348 tokens 추정치.
  - 실제 결과: 종료 상태 0, stdout 2,426자, stderr 0자. 파싱된 보고서는 findings 0개(동일한 합성 지침에 문제를 지어내지 않음), provider 보고 사용량 input 3 / output 108 tokens(actual). 제안 자동 실행 없음.
  - 임시 `harness-advisor-*` 잔여 0건, 실행 종료 후 취소 요청은 no-op(false).
- 이전 Codex 합성 점검 기록(27,535 input / 57 output)은 기준선으로 보존하며 반복하지 않았다.

## 3. Codex / OpenCode

- 직접 실행 제한이 확보되지 않은 공급자는 GUI에서 `수동 실행`으로 표시된다. 공급자·계정 자동 전환은 하지 않는다.
- 점검 프롬프트 복사, 공통 JSON 결과 가져오기·검증·저장, 공통 Advisor 결과 화면은 그대로 동작한다.

## 4. 결과물 보존

- V0.5.0 Portable 덮어쓰기 기록: V0.5.0 문서에 기록된 해시 `92A84212…51053AC`(94,364,812 bytes)와 현재 파일 `6626AC58…08983`(94,381,634 bytes)은 동일한 파일이 아니다. V0.6 작업 중 같은 버전 번호로 재빌드하면서 덮어썼다. 원본 백업은 없으므로 복구 불가 상태로 기록한다.
- 보호 장치: `manager/scripts/guard-release.mjs`를 `dist:win:portable` 앞에 연결했다. 같은 버전 실행 파일이 있으면 `manager/release/backup/`에 타임스탬프 사본을 남긴 뒤 빌드한다. `release/`는 gitignore된 로컬 개인용 산출이며 공개 배포가 아니다.
- V0.6.0 Portable: `manager/release/Harness-Manager-0.6.0-portable.exe`, 94,382,919 bytes, SHA-256 `FA9B5F669E681D9342927974803567C3F774BB9996F52D62503F261C5279D9F7`, 패키지 `--smoke-gui` 종료 코드 0. 이전 빌드(`A71DC461…DF2963`)는 `manager/release/backup/`에 타임스탬프 사본으로 보존된다.

## 5. 검증

| 확인 | 결과 |
|---|---|
| `npm test` | 120/120 통과, 37 suites (Inspector/Codex notice·역할 겹침, Advisor 고정 취소 포함) |
| `npm run build` | 통과 (TypeScript + Vite production bundle) |
| `electron . --smoke-gui` | loaded, 종료 코드 0 |
| 실제 계정 설정 읽기 전용 스캔 | 10개 역할 정의 구조 검출, 값 미포함 확인. 설정 파일 수정 없음 |
| Claude 합성 1회 | 위 2절 기록. 사용량 소비 발생(구독). 사용자 하네스/Memory/세션 미수집·미전송 |

독립 리뷰는 별도 리뷰어로 진행한다. PR #35는 Draft 유지, 병합·공개 전환 없음.
