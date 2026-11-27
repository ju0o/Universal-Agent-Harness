# 구현 및 검토 제출 — PARTIAL_FOR_REVIEW

**무슨 작업이었나.** 세 CLI를 위한 경량 하네스의 독립 구현과 자체 검증을 진행했습니다.
**사용자에게 무엇이 달라졌나.** 빈 저장소에서 작업 배정·릴레이·상태·판단·복구를 시험할 수 있는 로컬 CLI와 코드가 생겼습니다.
**직접 확인할 곳.** `npm test`, `npm run demo`, [실제 테스트 기록](evidence/tests-final.txt)을 확인할 수 있습니다. 미배포이며 화면 변경은 해당 없습니다.
**왜 그 판정을 했나.** 구현자의 자체 검증은 통과했지만 실제 AI 작업·원격 PC·실제 보드 쓰기와 자원 회수에 남은 문제가 있어 부분 검토 대상으로 판단했습니다.
**지금 실제 상태.** 로컬 구현과 증거 제출, 독립 검토 요청까지입니다. 원격 push·PR·배포·기존 환경 적용은 없습니다.
**다음 단계와 내가 할 일.** ChatGPT가 [독립 검토 요청서](REVIEW_REQUEST.md)에 따라 검토합니다. 적용은 그 이후 사용자 승인 범위에서 별도로 진행해야 합니다.

## 1. 저장소와 커밋

저장소: `F:\Universal-Agent-Harness`, 브랜치: `impl/isolated-harness`. 원격: `https://github.com/ju0o/Universal-Agent-Harness.git`.
최종 SHA는 최종 응답과 `.git/codex-worktree-ownership.json`에 기록합니다. 커밋이 자기 자신의 SHA를 포함할 수 없으므로 이 문서에는 고정값을 넣지 않습니다. 현재 납품 커밋은 `git rev-parse HEAD`로 확인할 수 있습니다. [source-manifest.json](evidence/source-manifest.json)은 검증한 소스의 SHA256 목록입니다.

## 2. 기획·구조·WBS

[PRD](PRD.md), [아키텍처 및 흐름도](ARCHITECTURE.md), [데이터 관계 DBML](schema.dbml), [실제 WBS](WBS.md), [환경 조사](PHASE0.md), [설치·운영·복구](OPERATIONS.md).

## 3. 실제 디렉터리

```text
agents/      역할별 짧은 지침, 역할 목록
skills/      verify/SKILL.md
rules/       common.md
workflows/   현재 고정 릴레이 설명
memory/      검증 경험의 기록·승격 경계
templates/   작업, 이슈, PR, handoff, human decision, GitHub 테스트 정책
runtime/     cli, store, controller, types, context, providers, process,
             cleanup, github, worker, transport (TypeScript)
evals/       core.test.ts, probe.ts, environment-audit.ps1
docs/        설계·운영·제출·검토 요청 및 evidence/
.harness/    로컬 demo 상태·로그 (Git 제외, 검토용 보존)
.qa/         환경 hash 원본·provider 원본·잔여 시험 폴더 (Git 제외)
```

## 4. 핵심 기능 구현 상태

| 영역 | 구현한 것 | 남은 구현 또는 실제 검증 |
|---|---|---|
| 공통 Harness | 짧은 공통/역할/스킬 선택 주입, provider별 인자와 JSON 파서 | 실제 개발 provider executor 및 권한 containment 미완료. 자동 실작업은 차단 |
| Controller | 중앙 SQLite, 프로젝트 우선순위·슬롯·의존성, 제어, 배정 잠금 | 다중 호스트 자원 배분·운영 failover 검증 미완료 |
| Relay/Graph | 고정 4단계, 작업 DAG 병렬, 원인별 반환, durable ACK, 반복 실패 상향 | 임의 역할 그래프 설정 로더 미구현, 실제 구현자/평가자 분리 실증 미완료 |
| GitHub | Issue/PR 생성 모듈, 상태 기반 카드 Outbox, allowlist, 중복·응답 유실·drift 복구 | 실제 쓰기 미검증, GitHub 사용자 명령 수신 미구현, 100개 초과 보드 안전 중단 |
| Human Decision | 한국어 문제·영향·선택·추천·이유, 해당 작업만 대기, 선택 감사 로그 | 실사용 승인 연결 검증 미완료 |
| Context/Memory | scope·경로·크기 검사, 파일 hash, 같은 task handoff, 검증된 memory 승격 검사 | provider별 세션 재개 미검증, 자동 경험 수집은 미구현 |
| Cleanup | 소유권 장부, temp marker, 미커밋/ignored/미푸시 worktree 보존, 직접 자식 종료 | Windows/POSIX 전체 트리 containment, 외부 Supervisor, 원격 orphan 회수 미완료 |
| CLI | 등록·실행·상태·세션·로그·보드 URL·제어·판단·진단·복구·정리 확인 | 상주 감시가 아닌 queue drain 방식, 실제 개발 provider 실행 비활성 |
| 원격 | SSH 안전 인자 및 단일 assignment/result stdio worker | mock worker만 수락, 실제 SSH/WSL/Ubuntu/macOS 미검증 |

## 5. 실제 실행한 검사

| 명령/행위 | 환경·범위 | 결과·증거 |
|---|---|---|
| `npm test` | MainPC Windows, TypeScript build + Node test | 38/38 통과, [로그](evidence/tests-final.txt). 하네스 core/fixture/mock/직접 자식 프로세스의 범위 |
| `npm run demo` | 신규 로컬 mock 프로젝트, 2개 슬롯, QA 한 번 실패, 의존 작업 | 3개 작업 done, 각 6회 역할 실행, [demo](evidence/demo.txt) |
| `npm start -- status` / `sessions` | demo의 실제 저장 상태 | [상태](evidence/status.txt), [세션](evidence/sessions.txt) |
| `npm start -- doctor` | 설치된 6개 실행 파일의 version 명령 | 모두 exit 0, [진단](evidence/doctor.txt) |
| `node dist/evals/probe.js` (수정 전/재시험) | 격리 홈, 기존 credential 미복사 | Codex/Claude 실패, OpenCode 실행 미시험. [증거](evidence/provider-probes.json), [실패 경위](evidence/failure-history.md) |
| gh REST/GraphQL 조회 | 저장소 메타데이터, Projects 접근 | 실제 조회 성공, [증거](evidence/github-readonly.json) |
| 환경 hash 비교 | 선택된 정책·설정·skills/hooks/agents/rules 12범주 | 모두 동일, [비교](evidence/environment-comparison.json) |

시험 시간은 Node TAP에 기록되어 있습니다. 실제 작업을 기존 Orca 방식과 동일 조건으로 수행하지 않았으므로 작업 시간·사용자 개입·비용·메모리 개선을 주장하지 않습니다. mock 비용은 비용 장부 시험값입니다.

## 6–8. 요구 검증과 실패 복구

| 요구 항목 | 확인 범위와 판정 |
|---|---|
| 세 CLI 공통 로딩·자동 실행 | 인자/파서 fixture 통과. 실제 Codex 401, Claude 인증 없음. OpenCode 미시험. 전체 미완료 |
| 병렬 실행 | mock 두 작업의 동시 active=2 확인 |
| 중복 Issue 배정 | 두 SQLite 연결, 대소문자 canonical URL, Controller fencing 확인. 다중 OS 실측 아님 |
| QA 실패 수정 릴레이 | mock Evaluator→Builder→Evaluator 및 세 번째 동일 실패 PM 대기 확인 |
| 다음 Issue 자동 실행 | 기존 queue의 선행 완료 후 다음 작업 배정 확인 |
| GitHub Issue/Projects/PR | typed adapter/mock/실제 조회. 실제 쓰기 NOT_TESTED |
| 실제 Before/After 등록 | 형식·URL·조건 검사만 구현. 실제 화면 캡처·업로드 NOT_TESTED |
| 판단 대기 중 독립 진행 | 한 task waiting_human 상태에서 다른 task done 확인 |
| 워커/Controller 장애 | 만료 리스 격리, stale 결과 거절, DB 재오픈/queue 재개. 실제 OS kill/원격 Supervisor 미완료 |
| 네트워크 단절/재연결 | mock offline/reconnect 및 응답 유실 시 read-before-retry 확인. 실제 SSH/API outage 주입 안 함 |
| 미커밋 변경 보존 | disposable 실제 Git worktree의 dirty 파일 보존 확인 |
| 프로세스/worktree 정리 | 직접 Node 자식 timeout/출력 한도, temp 소유권, worktree 보존 검사. 실제 provider 후손 및 전체 삭제 경로 미완료 |
| context 격리 | task/project 선택, 이전 handoff, 경로 탈출, 바이트 한도 검사 |
| 비용·반복 실패 한도 | 예약·null 비용 차감·시도 상한·동일 QA 실패 3회 확인. provider 실제 hard cap 아님 |
| 기존 환경 미변경 | 선택된 12범주 hash 동일. 전체 PC/서비스 상태의 포렌식 증명은 아님 |

## 9. 환경과 권한 경계

기존 Orca 제거·설정 변경, 다른 프로젝트 쓰기, 전역 AGENTS/CLAUDE/Skills/Hooks/MCP/CLI 변경, 전역 설치, 자동 시작, 스케줄러, 배포, 원격 GitHub 쓰기를 하지 않았습니다. JuTell 파일/MCP가 없어 현재 프로필을 추정하지 않았습니다. credential을 새 테스트 홈으로 복사하지 않았습니다.

## 10. 알려진 문제와 정리

가장 큰 제한은 실제 개발 워커가 아직 안전하게 활성화되지 않는다는 점입니다. 따라서 이 상태를 실운영 하네스로 적용하면 안 됩니다. 실제 인증·CLI 실행·세션 재개, OS 프로세스 그룹과 Supervisor, 원격 호스트, 테스트 보드 및 미디어 쓰기를 완료해야 합니다. 데이터베이스는 신뢰된 로컬 사용자만 접근하는 모델이며 멀티 사용자 보안 서버가 아닙니다.

정리: **BLOCKED**. 직접 시험 프로세스는 종료했고 테스트용 DB 잠금 잔여는 정리했습니다. 별도 Orca worker/service/scheduler는 만들지 않았습니다. 소유한 Codex 시험 폴더 `.qa/probe-codex-hLGV9Z/`의 일부 Git pack 파일이 남아 있습니다. 일반 삭제는 읽기 전용 파일 때문에 실패했고 강제 삭제는 자동 승인 검토가 `blocked by policy`로 거절했습니다. 삭제 우회는 하지 않았습니다. `.harness/`, private 증거, node_modules/dist와 최종 checkout은 검토를 위해 보존합니다. 전체 후손 종료를 증명한 것처럼 쓰지 않습니다.

## 11–12. 설치·적용·Orca 복귀

[운영 문서](OPERATIONS.md)의 로컬 설치와 demo를 사용합니다. 이번에는 기존 환경에 적용하지 않았으므로 Orca 복귀를 위한 설정 변경은 필요 없습니다. 이 CLI를 종료하고 기존 Orca를 그대로 사용하면 됩니다.

독립 검토와 사용자 승인 전에는 실제 프로젝트 연결·전역 배포·Orca 제거로 넘어가지 않습니다.
