# SEP-01/PAS-01/PAS-02/ACT-01 검증 기록 (2026-11-29, 실제 수준)

브랜치: `feat/sep01-passive-active-20261128` (Draft PR #26).
PR #25(문서)·PR #10·기존 브랜치·기존 파일 변경 없음.

## Bootstrap (#20)

- **문제 해결**: OpenCode 타-디렉터리 `@import` read 거부 → 프로젝트-로컬 `.uah/`
  번들+상대 import(`@.uah/bootstrap.md`)로 전환. 동일 디렉터리 read 허용 확인.
- **증명 (실제 OpenCode 1.19.6, 비용 0)**: 프로젝트 AGENTS.md 자동로딩,
  `.uah/bootstrap.md` read 성공, 마커+부트스트랩 첫 heading 인용.
- **설치**: `install.ps1 -ProjectDir`가 `.uah/` 번들(bootstrap·tools·memory·
  version.json·install.json 영수증)과 진입 2줄(import+기억규약 트리거)을 만든다.
  기존 사용자 줄 보존, 멱등, 버전 일치 검사 PASS.
- **제거**: 영수증 기반. 진입 2줄만 제거하고 사용자 추가줄 유지.
  번들은 변경 없으면 삭제, 사용자·에이전트가 수정했으면 유지+보고.
- **미검증**: Claude(주간한도 11/30)/Codex(크레딧 고갈) 실제 로딩.
  `~/.claude/CLAUDE.md`·`~/.codex/AGENTS.md` 존재와 문법 동일성만 확인.

## Memory (#21)

목표-전용 프롬프트(정답·방법·기록내용 없음)로 실제 OpenCode 세션 검증:

- **검색 호출 증명**: 프롬프트에 없는 키워드로 `tools/search-memory.mjs` 실행
  (관련 쿼리, 0건 반환 케이스 포함).
- **읽기·적용 증명**: 시드 규약 기록을 하네스 경로에서 읽고 적용.
  빈줄 제외 규약 과제: 5 ✓ / 4 ✗(규약을 읽고도 총줄수 오답) / 3 ✓.
  적용은 모델 의존적임을 실패 케이스째 기록.
- **주입 없음 증명**: 무관 질의 0건, 빈 프로젝트 질의도 0건.
- **미검증**: 평범 세션에서 에이전트 자발 기록 0/5회. 대신 오케스트레이션 실행은
  검증된 handoff에서 경험 기록을 결정적으로 자동 생성한다
  (`relay-experience-*.md`, 수동 작성 불필요). 일반 세션 자발 기록은 모델 의존.

## Orchestration (#22)

- **재사용**: `relay/lib.mjs`로 Store/Controller/agentExecutor/runManaged 공유.
  full-run과 bidi-run이 import. 중복 런타임 없음.
- **양방향 릴레이 (실제 3작업, 비용 0)**: A1 보고 → B1 검증·A값 인용·질문 →
  A2 B질문 인용·응답·원값 재확인. 전부 done.
  - Controller ACK: `message_delivered`(실행 전 기록, 전달 증명).
  - 에이전트 ACK: handoff 본문 인용(B1 `QUESTION FOR A:`/A2 `QUOTING B:`),
    저장 결과 문자열 검사로 검증. ALPHA+BETA=19 정답 반영.
  - 두 ACK를 혼동하지 않고 리포트에 분리 기록.
- **소유 자원 0, 세션 3건, 비용 0**. 실패 시도(프로토콜 오기·타임아웃·stall)와
  수정도 기록에 포함.

## 독립 설치 (#23)

- **Harness Only** (sparse harness): 프로젝트 설치·verify 15 PASS·검색 동작.
- **Orchestration Only** (sparse orchestration): verify PASS, 최소 릴레이
  send→ack→verify PASS, mock full-run PASS(동봉 `packaged/` 런타임 사용).
- **Both**: 양쪽 verify PASS.
- **패키징**: `package.mjs`가 `dist/`에서 `packaged/{runtime,native,VERSION.json}`
  생성 (소스 SHA 기록, 단일 정본은 `runtime/*.ts`).
  전체 모드는 `dist`→`packaged` 순으로 탐색. `dist` 없이는 실패하므로
  단독 취득+핵심기능 불능 상태를 완료로 처리하지 않는다(경계 증명 포함).

## 비교 (#24, 단일 표본 — 벤치마크 아님)

실제 버그수정 과제(sum.cjs 뺄셈→덧셈, 정답 비노출 목표-전용 프롬프트):

- Native: 통과(재검사 SUM_TEST_PASS), input 307, wall 21.5s, 비용 0.
- Passive-컨텍스트: 통과(재검사 SUM_TEST_PASS), input 228, wall 17.2s, 비용 0.
  하네스 쪽이 범위 준수("디렉터리 밖 변경 없음")를 명시함.
- 자명하지 않은 과제에서의 차이는 주장하지 않음. 반복 비교는 별도 설계·승인 후.

## 회귀·상태

- `npm test` 221 tests / 186 pass / 0 fail / 35 skip (runtime 통합 후).
- #19 분류·#20 부분(공급자 1/3 실증)·#21 부분(적용 2/3·자발기록 미검증)/
  #22 완료·#23 완료(3조합+패키징)·#24 단일표본.
- Todo 완료 표시는 제품 완료가 아니다. 위 구분이 정본이다.
