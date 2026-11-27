# 최종 통합 안정화 — PARTIAL_FOR_REVIEW

**무슨 작업이었나.** 실제 실행의 남은 연결과 설정 차이를 점검하고 작은 안정화 수정만 했습니다.

**사용자에게 무엇이 달라졌나.** Codex 수정 릴레이와 세션 재개를 확인했고, 결정한 답을 다음 작업에 전달하며 완료 단계를 나누도록 보완했습니다.

**직접 확인할 곳.** [테스트 PR 4](https://github.com/ju0o/uah-integration-test-20261127/pull/4)의 전후 비교 표와 [로그인 브라우저 캡처](evidence/pr-comparison-page.jpg), [테스트 보드](https://github.com/users/ju0o/projects/6)입니다. 미배포입니다.

**왜 그 판정을 했나.** 구현자가 실제 실행과 회귀 검사를 확인했지만 사용자 선택, 일부 Provider와 설정 변경 원인이 미검증입니다. 전체 소스의 독립 승인은 아직 없습니다.

**지금 실제 상태.** 검토용 로컬 변경입니다. 운영 적용·병합·배포하지 않았습니다.

**다음 단계와 내가 할 일.** ChatGPT 독립 코드 검토를 요청합니다. 미검증 범위와 남은 테스트 탭은 아래에 기록했습니다.

## 소스와 실제 변경

- 저장소 `F:\Universal-Agent-Harness`, 브랜치 `followup/stabilization-20261127`.
- 보존 기준 `1a20b7180889b1348471e35ee1cf1deb5e521f88`. 기존 브랜치와 ZIP 3개를 변경하지 않았습니다.
- 최종 커밋은 제출 메시지의 SHA와 Git HEAD로 확인합니다. [소스 해시 목록](evidence/source-manifest.json)은 LF로 정규화한 Git 파일과 대응합니다. [전체 변경 파일](CHANGED_FILES.txt).
- [기존 PRD](../PRD.md), [아키텍처](../ARCHITECTURE.md), [이전 WBS](../integration/WBS.md)를 유지하며 새 대규모 기능은 추가하지 않았습니다.

| 변경 파일 | 실제 변화 |
|---|---|
| `runtime/codex-isolated.ts`, `claude-isolated.ts` | 명시적 격리 세션 재개. Codex의 짧은 수명 인증 캐시에서 refresh token 제외, 종료 시 삭제 및 원본 해시 확인 |
| `runtime/controller.ts`, `isolated-run.ts` | 저장된 사용자 답이 다음 에이전트에 누락되던 문제 수정. 선택을 기다리는 실행에 최대 5분 대기 옵션 추가 |
| `runtime/agent-executor.ts` | Codex handoff JSON 스키마 전달, 실제 프로세스 측정 기록 |
| `runtime/windows/UahJob.cs`, `managed-process.ts` | 소유 Job 전체의 CPU 시간·최대 커밋 메모리·프로세스 수 수집 |
| `runtime/delivery.ts`, `cli.ts` | 구현/검증/정리와 병합/배포를 구분. 외부 근거가 없는 병합·배포는 `unknown` |
| `runtime/remote-supervisor.mjs` | 기존 SSH 안에서 실행하는 제한된 POSIX 연결 종료 시험. 소유한 새 자식 프로세스 그룹만 회수 |
| `templates/pull-request.md` | 전후 이미지를 좌우 표로 배치하고 완료 4단계를 분리 |
| `evals/environment-audit.ps1` | JSON 속성 순서로 생긴 환경 비교 오탐 수정. 파일 수와 해시 모두 비교 |
| `evals/*stabilization*`, `codex-relay-live.mjs`, `session-resume-live.mjs`, `remote-live.mjs`, `provider-metrics-live.mjs`, `config-audit.py` | 재현 가능한 검증·측정·안전한 설정 차이 조사 |

## 검증 명령과 결과

| 실제 실행 명령 | 결과 / 증거 |
|---|---|
| `npm test` | **70/70**, 실패·건너뜀 0, 11.905초. 기존 64개 검사 파일은 기준과 동일. [원본](evidence/tests-final.txt), [보존 확인](evidence/final-checks.json) |
| `node evals/codex-relay-live.mjs` | **실제 Codex 모델·코드 변경 성공**. Planner → Builder → QA 실패 → Builder 수정 → QA 통과 → Finish → Cleanup → 다음 작업 완료. [원본](evidence/codex-relay.json) |
| `node evals/session-resume-live.mjs codex` | **실제 세션 재개 성공**. 새 격리 세션의 표식을 다음 요청에 주지 않고 회상 확인. [원본](evidence/codex-resume.json) |
| `node evals/session-resume-live.mjs claude` | **실제 세션 재개 성공**, 같은 세션 ID 및 표식 확인. [원본](evidence/claude-resume.json) |
| OpenCode 재개 | **미실행**. 기존 무료 한도 오류 이후 호출 0회, 유료 구매 없음. [이전 오류](../followup/evidence/opencode-relay-blocker.json) |
| `node evals/github-stabilization.mjs` | **실제 API 성공**. 기존 카드 진행 중→완료와 재조회, 구현/검증/병합/배포 필드 재조회. [원본](evidence/github-stages.json) |
| Chrome 공식 브라우저 도구 | **로그인된 비공개 PR에서 실제 이미지 렌더링 성공**. 두 원본 960×640 로딩 및 좌우 표시. [관측](evidence/browser-rendering.json), [캡처](evidence/pr-comparison-page.jpg) |
| `node evals/remote-live.mjs` | **실제 ASUS/Linux·Mac SSH/OS 성공, Provider는 Mock**. 정상 실행→소유 SSH 연결 종료→원격 자식 회수→재접속→새 lease 응답→임시 디렉터리 삭제. [원본](evidence/remote-workers.json) |
| `node evals/provider-metrics-live.mjs` | 실제 Codex·Claude 단일 응답의 CPU/메모리/종료 측정. [원본](evidence/provider-metrics.json) |
| `node evals/stabilization-inspect.mjs` | 프로젝트·워커·관계·세션·로그·판단 대기·완료 단계 조회 성공, 112~140ms/명령. [원본](evidence/cli-inspection.json) |
| `python evals/config-audit.py` | 설정 값은 필요한 항목만 확인하고 나머지 값은 해시 처리. [최초 조사](evidence/config-diff.json), [마지막 조사](evidence/config-diff-latest.json) |
| `pwsh -NoProfile -File evals/environment-audit.ps1 -Phase after -EvidenceDirectory docs/stabilization/evidence -PrivateDirectory .qa/stabilization -BaselineFile .qa/environment-before.json` | 12개 중 10개 동일. Codex 설정 2개는 차이 유지. [결과](evidence/environment-comparison.json) |
| `node evals/stabilization-final-check.mjs` | 소유 Job 21개 종료 증명, 실행 중 Job host 0, 임시 인증 파일 0, 보존 파일 3개 동일. 브라우저 탭 1개 종료 실패는 별도. [결과](evidence/final-checks.json) |

실제 Codex 릴레이의 Issue 식별자는 격리된 `mock:codex-relay-*`입니다. 모델과 코드 변경은 실제지만 GitHub Issue를 새로 만들거나 이 Codex 실행에 연결하지 않았습니다. 기존 GitHub 작업은 이전 Claude 실행의 증거를 유지합니다. QA 실패는 첫 Builder 후 합성 코드에 결함을 한 번 주입했고, 에이전트 밖의 고정 Node 검증기가 실패와 수정 결과를 판정했습니다.

사용자 답 전달과 동일 Controller 자동 재개는 새 회귀 검사에서 **합성 답변으로 성공**했습니다. 실제 사용자에게 색상 선택을 요청했지만 제출 시점 응답은 없으며 기본 선택을 대신 제출하지 않았습니다. 실제 사용자 선택 후 재개는 **미검증**입니다. 기존 Issue #2의 예산/시도 제한은 그대로 보존했습니다. 다음 실제 시험은 소진된 기록의 제한을 올리지 않고 검토 이력을 보존한 별도 격리 실행으로 이어야 합니다.

세션 재개 시험은 이번에 만든 합성 세션에 한정됩니다. `run-isolated`의 일반 역할 실행은 Claude 일회성 세션이며, Codex CLI 전체 실행을 이 명령에 통합한 것은 아닙니다. `tree`는 Controller→작업→실행 관계이지 Provider 내부의 모든 자식 에이전트 추적을 뜻하지 않습니다.

## Codex 설정 2개 조사

대상은 `C:\Users\user\.codex\config.toml`과 `C:\Users\user\AppData\Roaming\orca\codex-runtime-home\home\config.toml`입니다. 원문·인증 값·개인 세션은 제출하지 않습니다.

1. 두 파일의 `.toml.bak` 해시가 직전 보고서의 해시와 일치했습니다. 이 백업과 04:40 UTC 상태의 유일한 항목 차이는 `projects` 아래 `Agent-Orchestration-Skill-Generator\tarpon` 작업 폴더의 `trust_level="trusted"` 제거였습니다. **실제 프로젝트 신뢰 설정 변경이며 사용량 카운터가 아닙니다.** 해당 폴더를 다시 열면 신뢰 확인이 필요할 가능성이 있습니다.
2. Orca 로그의 04:40:52 UTC `operator_close` 종료와 두 파일 저장 시각이 일치합니다. 설치된 Orca의 신뢰 항목 추가/제거 및 백업 저장 코드도 읽기 전용으로 확인했습니다. **Orca 작업 폴더 종료와 연관된 것으로 추정**하지만 파일 쓰기 주체를 기록한 OS 감사 자료가 없어 단정하지 않습니다.
3. 이번 작업 도중 06:16:37 UTC/06:17:32 UTC에는 `desktop.conversationDetailMode`가 두 파일에서 `STEPS_PROSE`→`STEPS_COMMANDS`로 추가 변경되었습니다. **화면 관련 실제 설정 변경**이며 작성 주체는 미확정입니다. 같은 값의 자동 재작성에 대한 [공개 사용자의 직접 보고](https://github.com/openai/codex/issues/40236)는 있지만 이 컴퓨터의 원인 증거는 아닙니다. 영향이 화면 표시에만 국한된다고 단정하지 않습니다.
4. 현재 백업과의 파싱 비교에서는 위 두 항목 외 모델·승인·샌드박스 등 설정 차이가 없습니다. 그러나 **최초 전체 환경 기준→04:25 UTC 백업 사이**의 원문 스냅샷은 없어서 전체 차이는 재구성하지 못했습니다. 환경 전체 미변경으로 판정하지 않습니다.

설정을 직접 쓰거나 복원하지 않았습니다. 현재 변경을 유지하며 조사 결과만 기록했습니다. [구조화된 조사 기록](evidence/config-investigation.json), [재구성 한계](evidence/config-reconstruction.json).

## 실사용 효율 측정

아래는 같은 "도구 없이 표식 하나 응답" 과제를 순서대로 1회 실행한 값입니다. 전체 개발 릴레이의 비용 또는 일반 성능 순위가 아닙니다.

| Provider | 경과 시간 | Job CPU 합계 | Job 최대 커밋 메모리 | 시스템 여유 RAM 전→후 | 남은 소유 프로세스 |
|---|---:|---:|---:|---:|---:|
| Codex | 11.884초 | 1.953초 | 106.72MiB | 11.579→11.520GiB | 0 |
| Claude | 3.586초 | 1.672초 | 384.48MiB | 11.521→11.551GiB | 0 |

Job 값에는 소유 자식들이 포함되고 네이티브 감독 프로세스는 제외됩니다. 최대 커밋 메모리는 실제 상주 RAM과 다릅니다. 시스템 CPU 관측치 29.34%/26.52%와 전후 RAM에는 기존 프로그램 활동도 포함되므로 하네스만의 사용량으로 해석할 수 없습니다. [계산 결과](evidence/metrics-summary.json).

Codex 실제 릴레이의 역할별 시간은 첫 작업 Planner 24.113초, Builder 59.978초, 실패 Evaluator 32.212초, 수정 Builder 56.234초, 통과 Evaluator 16.935초, Finish 16.986초입니다. 다음 작업은 14.694/31.527/18.613/14.611초입니다. 자동 수정 과정의 추가 사용자 지시는 0회입니다. 색상 선택 질문은 이 수치에 포함하지 않은 별도 검증 요청 1회입니다. 전체 원본에 컨트롤러 RAM/CPU 전후 값도 보존했습니다.

CLI 탐색은 `projects`→`workers <project>`→`session <검색어>`의 3단계로 실행 기록에 접근했습니다. 사람의 편의성 평가나 사용자 연구는 하지 않았습니다. 실행 중 세션/로그 접근은 [직전 단계 실제 검사](../integration/evidence/cli-live.json)의 결과이며 이번에는 완료된 Codex 실행을 조회했습니다. 동일 조건의 Orca 측정 자료가 없어 비교 결과와 비용 절감치를 만들지 않았습니다.

## 실패, 수정, 남은 검증

- 최초 TypeScript 빌드의 미사용 import 오류를 수정했습니다. [실패 원본](evidence/build-initial-failure.txt). 세션 ID 검증을 강화한 뒤 최종 70개 회귀 검사를 다시 실행했습니다.
- GitHub 추가 필드의 멱등 키에 한글을 넣어 거절되었습니다. ASCII 필드 ID로 바꾸고 이미 생성된 필드를 재사용하여 중복 없이 재실행했습니다. 권한이나 키 검증 기준을 낮추지 않았습니다.
- 환경 해시가 같은데도 JSON 키 순서 때문에 4개 트리가 변경됐다고 잘못 판정했습니다. 원본 [오탐 기록](evidence/environment-comparison-ordering-failure.json)을 보존하고 파일 수·해시 비교로 수정해 10/12 일치를 재확인했습니다.
- 최초 브라우저 crop은 비교 표를 포함하지 못했습니다. 실패 캡처를 보존하고 전체 페이지를 다시 촬영해 두 이미지를 직접 확인했습니다.
- **미검증:** OpenCode 재개(한도), 실제 사용자 선택 후 자동 재개(응답 대기), 원격 PC의 실제 AI 개발 및 완전한 네트워크 장애, 최초 설정 차이 전체 원인, 하네스 전체 소스의 독립 승인.
- 원격 시험은 소유 SSH 클라이언트 종료로 전송 중단을 만들었습니다. 네트워크 인터페이스나 다른 연결은 변경하지 않았습니다. 일반 POSIX 프로세스 그룹의 범위를 벗어나는 악의적 이탈 프로세스까지 격리한다는 주장은 하지 않습니다.

## 자원 정리와 보존

**프로세스 정리 DONE:** 이번 실제 Job 21개 모두 종료 증명, Job host 0, Codex 임시 인증 파일 0. ASUS/Mac의 소유 자식 및 임시 디렉터리 회수 확인. 원격 worktree 생성 0.

**자료 보존:** 합성 코드의 미커밋 변경, SQLite 실행 기록, 합성 세션 자료는 `.qa/stabilization`에 남겼습니다. 기존 기준 저장소와 검토 브랜치를 유지했고 새 linked worktree는 만들지 않았습니다. 보호된 이전 잔여 파일 3개는 해시가 같고 삭제 재시도는 없습니다.

**브라우저 정리 BLOCKED:** 검증용 탭 3개 중 2개를 닫았습니다. 최초 테스트 PR 탭 `771507219`는 공식 Chrome 도구가 `Debugger unattached`를 반환하여 남았습니다. Chrome 전체나 사용자 프로세스를 종료하지 않았습니다. 사용자는 해당 테스트 PR 탭 하나만 수동으로 닫을 수 있습니다. 실행 중 Worker가 남은 것은 아닙니다.

전역 설치·자동 시작·스케줄러·Actions 실행·운영 프로젝트 변경·병합·배포는 하지 않았습니다. 기존 원격 Node와 SSH 별칭만 사용했습니다. [최종 확인](evidence/final-checks.json).

## 증거 대응과 복구

70개 최종 회귀 검사는 현재 런타임/검사 소스에서 실행했습니다. 그 뒤 변경은 보고서와 증거 연결뿐입니다. 실제 모델/API/SSH 기록은 각각 실행 시각을 유지하며 최종 커밋을 다시 실제 호출했다고 주장하지 않습니다. Codex 릴레이·재개는 뒤의 메트릭 필드 추가, 명시적 UUID 검증 강화 및 문서 수정 전 실행입니다. 실제 메트릭 시험은 메트릭 코드 추가 후 실행했습니다. 추가된 가드와 답 전달·대기는 최종 회귀 검사에서 검증했습니다. 이전 64개 검사와 1a20b718 증거를 덮어쓰지 않았습니다.

현재 저장소 안에서 `npm test`, `node dist/runtime/cli.js help`로 검사할 수 있습니다. 실제 호출 스크립트는 유효한 기존 구독, 명시적인 격리 디렉터리, 허용된 테스트 대상이 있어야 합니다. 기본 `run`/`demo`는 Mock입니다. [기존 설치·복구 방법](../integration/OPERATIONS.md)을 유지합니다.

Orca는 제거하거나 전환하지 않았으므로 되돌리는 설치 작업이 필요하지 않습니다. 새 Controller를 실행하지 않으면 기존 환경을 계속 사용할 수 있습니다. 설정 강제 복원, 검토 중 소스/미커밋 코드 삭제, 테스트 저장소 삭제는 하지 않습니다.
