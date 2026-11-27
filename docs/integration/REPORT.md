# 실제 연동 제출 보고서 — PARTIAL_FOR_REVIEW

**무슨 작업이었나.** ebfaee70 검토 자료를 보존하고 실제 에이전트·GitHub 연동을 이어서 구현했습니다.

**사용자에게 무엇이 달라졌나.** 테스트 보드에서 작업·판단 대기·연결 PR·전후 이미지를 확인하고 CLI에서 실행 중인 에이전트와 로그를 찾을 수 있습니다.

**직접 확인할 곳.** [테스트 보드](https://github.com/users/ju0o/projects/6), [Draft PR 4](https://github.com/ju0o/uah-integration-test-20261127/pull/4), 아래 실행 증거입니다.

**왜 그 판정을 했나.** 실제 Claude 릴레이와 API 연동은 성공했지만 환경 비교 차이와 미검증 영역이 남았습니다.

**지금 실제 상태.** PARTIAL_FOR_REVIEW이며 설치·운영 적용·병합·배포하지 않았습니다.

**다음 단계와 내가 할 일.** ChatGPT 독립 코드 검토를 요청합니다. 적용은 별도 사용자 승인 이후입니다.

## 소스와 패키지

- 저장소: `F:\Universal-Agent-Harness`; 후속 브랜치: `followup/live-integration-20261127`.
- 보존 기준: `ebfaee7035c15cbf9f267a17c8abc75ea4dd7f8e`, 이전 브랜치 `followup/runtime-recovery-20261127`.
- 요청 ZIP: `F:\Universal-Agent-Harness-Review-ebfaee70.zip`; SHA256 `0F4A2AF1921B037838870B2F4C1DBA0AB7383000F1891EF2FC18DEF0644D3FA1`.
- 기존 `Universal-Agent-Harness-Review.zip`은 보존했습니다. 새 ZIP도 **ebfaee70 시점** 자료이며 이후 실제 연동 결과를 섞지 않았습니다. [패키지 영수증](evidence/package.json).
- 최신 소스 대응은 [source-manifest.json](evidence/source-manifest.json)에 있습니다. 최종 커밋은 Git HEAD 및 외부 제출 영수증으로 식별합니다. 커밋 자기 참조를 만들지 않습니다.
- [최초 PRD](../PRD.md), [이번 WBS](WBS.md), [구조 변경](ARCHITECTURE.md), [독립 검토 요청](REVIEW_REQUEST.md), [설치·복구](OPERATIONS.md).

## 구현 및 검증 결과

| 항목 | 결과와 범위 | 증거 |
|---|---|---|
| 기존 회귀 + 신규 검사 | 64/64 PASS, 0 skip. 기존 57개 그대로 + 신규 7개. mock 논리 검사와 실제 Windows 프로세스 검사가 혼합된 자동 검사이며 64개 전체를 실제 AI/API 테스트로 부르지 않음 | [원본 TAP](evidence/tests-final.txt), [신규 코드](../../evals/integration.test.ts) |
| Codex 인증 | 실제 ChatGPT 구독으로 도구 없는 응답 성공. 새 임시 CODEX_HOME, 전역 인증 해시 동일, 임시 인증 파일 제거. 개발 작업 릴레이는 미검증 | [실제 응답](evidence/codex-auth.json), [정리](evidence/auth-cleanup.json) |
| Claude 인증 | 실제 구독 access token을 자식 환경에만 전달, 새 설정 홈·safe/restricted 모드로 성공 | [실제 응답](evidence/claude-auth.json) |
| 실제 역할 릴레이 | Planner → Builder → Evaluator → Finish. 의도적으로 다시 넣은 덧셈 오류를 실제 Evaluator가 실패 판정하고 Builder 수정 후 재검증 성공 | [실제 릴레이](evidence/live-relay.json) |
| 두 프로젝트·독립 진행 | 실제 동시 실행 최대 2, 프로젝트별 슬롯 1. beta가 색상 판단 대기 중 alpha 완료. alpha의 다음 Issue는 앞 작업 cleanup 후 자동 배정 | 같은 릴레이의 events/tasks/contextChecks |
| 중복 배정·컨텍스트 | 동일 Issue 재등록 거절, 프로젝트별 context 표식 혼입 없음. 자식 생성형 agent tree가 아니라 Controller→task→execution 구조 | 같은 릴레이, [CLI](evidence/cli-live.json) |
| GitHub | 승인된 비공개 repo/Project만 사용. Issue 3개·Draft PR 1개·카드·한국어 상태·사용자 정의 필드. PR의 closingIssuesReferences #1/#3 실제 확인 | [설정](evidence/github-setup.json), [필드](evidence/github-issues-fields.json), [복구](evidence/github-recovery.json) |
| 이미지 | 동일 Chromium/viewport/입력 조건의 실제 headless Before/After. 2+3 결과 -1→5. 테스트 repo 업로드 후 인증 Contents API로 바이트 일치 확인, PR Markdown 연결 | [이전](evidence/before.png), [이후](evidence/after.png), [등록](evidence/github-pr-media.json) |
| API 복구 | 새 요청 키로도 동일 Issue/PR 추가 생성 없음. 실제 카드 상태 불일치 주입→Outbox 복구. 잘못된 GraphQL 노드의 실제 오류 확인 | [복구](evidence/github-recovery.json), [생성 직후 가시성 지연](evidence/initial-consistency.json) |
| CLI 사용 | projects/workers/tree/session/worker-logs/decisions/board 실제 실행. 실행 중 세션 ID·로그 조회, task pause/resume 확인 | [실제 CLI](evidence/cli-live.json) |
| 종료·장애 | 실제 릴레이/CLI의 소유 워커 반환. 기존 Windows Job 정상·timeout·취소·owner crash·재시작 회수·늦은 결과 차단 회귀 유지 | TAP, live-relay resources, cli-live workersReleased |
| OpenCode | 이번에는 무료 한도 때문에 호출하지 않음. ebfaee70의 실제 코드 수정 성공과 릴레이 한도 실패를 그대로 보존 | [이전 증거](../followup/evidence/opencode-task.json), [한도](../followup/evidence/opencode-relay-blocker.json) |
| 환경 전체 미변경 | **확인 실패: 10/12 동일, Codex 설정 2개 해시 차이**. 원인 미확정. 전역 정책·Skills/Hooks·Claude/OpenCode 설정은 비교 일치 | [비교](evidence/environment-comparison.json), [수정시각](evidence/config-drift-metadata.json) |

## 실제 명령과 결과

```powershell
npm test
node evals/claude-auth-live.mjs
node evals/codex-auth-live.mjs
node evals/github-live-setup.mjs
node evals/prepare-live.mjs
node evals/claude-live-relay.mjs
node evals/claude-live-relay.mjs --resume-after-contract-fix
node evals/publish-live-evidence.mjs
node evals/github-live-recovery.mjs
node evals/cli-live-smoke.mjs
pwsh -NoProfile -File evals/environment-audit.ps1 -Phase after -EvidenceDirectory docs/integration/evidence -PrivateDirectory .qa/integration-audit -BaselineFile .qa/environment-before.json
```

인증 probe의 실제 최초 실행 파일은 동일 내용을 가진 `.qa/claude-auth-probe.mjs`, `.qa/codex-auth-probe.mjs`였으며 검토 가능하도록 `evals/*-auth-live.mjs`에 옮겼습니다. 원격 대상 최초 생성은 승인 후 로컬 setup 스크립트로 수행했고 생성 결과를 영수증에 보존했습니다. 나머지 추적된 eval 스크립트는 그 로컬 영수증과 fixture가 있어야 실행됩니다. **위 명령은 실행 이력이며 일괄 재실행 안내가 아닙니다.** 원격 생성/게시 시험은 자동으로 반복하지 마십시오.

릴레이 최초 실행은 구조화된 응답 계약과 fixture의 CommonJS 설정 문제로 실패했습니다. JSON Schema 제공과 fixture 수정을 한 뒤 같은 상태 저장소에서 기술 오류만 명시적으로 재시도했습니다. 사용자 색상 선택은 대신 답하지 않았습니다. [최초 실패 원본](evidence/live-relay-initial-failure.json), [실패 및 수정](FAILURES.md).

실제 릴레이의 `codeInputs`는 실행 당시 코드 해시입니다. 이후 CLI 경로 격리 검사를 보강했으며 해당 보강은 최종 회귀와 실제 CLI 재실행으로 확인했습니다. 이전 실제 실행을 미래 커밋에서 실행한 것처럼 표시하지 않습니다. TAP의 63/64 중간 실패는 새 테스트 fixture에서 프로젝트 ID를 중복 등록한 문제였고 수정 후 64/64가 통과했습니다. [중간 TAP](evidence/tests-path-fixture-failure.txt).

## 남은 문제와 검토 경계

1. Codex 설정 2개 변경의 주체·내용은 미확정입니다. 이전 비교 이후이며 이번 작업 기록 이후 수정시각입니다. 이 작업에서 전역 설정 쓰기를 의도하거나 실행하지 않았지만, 해시만으로 외부 변경이라고 단정하지 않습니다. 현재 공유 설정을 되돌리지 않았습니다.
2. 비공개 GitHub 웹 화면에 로그인해 PR 이미지가 렌더링되는지는 미검증입니다. 실제 이미지 생성·업로드·바이트 검증·Markdown 등록까지만 PASS입니다.
3. Provider 세션 resume, Codex 실제 개발 릴레이, OpenCode 한도 이후 릴레이, SSH/WSL/Ubuntu/macOS는 미검증입니다. Claude 세션은 의도적으로 저장하지 않습니다.
4. 실제 네트워크 어댑터를 끊지 않았습니다. 네트워크 단절/재연결은 mock 주입 검사이며 실제 API 오류·가시성 지연·카드 drift와 구분합니다.
5. 비용 필드는 CLI 추정치와 실패 시 보수적 예약치입니다. 청구서·구독 사용량 정산 또는 기존 방식 대비 비용/메모리 개선은 검증하지 않았습니다. 구매·자동 충전은 하지 않았습니다.
6. Job Object는 프로세스 수명 관리이며 파일/네트워크 보안 경계가 아닙니다. 같은 사용자 권한의 악성 프로세스에 대한 격리는 보장하지 않습니다. 작은 승인 테스트 대상만 검증했고 Projects 100개 초과 항목은 안전하게 거절합니다.

기존 잔여 파일 3개는 사용자 지시대로 보존했고 이전 해시와 일치했습니다. 최종 검사 시 UahJob 호스트 0개, 기존 57개 테스트 및 이전 증거 무변경을 확인했습니다. [정리 영수증](evidence/cleanup.json). 테스트 fixture의 미커밋 수정과 검토 자료도 보존했습니다. 운영 저장소·기존 Orca·서비스·스케줄러에 하네스를 적용하지 않았습니다.
