# Harness Manager V0.9.1 — Final Stabilization (결함 수정)

기준 커밋 `ed0cc7d`, 작업 브랜치 `feat/harness-manager-20261129`, Epic [#27](https://github.com/ju0o/Universal-Agent-Harness/issues/27), Draft PR [#35](https://github.com/ju0o/Universal-Agent-Harness/pull/35), Issue [#39](https://github.com/ju0o/Universal-Agent-Harness/issues/39). V0.9까지의 구현을 보존하고 새 기능을 추가하지 않았다. V0.9.0 문서의 검증 항목은 유효하며, 아래 결함 수정과 검증 방법만 덧붙인다.

## 1. AI 초안 결함 수정

결함: `manager:advisor-draft`가 Claude CLI JSON 응답(`{"type":"result","is_error":...,"result":"..."}`)을 통째로 초안으로 반환하고 있었다. JSON envelope이 파일에 그대로 적용될 수 있는 상태였다.

수정 (`main.ts`, `advisor.ts`):

- 응답을 JSON envelope으로 파싱하고, `type === 'result'`·`is_error === false`·`result`가 문자열일 때만 그 본문을 초안으로 사용한다. fence를 벗기고 빈 본문은 버린다.
- 오류 응답·잘못된 형식·비문자열 본문은 어떤 경우에도 초안으로 만들지 않고 `advisor-draft-*` 오류로 끝낸다.
- 비정상 종료·중단·빈 stderr 등 비JSON 출력도 같은 오류로 끝낸다.
- 출력이 상한(65536자)에 닿으면 잘라 쓰지 않고 `advisor-draft-incomplete`로 끝낸다.
- `parseAdvisorDraftResult`는 순수 함수로 분리했고, V0.6에서 확인한 실제 CLI envelope 형식 그대로 fixture 8종(성공·사용량·오류·비문자열·빈 본문·fence 전용·비JSON·타입 불일치·상한 초과)으로 검증했다.

## 2. 미리보기와 전송 자료의 일치

- `main.ts`의 draft IPC가 파일을 읽을 때 스캔 허용 목록(`gateEdit`)을 거친다. 리뷰에서 지적된 읽기 범위 검사를 추가했다.
- 8,000자를 넘는 파일은 부분 수정으로 적용하지 않고 `advisor-draft-too-large`로 명시 차단한다. 잘린 입력으로 전체 파일을 덮어쓰지 않는다.
- 응답으로 온 초안이 미리보기 당시 원본과 다른 경우, UI가 `미리보기 이후 원본이 바뀌어 최신 내용으로 초안을 받았습니다`라고 알리고 승인을 요구하지 않는다(초안은 draft 상태로만 둔다).
- 민감정보 마스킹이 원본과 다른 내용을 전송했다면 UI가 `민감값이 가려져` 경고를 표시한다. 마스킹 표시(`[REDACTED…]` 등)가 그대로 남은 초안은 적용 단계에서 승인 해제와 함께 막는다. 마스킹 자체는 전송 전 프롬프트 미리보기에서 확인할 수 있다.

## 3. Memory 및 보고서 연결 검증

- Memory 종류 필터뿐 아니라 선택한 개별 파일만 전송되는지 단위 테스트로 확인했다(`advisor.test.ts`: conflicts 범위에서 memory 제외, includeMemory 시 포함, memory 점검은 memory만).
- 개선 탭에서 경험을 Advisor로 보낼 때 선택한 Memory 파일 경로를 함께 넘겨, 이후 Advisor→Improvement 연결이 실제 파일에 닿도록 했다. 경로가 확인되지 않으면 개선안을 만들지 않는다.
- 다른 공급자·계정·환경의 보고서는 연결하지 않는다. handoff 시점에 provider·codexHome·targetId를 함께 기록하고 하나라도 다르면 읽기 전용 안내만 한다.
- 과거 세션 등 연결을 확인할 수 없는 보고서는 `개선안으로 연결` 버튼을 제공하지 않는다(읽기 전용). 단위 흐름은 기존과 동일하며, 승인 후 편집 무효화·외부 변경 차단은 fixture(`invalidation-*` 단계)로 계속 검증한다.

## 4. 실제 AI 초안 검증 방법 (모델 호출 없이 검증한 범위와 사용자 검증 절차)

- 모델 호출 없이 검증한 범위: envelope 파싱 fixture 8종, 마스킹·상한·빈 응답 거부, 프롬프트 미리보기 표시, 승인·적용 게이트, 백업·복구.
- 실제 모델 응답 미검증 상태는 완료로 보고하지 않는다. 사용자가 GUI에서 직접 확인한다:
  1. 개선 탭에서 편집 가능한 개선안의 상세를 연다.
  2. `AI 초안 프롬프트 미리보기`로 전송될 내용을 확인한다.
  3. Claude 직접 실행 환경이면 `AI로 초안 작성`을 누른다(구독 소비 안내 확인). 아니면 `AI 초안 프롬프트 복사`로 기존 세션에서 분석한다.
  4. 돌아온 초안과 변경 비교(before/after)를 읽고 직접 수정한 뒤 승인한다.
  5. 승인된 내용만 적용하고, 백업 목록과 복구를 확인한다.
- Codex·OpenCode 직접 실행은 미완료로 남는다(아래 표). 수동 프롬프트 복사·결과 가져오기는 그대로 제공한다.

## 5. 공급자별 지원 현황

| 공급자 | 직접 점검 | AI 초안 직접 작성 | 수동 흐름 | 비고 |
|---|---|---|---|---|
| Claude Code | 지원 (구독 인증·정책 게이트) | 지원 (동일 게이트, 사용량 표시) | 지원 | Safe mode + tool 제한 조합 검증됨 |
| Codex 0.172.0 | 미지원 | 미지원 | 지원 (프롬프트 복사·결과 가져오기) | read-only sandbox도 명령 실행·신뢰 프로젝트 MCP 배제 미입증 |
| OpenCode 1.19.6 | 미지원 | 미지원 | 지원 (프롬프트 복사·결과 가져오기) | 도구 실행 제한 플래그 없음 |

직접 실행 미지원을 구현 완료로 보고하지 않는다. 동일 조사·실패 실험을 반복하지 않았다.

## 6. 검증

| 확인 | 결과 |
|---|---|
| `npm test` | 137/137 통과, 40 suites (envelope fixture 8종·memory 범위 포함) |
| `npm run build` | 통과 (TypeScript + Vite production bundle) |
| `electron . --improvement-test` | pass (12단계: 생성→미리보기→승인→적용·백업→복구→재승인→편집 무효화→Review Skill 초안) |
| `electron . --smoke-gui` | loaded, 종료 코드 0 |
| 실제 사용자 환경 | 읽기 전용 분석만. 실제 사용자 설정 변경 없음 |
| Packaged Portable `--smoke-gui` | 종료 코드 0 (아래 결과물 참조) |

## 7. 결과물

- V0.9.1 Portable: `manager/release/Harness-Manager-0.9.1-portable.exe`, Windows x64, 94,401,487 bytes, SHA-256 `AB25DF03F7A4ABBAC639321FB84D91DF32F1FCF8E80844E50BA4ABD21A1CCA1C`, 패키지 `--smoke-gui` 종료 코드 0.
- 실제 화면 캡처: `manager/artifacts/v0.9.1/v091-improvement-flow.png`(격리 fixture, hidden renderer 캡처이며 실제 데스크톱 입력은 아님).
- 기존 0.9.0 Portable과 `release/backup/` 사본은 보존한다.
- 남은 제약: 큰 파일(8,000자 초과) 직접 초안은 명시적 미지원, Codex/OpenCode 직접 실행 미지원, V0.9.1도 독립 리뷰(사용 가능 리뷰어)까지이며 사람 승인 전 병합·공개 전환 없음.
