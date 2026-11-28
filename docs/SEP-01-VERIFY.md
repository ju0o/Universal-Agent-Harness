# SEP-01/PAS-01/PAS-02/ACT-01 최소 구현 검증 기록 (2026-11-28)

브랜치: `feat/sep01-passive-active-20261128` (기준 `cf7950b`, PR #25 docs 전용 브랜치에서 분기).
PR #10(`8648caf`)·기존 브랜치는 변경하지 않았다. 기존 파일 수정 없음 — 신규 파일만 추가.

## 실행한 검증 (실제 로컬)

- `node harness/verify.mjs` → PASS (bootstrap 존재·공급자 문서 3종·인덱스 파싱·4KB 이하 1357B)
- `node harness/scripts/search-memory.mjs --query "relay ack" --top 3` → PASS (demo-relay 1건, verified 우선)
- 새 세션 재사용 시뮬레이션: 다른 cwd(`C:\Users\user\AppData\Local\Temp\opencode\uah-new-session`)에서 동일 명령 실행 → 동일 1건 반환 PASS
- `node orchestration/verify.mjs` → PASS
- 릴레이 사이클 (temp dir): send → ack → verify → PASS
  (`outbox/demo-001.json`, `inbox/demo-001.evaluator.json`, `ack/demo-001.evaluator.json`, ackValid true)
- `harness/install.ps1` temp HOME: 신규 생성·멱등(already-present)·기존 내용 보존(backup)+`uninstall.ps1` 복원 PASS
- 실제 프로세스 프로브 (`--probe-clis`, 모델 호출 없음):
  - `claude --version` → 2.1.331, status 0
  - `codex --version` → codex-cli 0.172.0, status 0
  - `opencode --version` → 직접 스폰 실패(status null, `.ps1` shim 경유 필요) — 미검증으로 기록, PASS 주장 안 함
- 미호출 시 추가 에이전트 0: send/ack/verify 경로는 CLI 스폰 없음(파일 IO만). `--probe-clis`·`--spawn`에서만 스폰.

## 실패·미검증 (PASS 주장 안 함)

- 실제 모델 호출 릴레이(Claude/Codex/OpenCode 유료·구독 호출): 미실행. `--spawn` 명령은 준비됐으나 승인 후 별도 실행.
- OpenCode 직접 스폰 경로: Windows shim(`opencode.ps1`→`opencode.exe`) 해석 미완. `runtime/providers.ts resolveExecutable` 참조해 후속 수정.
- 공급자별 전 버전 진입점, 전 OS 설치 경로: 미검증.
- 동일 모델 기준 Native vs Passive 품질·토큰 비교: 설계만, 미실행.
- 기존 70검사 회귀·원격/Mac push·실제 GitHub 응답: 이번 변경이 기존 파일을 건드리지 않았으므로 별도 회귀로만 유지. 이번 기록의 근거로 쓰지 않음.

## 다음 단계

- #20: temp HOME이 아닌 실제 HOME 설치는 사용자 승인 후. 실제 CLI 세션 초기 로딩 증거 확보.
- #21: 실제 작업 기록 1건 추가 후 새 세션 검색·적용·후속 기록까지 E2E.
- #22: `--spawn` 명시 승인 후 읽기 전용 실제 호출 1건씩, ACK·handoff 체인 증명.
- #23: partial clone + sparse-checkout으로 `harness/`·`orchestration/` 단독 취득 검증.
- #24: Native vs Passive 동일 모델 비교 실험 설계 승인 후 실행.
