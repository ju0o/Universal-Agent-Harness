# SEP-01/PAS-01/PAS-02/ACT-01 검증 기록 (2026-11-28, 실제 수준)

브랜치: `feat/sep01-passive-active-20261128`. PR #25(문서 PR)·PR #10·기존 브랜치·기존 파일 변경 없음.
이전 `7b5a0f6` 이후 추가: PR #10 안정화 runtime 통합(`8bfe003`), 아래 검증 자산.

## 완료 (실제 실행 증거 있음)

- **#19 분류**: `docs/SEP-01-MATRIX.md`. PR #10 head `8648caf`와 diff 분석 후
  runtime 6종 + evals 6종만 안전 통합(증거 벌크 제외). 기존 파일 외 신규만 추가.
- **회귀**: `npm test` 221 tests / 186 pass / 0 fail / 35 skip (통합 후 실행).
- **Passive 설치·제거·보존**: temp HOME에서 install 멱등·기존내용 보존·uninstall 라인제거
  (사용자 추가줄 유지, 백업은 안전사본) PASS. `harness/verify.mjs`에
  `UAH_TARGET_HOME` stale-import 검사 추가 (고장 경로 FAIL 확인).
- **OpenCode 진입점 (실제 모델)**: 프로젝트 `AGENTS.md` 자동 로딩 PASS,
  `@import` 인식 PASS (bootstrap 절대경로 read 시도), 새 세션 마커 인용
  `UAH-ENTRY-MARKER-opencode-7f3a9c` PASS, `--session` resume PASS. 비용 0.
- **OpenCode 권한 경계 (발견)**: 디렉터리 밖 `@import` 대상 read가 기본 거부됨.
  bootstrap 내용은 컨텍스트에 안 들어감. 프로젝트 내 배치 또는 경로 허용이 필요.
  `harness/providers/opencode.md`에 기록.
- **Memory Loop (실제 2세션)**: 세션A 합산 14 정답 → `records/mem-sum-loop.md`
  기록·인덱스 → 다른 cwd 검색 1건 → 무관질의 0건·타프로젝트 0건 → 새 세션B가
  방법 적용해 data2.txt 합 20 정답. 비용 0.
- **Active 릴레이 (실제 3작업)**: `orchestration/relay/full-run.mjs`가 기존
  Store/Controller/agentExecutor/runManaged 재사용 (중복 런타임 없음).
  b1·b2 병렬 pass → e1이 ACK(`message_delivered`, 전체 handoff 포함) 후 실행 →
  e1 pass. 이벤트 순서 `message_delivered > result_stored` 확인. 비용 0,
  소유 자원 0. Mock 단계(의존·병렬·실패경로·lease 복구·정리)도 PASS.
- **미호출 무실행**: passive 동작 전후 CLI 프로세스 스냅샷 비교, 신규 0.
- **Windows shim 수정**: `opencode --version` 직접 스폰 실패(EINVAL) →
  `cmd.exe /c` 경유로 해결, 3종 CLI 프로브 PASS (claude 2.1.331, codex 0.172.0, opencode 1.19.6).

## 미완 (PASS 주장 안 함)

- **Claude/Codex 진입점 실제 로딩**: Claude 주간 한도(11/30 리셋), Codex 크레딧 고갈로
  모델 호출 불가. 호출 없이 확인한 사실만 기록: `~/.claude/CLAUDE.md`·
  `~/.codex/AGENTS.md` 존재, install 스크립트 문법 동일. 로딩 증명은 한도 회복 후 1회씩.
- **실패했던 시도(기록)**: codex MCP OAuth 간섭 1회(`--ignore-user-config` 재시도 후
  크레딧 고갈 확인), opencode 모델명 오기 1회(`beam-free` → `opencode/big-pickle`로 해결),
  e1 90초 타임아웃 1회(실행기로 240초 상향) + tool 후 stall 1회(무도구 직접응답 지시로 해결).
- **#23 단독 취득 (부분 증명)**: 로컬 sparse-checkout(harness+orchestration만)으로
  양 verify·memory 검색 PASS. 전체 모드(full-run.mjs)는 `dist/`가 없어
  `ERR_MODULE_NOT_FOUND`로 실패 — 전체 모드는 전체 checkout+build가 필요하다는
  경계가 그대로 증명됨. 3조합 E2E·실제 HOME 설치는 별도 승인 후.
- **#24 비교 (단일 표본, 벤치마크 아님)**: 동일 과제(vals 합산) Native vs
  Passive-컨텍스트. 둘 다 정답(60), 비용 0. Native input 275·wall 10.1s,
  Passive input 310(+35)·wall 8.6s. 자명 과제라 품질 차이 없음이 정상.
  비자명 과제 반복 비교는 미실행. 성능 향상 보장 없음.

## 다음 작업 (작은 단위)

1. 한도 회복 후 Claude/Codex 진입 로딩 각 1회 (#20 마무리)
2. 실제 HOME 설치 승인 요청 (#20/#23)
3. Native vs Passive 비교 실험 설계 승인 (#24)
