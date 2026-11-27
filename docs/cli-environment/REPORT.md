# 신규 CLI 환경 — PARTIAL_FOR_REVIEW

**무슨 작업이었나.** 기존 093edc88 하네스를 재사용해 새 WSL Ubuntu, 계정 프로필, tmux, SSH Worker와 실제 실행을 연결했습니다.

**사용자에게 무엇이 달라졌나.** MainPC Ubuntu에서 실제 Codex·Claude·OpenCode 개발을 실행했습니다. Codex·Claude의 QA 수정 릴레이와 세션 재개도 확인했습니다. ASUS·Mac은 전용 SSH를 통해 실제 Codex 개발을 병렬 실행했습니다.

**직접 확인할 곳.** [한 장 사용법](QUICKSTART.ko.md), [설치·중단·복구](INSTALL-RECOVERY.md), [검토 요청](REVIEW_REQUEST.md), 아래 실제 실행 증거입니다.

**왜 그 판정을 했나.** 실제 성공 범위와 미검증 범위가 함께 남아 있습니다. 세부 코드 검토의 수정 완료가 전체 소스 독립 승인을 뜻하지 않습니다.

**지금 실제 상태.** 신규 테스트 환경에 설치했으며 Windows/Orca 운영 프로젝트 전환, push, 병합, 배포, Actions, 자동 시작은 수행하지 않았습니다.

**다음 단계와 내가 할 일.** 최종 소스·원본 검사·실제 증거 ZIP을 독립 검토에 제출합니다. 사용자의 파랑 답은 반영했으며 미검증 기능이나 실패를 성공으로 바꾸지 않습니다.

## 소스와 구조

저장소 `F:\Universal-Agent-Harness`, 브랜치 `build/cli-environment-20261127`. 기준 커밋은 `093edc8875017ca1a8bba299b9dea9600a7d78a4`입니다. 이전 브랜치·검토 ZIP·보존 파일 3개를 유지합니다. 최종 SHA는 ZIP의 `package-manifest.json`과 제출 메시지에 기록합니다.

검토용 ZIP은 파일마다 Git blob 원본과 대조합니다. 중간 `Review-cli-3c6bc81b.zip`은 Windows Git의 줄바꿈 변환 때문에 내부 증거 해시와 달라 최종 제출본에서 제외했습니다. 원본은 보존했고 전역 설정 대신 내보내기 명령에만 LF 옵션을 적용했습니다. 최종 ZIP은 소스 전체와 증거 해시를 모두 재검증했습니다.

[기존 PRD](../PRD.md), [신규 범위 WBS](WBS.md), [아키텍처](ARCHITECTURE.md), [계정](ACCOUNTS.md), [tmux](TMUX.md), [원격 프로토콜](REMOTE-WORKER.md)을 함께 읽습니다. `agents/skills/rules/workflows/memory/templates/runtime/evals/docs` 정본에 설치·동기화 `scripts/`를 추가했습니다.

주요 변경은 `accounts.ts`, `environment-cli.ts`, `profile-executor.ts`, `auth-*.ts`, `posix-*.ts`, `remote-worker.ts`, `remote-entry.ts`, `remote-run.ts`, `hosts.ts`, `tmux.ts`, 기존 CLI/inspection/GitHub 연결입니다. 실제 변경 목록과 소스 해시는 검토 패키지 manifest에 있습니다.

## 설치 확인

| 호스트 | 실제 환경 | 도구·인증 확인 |
|---|---|---|
| MainPC 새 WSL | Ubuntu 24.04.5 LTS, WSL2, x86_64, 전용 사용자 uah | Node 22.23.5, tmux 3.4, Codex 0.172.0, Claude 2.1.331, OpenCode 1.19.6. Codex/Claude 실제 로그인·개발 성공 |
| ASUS | 기존 Ubuntu, x86_64 | Node 22.22.1, tmux 3.6, Claude 2.1.318, OpenCode 2.4.2 재사용. 최초 Codex 0.160.0, 실제 개발 시험에서는 0.172.0 관측. 이 버전 차이의 갱신 주체는 미확정 |
| Mac | 기존 macOS Darwin 25.5.0, arm64 | Node 26.13.0, tmux 3.8, Codex 0.167.1 재사용. 누락된 Claude 2.1.331/OpenCode 1.19.6만 private 설치. Codex native auth 확인 성공 |

Linux Node/Agent 경로와 실행 파일 형식을 별도로 확인했습니다. OpenCode의 파일명이 `.exe`여도 MainPC 것은 ELF Linux 실행 파일입니다. ASUS OpenCode v2는 현재 v1 Adapter로 실행하지 않습니다. Node 26 Mac 호환성은 실제 빌드·실행 범위로만 판단합니다.

기존 `.wslconfig`의 16GB/10 CPU/4GB swap/autoMemoryReclaim=gradual을 보존했습니다. Windows 실제 RAM은 32GiB, CPU는 6코어/12논리입니다. Docker Desktop 배포판을 재설치·종료·시작하지 않았고 Windows 재부팅과 WSL 전체 shutdown도 하지 않았습니다.

## 실제 실행과 Mock의 구분

| 검증 | 현재 근거 |
|---|---|
| MainPC Codex 실제 개발 | [10회 역할 실행](evidence/codex-native-relay.json): Planner→Builder→고정 QA 실패→Builder 수정→QA 성공→Finish/cleanup→다음 작업 완료. 318.896초, 추가 사용자 지시 0회 |
| MainPC Claude 실제 개발 | [10회 역할 실행](evidence/claude-native-relay.json): 같은 수정 릴레이와 다음 작업, 197.944초, 추가 사용자 지시 0회 |
| MainPC OpenCode 실제 개발 | [Go / GLM-5.3-Flash 4역할](evidence/opencode-go-development.json): 실제 파일 수정·외부 검사·Finish, 117.835초, 모델 프로세스 4개와 총 자원 10개 반환. 일반 `runProfiles` 경로의 중앙 자원 기록도 확인 |
| Codex·Claude 세션 재개 | [Codex](evidence/codex-session-resume.json), [Claude](evidence/claude-session-resume.json): 같은 native session, 새 요청에 주지 않은 직전 lease를 회상. 개인 세션은 사용하지 않음 |
| OpenCode 세션 재개 | [원래 검사 FAIL](evidence/opencode-session-resume.json). 동일 세션 연결과 이전 lease 회상은 확인했지만 `RESUMED:` 뒤 공백 한 칸 때문에 정확 문자열 조건 실패. [원인 분석](evidence/opencode-resume-disposition.json), 기준 변경·추가 호출 없음 |
| 세 호스트 병렬 | [실제 SSH/Node](evidence/three-host-live.json): 중앙 슬롯 3, 호스트별 1, 12개 receipt, 모두 done/자원 반환. **모델 호출 0회** |
| 세 호스트 실제 AI 병렬 | [실제 Codex 12회](evidence/three-host-native-after-evidence-fix.json): MainPC·ASUS·Mac 모두 4역할 완료, 외부 verifier 성공, app.cjs 변경 확인, 12개 종료 receipt/자원 반환. 중앙 실행 구간 중첩, 88.661초. 소스 48982897 |
| 연결 단절·재연결 | [ASUS](evidence/asus-disconnect.json), [Mac](evidence/mac-disconnect.json): 실제 소유 SSH client 종료, 원격 Node 자식 회수, 재접속 및 동일 receipt replay, 재실행 없음 |
| 첫 원격 종료 실패 복구 | [실패 원본](evidence/three-host-before-drain-fix.json), [복구](evidence/three-host-initial-recovery.jsonl): 기존 receipt만 읽어 자원 3개 반환, 늦은 Handoff 반영 없음 |
| tmux | [실제 PTY attach/detach/reattach](evidence/main-tmux-attach.json), [Linux 23개 검사](evidence/linux-tmux-fixed.txt). 기본 서버와 타 프로그램 세션을 종료하지 않음 |
| 브라우저 | [Linux Chromium 실제 렌더링](evidence/browser-environment.json), [종료 후 0개 확인](evidence/browser-process-postcheck.json), [Before](evidence/browser-before.png), [After](evidence/browser-after.png). 새 이미지는 GitHub에 게시하지 않음 |
| 사용자 판단 | [실제 Claude 요청](evidence/human-choice.json) 후 사용자의 **파랑** 답을 [실제 자동 재개](evidence/human-choice-resumed.json)에 반영. Controller를 다시 시작해 대기시킨 뒤 답을 기록했고 Planner→Builder→Evaluator→Finish가 44.101초에 완료. 시도/예산 한도 변경 없음. 대기 중 별도 Mock 작업 2개 완료 |
| CLI 탐색 | [실제 완료 DB 조회](evidence/cli-discovery.json): 프로젝트 3개, 실행 12개, 역할·호스트·세션 검색, 로그 접근·완료 단계 확인. 명령당 약 63~435ms. 사용자 사용성 실험은 아님 |

`mock:native-profile/...`는 외부 Issue를 만들지 않는 로컬 작업 식별자입니다. 해당 시험의 **모델·코드 수정·고정 verifier는 실제**입니다. 첫 QA 실패는 시험 코드에 한 번 결함을 주입했습니다. 검사기 파일은 모델이 편집할 수 있는 workspace 밖에 고정 해시로 보관했습니다.

사용자 선택 재개 당시 `runProfiles`가 Store를 전달하지 않아 중앙 trace에 후속 네 프로세스 이벤트가 빠졌습니다. [호스트의 실제 종료 영수증 5개](evidence/human-receipts-postcheck.json)로 초기 요청과 후속 네 실행의 종료를 확인했습니다. 9317502에서 Store 전달을 수정했고 OpenCode 실제 실행에서 중앙 자원 10개의 기록·반환을 검증했습니다. 이전 DB에 이벤트를 사후 삽입하지 않았습니다.

OpenCode 첫 Go 모델은 [모델 접근 거절](evidence/opencode-go-disabled-model.json)로 중단했습니다. 공식 허용 목록의 GLM으로 전환한 뒤 [단일 JSON fence 응답 수집 실패](evidence/opencode-go-text-contract-failure.json)를 확인했습니다. 단 하나의 명시적 JSON 블록만 읽도록 고치고 task/lease/역할·외부 검증 조건을 그대로 유지했습니다. 기존 무료 제한 모델 재호출, 계정 접근 권한 변경, 추가 결제·자동 충전은 하지 않았습니다. [인증값 유출 검사](evidence/credential-log-scan.json)는 본 작업의 job 설정·출력 48개에서 해당 Go 키와 일치하는 값 0개를 확인했습니다.

첫 3호스트 native 시험의 [실패 원본](evidence/three-host-native-before-evidence-fix.json)도 남겼습니다. 코드와 외부 검사가 성공했으나 모델의 빈 checks를 검사기에 붙이기 전에 검증해 거부하는 순서 오류였습니다. 외부 근거를 붙인 뒤 엄격 검증하고 모순된 모델 판정은 거부하도록 고쳤습니다. 원본의 `nativeModelCallsConfirmed: 0`은 collector가 완주하지 못한 값이며 **실제 호출 0회라는 뜻이 아닙니다**. 후속 fixture는 이때 null로 기록합니다. 해당 실패에서 9개 원격 영수증과 실제 실행을 확인했고 자원은 모두 반환했습니다.

계정별 실사용 시간·Controller CPU/RAM 전후 값은 relay JSON에 있습니다. Controller의 `process.cpuUsage`를 Agent 전체 CPU로 해석하지 않습니다. Codex 비용은 telemetry가 없으면 null이며 예약 예산을 실제 청구액으로 표시하지 않습니다. [WSL 저장 지연](evidence/storage-latency.json)은 4KB fsync 10회 평균 81.15ms, 최대 113.58ms입니다. 데이터 보존 설정을 낮추지 않았습니다. 같은 조건의 Orca 측정이 없어 효율 비교 수치를 만들지 않았습니다.

[Windows 시작 표본](evidence/windows-resources.json)과 [종료 표본](evidence/windows-resources-after.json)에서 사용 가능 RAM은 각각 9,583,976,448 / 9,964,163,072 bytes, CPU는 73% / 74%, WSL working set은 1,189,216,256 / 848,568,320 bytes였습니다. 다른 사용자 작업이 포함되어 하네스만의 전후 차이로 해석하지 않습니다. [검사 종료 후 WSL](evidence/main-after-tests.json)은 1초 CPU 약 0.19%, free RAM 16,099,291,136 bytes를 기록했습니다. Agent별 전체 CPU peak 측정과 동일 조건 Orca 비교는 미완료입니다.

## GitHub와 외부 쓰기

기존 승인 대상은 [비공개 테스트 PR 4](https://github.com/ju0o/uah-integration-test-20261127/pull/4)와 [Project 6](https://github.com/users/ju0o/projects/6)입니다. 이전 실제 Issue 3개·Draft PR·코드·Before/After·필드 상태와 로그인 브라우저 렌더링은 [이전 증거](../stabilization/REPORT.md)에 보존합니다. 이번 새 환경의 실행 증거로 날짜를 바꿔 재사용하지 않습니다.

새 WSL GitHub Device Login의 `slow_down` 뒤 새 Ubuntu의 `wslu/wslview`와 private gh 2.103.3을 준비했고 사용자가 재로그인에 성공했습니다. [새 WSL 실제 API](evidence/github-new-wsl.json)에서 카드 이동·재조회·중복 Outbox 방지·의도된 상태 불일치 복구·원래 상태 복원을 확인했습니다. [사용자 정의 필드 재조회](evidence/github-fields-reread.json), [실행 환경 필드 변경과 복원](evidence/github-field-roundtrip.json)도 성공했습니다. 이번 시험은 Issue/PR/필드를 새로 만들지 않았으며 소스 push도 하지 않았습니다.

로그인된 Chrome에서 기존 테스트 PR의 두 실제 960×640 이미지가 같은 행에 좌우로 로딩된 것을 [새 DOM 근거](evidence/pr-browser-rendering.json)와 [화면](evidence/pr-browser-rendering.jpg)으로 확인했습니다. 만든 확인용 탭 하나만 닫았습니다. 새 `start`, `run-hosts`, `github-sync`는 명시적 GitHub 프로필과 승인된 policy를 사용합니다. Windows 인증 복사나 전역 계정 전환은 하지 않았습니다.

## 검사·검토와 한계

최종 자동 검사는 Runtime 커밋 cd8b1cbe에서 다음과 같이 실행했습니다. Windows와 Linux의 platform skip을 PASS에 더하지 않습니다.

| 실제 실행 환경 | 결과 | 원본 |
|---|---|---|
| Windows 전체 `npm test` | 총 187, **152 PASS / 0 FAIL / 35 SKIP**, 49.461초 | [원본 TAP](evidence/windows-regression.txt) |
| WSL Ubuntu 전체 `UAH_TMUX_LIVE=1 npm test` | 총 187, **179 PASS / 0 FAIL / 8 SKIP**, 498.000초 | [원본 TAP](evidence/linux-regression.txt) |
| Mac POSIX/tmux 범위 | **31 PASS / 0 FAIL**, 소스 9a51d2a9. 이후 해당 모듈 변경 없음 | [원본 TAP](evidence/mac-posix-tmux.txt) |

[명령과 범위](VALIDATION.md)를 함께 확인합니다. 최초 새 환경 전체 Linux 검사에서는 **156 PASS / 11 FAIL / 9 SKIP**가 나왔고 [실패 원본](evidence/linux-regression-before-protocol-fix.txt)을 보존합니다. 기존 70개 검사를 삭제하지 않았으며 최종 검사 소스와 제출 소스의 대응은 [source-manifest](evidence/source-manifest.json)에 있습니다. 마지막 Runtime 검사 뒤에는 문서·증거·내보내기 도구를 정리했습니다.

[첫 코드 검토](CODE-REVIEW.md), [후속 발견](CODE-REVIEW-FOLLOWUP.md), [세 잔여 지적 해결 판정](CODE-REVIEW-DISPOSITION.md)을 모두 보존합니다. 초기 취소·출력 read 제한·cleanup 오류 경로, 인증 감독기, 계정 잠금의 진단 I/O 실패, OpenCode 버전 확인 cleanup, 오류 코드 분류를 수정했습니다. 설치 소유권 R6/R7은 [22개 실제 Linux 검사](evidence/install-ownership-linux.txt)로 확인했습니다. 전체 Harness 독립 승인은 아직 없습니다.

- 프로세스 그룹 밖으로 `setsid`해 빠져나간 후손까지 수용하는 cgroup 보장은 없습니다. 출력 감시 임계값은 디스크의 엄격한 byte 상한이 아닙니다.
- OpenCode는 사용자 답으로 Zen / Go를 확인했고 공식 Go 사용량 응답에서 인증과 남은 한도를 확인했습니다. 기존 무료 한도 도달 모델은 다시 호출하지 않았습니다. 별도 Go 실제 모델/재개 결과만 해당 증거로 판단합니다.
- ASUS/Mac의 전용 Codex 프로필은 실제 개발에 성공했지만 Claude private 프로필은 인증되지 않았습니다. 원격 OpenCode는 실제 모델 미검증이며 ASUS v2는 차단됩니다. MainPC 로그인 상태를 원격에 복사하지 않았습니다.
- 실제 두 계정(개인/Team) 전환에는 두 번째 승인된 프로필이 필요합니다. 현재 계정 snapshot/교차 세션 차단은 자동 계약 검사와 단일 실제 프로필 실행을 구분합니다.
- native tmux attach와 모델의 비대화형 session resume는 별개입니다. Provider 내부의 모든 자식 Agent 관계를 수집한다고 주장하지 않습니다.
- 원격 중앙 목록의 계정 표시는 아직 `host-local`입니다. 실제 프로필 연결은 호스트의 실행 영수증으로 확인하며 중앙 화면의 정확한 계정명·모델 표시는 후속 보완 항목입니다.
- 원격 반환에는 실제 코드 해시·검증·종료 영수증이 있습니다. 테스트 Builder 변경은 미커밋 보존했고 새 작업 커밋 생성/반환은 아직 실제 검증하지 않았습니다.
- Quick/Balanced/Deep/Hotfix 선택기는 기준 코드에 없으므로 구현 완료로 표시하지 않습니다. 자연어 목표는 `harness task`로 명시 등록하고 승인된 테스트 config로 `start`합니다.
- 실제 사용자 응답 시험은 이 대화의 답을 로컬 Controller에 기록했습니다. GitHub 댓글에서 사용자 응답을 자동 수신하는 전체 경로의 실제 검증은 남아 있습니다.
- [이번 환경 비교](evidence/environment-comparison.json)는 12개 중 10개 동일, Codex 설정 2개 다름입니다. [백업 비교](evidence/config-backup-diff.json)에서 하네스 외 작업 디렉터리의 trust 추가를 확인했습니다. 최초 해시와 현재 백업은 달라 전체 변화나 변경 주체를 확정할 수 없습니다. [영향과 한계](evidence/config-investigation.json)를 기록했고 강제 복원하지 않았습니다. 이전 신뢰/표시 모드 차이도 별도로 보존합니다.

## 정리와 보존

실행 receipt에서 소유 프로세스·잠금·슬롯을 확인하며, 미커밋 테스트 코드는 각 호스트의 소유 시험 root에 보존합니다. 기존 보호 파일 3개는 [변경 없음](evidence/protected-files.json)입니다. 검토 중인 Orca worktree와 commit도 삭제하지 않습니다.

[최종 정리 점검](evidence/cleanup-final.json)은 세 호스트에서 소유 시험 workspace를 사용하는 잔류 프로세스 0개, 계정 잠금 0개, 관련 Controller DB 8개에서 소유 자원 0개를 확인했습니다. 이는 접근 가능한 cwd와 소유 종료 증거를 함께 대조한 결과이며 호스트 전체 프로세스에 대한 보장은 아닙니다. 두 Orca 보조 작업자는 release했고 전용 터미널도 종료했습니다. 검토 worktree·변경 코드는 보존했습니다.

이번에 만든 Python compile cache 하나의 정확한 경로 삭제가 자동 승인 정책에 거부돼 보존했습니다. [차단 기록](evidence/cleanup-preserved.json)에 소유권과 원인이 있습니다. 우회·재삭제를 시도하지 않았으며 이 미추적 캐시는 ZIP에 포함하지 않습니다.
