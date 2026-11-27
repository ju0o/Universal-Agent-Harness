# 경량 tmux 패널 통합 결과 — PARTIAL_FOR_REVIEW
기존 Controller의 실제 기록을 읽는 Agent·Graph·Relay·Cleanup 화면을 만들었습니다.
두 Codex 계정의 동시 개발, QA 수정 릴레이, OpenCode 재개, GitHub 답변 후 Claude 재개를 실제로 확인했습니다.
Windows 전체 검사는 207개 중 172개 통과·35개 플랫폼 제외이며, WSL 전체에서는 4개가 실패했습니다.
WSL 시간·잠금 실패와 원격 Provider 인증 미완료 때문에 운영 적용 가능한 상태로 승인하지 않습니다.
Orca·운영 프로젝트를 전환하지 않았고 remote push·병합·배포·GitHub Actions를 실행하지 않았습니다.

## 소스와 구현 범위

기준 커밋은 `ea5e37ba84be23ee63502aa48a26e99d6459874e`, 브랜치는 `feature/tmux-inspectors-20261127`, Windows 정본은 `F:\Universal-Agent-Harness`입니다. 최종 SHA와 파일별 해시는 검토 ZIP의 `package-manifest.json`에 기록합니다. 실행 당시 SHA와 제출 소스의 대응은 [source-manifest.json](source-manifest.json)에 있습니다.

기존 Controller/State/Worker/Cleanup을 재사용했습니다. 별도 Scheduler, 상태 DB, 웹 서버, 대규모 TUI 의존성은 추가하지 않았습니다. 기존 187개 자동 검사를 제거하지 않고 20개를 추가했습니다. 원래 70개 검사는 그 기존 집합 안에 유지됩니다.

| 기능 | 구현과 실제 한계 |
|---|---|
| Agent Sidebar | 프로젝트 선택, Task/실행 펼치기, 역할·Provider·관측된 계정/모델/호스트·Issue·상태·마지막 이벤트. 관측되지 않은 모델은 `unknown`, Provider 내부 자식은 생성하지 않음 |
| Graph | Hierarchy는 Controller→Task→실제 실행, Dependency는 DB 선행 조건, Workflow 계획은 실제 성공/실패 전이 상수. 현재·이력은 실제 저장된 실행/릴레이 경로 |
| Relay | 결과 저장 ACK와 다음 executor 진입을 분리. 실행 진입은 모델 프로세스 생성/완료와 동일한 증거가 아님. 직접 반환과 PM 경유 표시 |
| Cleanup | 소유권·완료 영수증 재확인, 선택/자동 정리, 실행 중 Worktree 거절, 미커밋·미발행 변경 보존. 임의 PID 종료 없음 |
| Host | 명시적 `H`→`f` 또는 CLI 요청 때 실제 Linux/macOS 진단. 실패는 연결 불명으로 표시. Windows는 별도 native 실행 범위와 자원 표본으로 구분 |
| tmux | 전용 소켓, 소유 Pane만 열기/닫기, 공통 panel/attach registry. 닫힌 서버 잔여 소켓은 소유권·모든 세션 종료·서버 부재를 재확인한 뒤 보존 위치로 이동 |
| Human Decision | GitHub 사용자 ID·Issue·요청 이후 댓글·선택지를 검증해 원자적으로 기록. 유일한 대기 요청은 짧은 선택지 댓글 허용. 여러 답/요청은 추정하지 않음 |

`planned hierarchy`에 별도 미래 하위 Agent 명세가 없으면 생성하지 않습니다. Live Graph는 현재 Controller 상태를 포함한 실제 기록의 스냅샷이며 진행 중 노드를 상태로 구분합니다. 이력은 최대 2,001개 이벤트/1,001개 결과로 제한하고 잘리면 표시합니다. GitHub Projects가 업무 관제판인 구조를 유지합니다.

## 실제 증거

| 시험 | 결과·근거 |
|---|---|
| 서로 다른 Codex 두 계정 | [실제 호출 10회](two-accounts-live.json), **PASS**, 143.921초. 저장된 로그인 주체가 서로 다름을 호스트 안에서 확인하고 값은 내보내지 않음 |
| 계정 변경 중 실행 격리 | 실행 중 소유 프로세스 2개가 있을 때 기본 선택을 바꿔도 기존 execution의 `CODEX_HOME`이 같음. 프로젝트별 명시 프로필은 그대로 사용. 시험 후 기존 기본 선택 없음 상태 복원 |
| 두 프로젝트·QA 수정 | ALPHA/BETA 프로젝트의 실제 실행 구간 중첩. ALPHA의 첫 Builder 뒤 결함 한 번 주입→외부 Evaluator 실패→Builder 수정→재검증→Finish. BETA는 독립 완료. 두 고정 verifier가 서로 다른 context 값을 확인 |
| 패널 열기/전환/닫기 | [실제 캡처·측정](screens/performance.json), [공개 CLI attach](panel-cli-attach-after-fix.json), **PASS**. 패널 종료 전후 Controller owner 동일, 종료한 panel PID 소멸, 재열기와 q 확인 |
| OpenCode 세션 재개 | [실제 1회](opencode-resume-strict.json), **PASS**. 같은 native session, 직전 lease 회상, 공백 없는 문자열을 엄격 비교. [이전 FAIL](../cli-environment/evidence/opencode-session-resume.json)은 보존. 프롬프트 명확화 외에 검사 기준은 변경하지 않음 |
| GitHub 답변→Claude 재개 | [실제 사용자 댓글](https://github.com/ju0o/uah-integration-test-20261127/issues/2#issuecomment-7216432365) 수신→[자동 재개 PASS](github-human-resumed.json). 파랑이 blue 코드로 반영, 제한·예산 유지, 소유 자원 0 |
| 최초 GitHub 대기 | [5분 대기 종료 INCOMPLETE](github-human-live.json) 보존. 사용자의 답변 후 같은 DB로 Controller를 다시 시작했고, 답은 GitHub에서 자동 수신. 로컬 `decide` 대입 없음. 독립 Mock 작업은 완료 |
| 짧은 선택지 댓글 | 자동 계약 검사 PASS. 실제 사용자 댓글은 ID 포함 형식이므로 **짧은 댓글 자체의 실제 GitHub 왕복은 미검증** |
| 원격 커밋 반환·격리 통합 | [ASUS·Mac PASS](remote-commit-return.json). 이전 실제 AI 변경 해시를 확인해 별도 복제본에 커밋, SSH bundle 반환, MainPC 합성 복제본에 cherry-pick하고 실행 검사. 새 모델 호출 0, 원본 미커밋 상태 보존 |
| SSH 관측 중단·복구 | [관측기 SSH 취소→unknown→재조회 observed](cleanup-final.json). 실제 SSH 자식 취소 시험이며 물리 네트워크 단절을 재현한 것은 아님. 이전 실제 Worker 단절 시험은 [ASUS](../cli-environment/evidence/asus-disconnect.json)/[Mac](../cli-environment/evidence/mac-disconnect.json)에 보존 |
| 미커밋 Worktree | 실제 Git/파일시스템 검사에서 실행 중 정리 거절, 종료 후 변경 파일 보존·자원 반환, 깨끗한 합성 원격참조 Worktree 제거와 재조회 확인 |

### 실제 화면

- [Agent Sidebar](screens/agents-live.png), [두 번째 프로젝트](screens/project-beta.png), [완료 Agent Tree](screens/agents-complete.png)
- [실제 수정 루프 Graph](screens/graph-history.png), [Hierarchy](screens/graph-hierarchy.png), [Relay](screens/relay-correction.png)
- [Cleanup](screens/cleanup-complete.png), [세 호스트 조회](screens/hosts.png)
- 원본: [실행 중 터미널 기록](screens/actual-terminal.cast), [완료 화면 기록](screens/actual-final-terminal.cast), 동일 이름의 TXT.

PNG는 실제 `tmux capture-pane` 결과를 기존 격리 Chromium에서 렌더링했습니다. [렌더링 근거](screens/render-proof.json)에 물리 데스크톱 캡처가 아님을 명시합니다. 화면의 상태는 예시 데이터가 아니라 실제 테스트 DB입니다. 키 입력은 전용 tmux/PTY에만 전달했고 사용자 마우스·클립보드·전경 창을 사용하지 않았습니다.

## 자동 검사와 실패

| 명령·소스 | 실제 결과 |
|---|---|
| Windows `npm test`, `2bd8e0f2` | [207개: 172 PASS, 0 FAIL, 35 SKIP](windows-final-tests.txt), 41.512초 |
| WSL `npm test`, `33aab148` | [202개: 189 PASS, 4 FAIL, 9 SKIP](wsl-tests.txt), 731.611초. tmux 실제 플래그가 없었던 1개는 PASS에 포함하지 않음 |
| WSL 실패 4개만, `2bd8e0f2` | [0 PASS, 4 FAIL](wsl-failure-focused.txt). 같은 시간 기준을 유지하고 한 번만 원인 좁히기 재검사 |
| WSL 신규 Inspector/GitHub 검사, `31652aa7` | [17 PASS](wsl-new-modules.txt). 새 짧은 답변·중복 대기 거절 포함 |
| Windows 신규 검사 | [20 PASS](latest-targeted-windows.txt), 실제 Git Worktree 검사 3개 포함 |
| WSL Cleanup, `042b0387` | [3 PASS](cleanup-linux.txt) |
| Linux 최종 tmux 모듈 | `UAH_TMUX_LIVE=1 node --test dist/evals/tmux.test.js`: [24 PASS, 0 SKIP](tmux-final-linux.txt). 실제 전용 서버 시험 포함 |
| Windows tmux | [22 PASS, 2 플랫폼/환경 SKIP](tmux-fix-windows.txt). 뒤이어 미사용 import 빌드 오류 수정 후 `npm run build` 성공 |
| 최종 Windows 변경 모듈 묶음 | [44개 중 42 PASS, 2 SKIP](final-modules-windows.txt). Inspector/GitHub/Cleanup/tmux 최종 코드 |

마지막 tmux 공통 경로/종료 소켓 수정은 전체 207개 검사 뒤에 이루어졌습니다. 해당 모듈 검사와 공개 CLI 실제 attach를 추가했으며, 최신 전체 WSL 검사가 모두 성공했다고 주장하지 않습니다.

재현된 네 실패는 (1) 계정 registry 병렬 writer의 5초 잠금 대기 한도, (2) heartbeat 소실 후 4초 내 영수증 수신, (3) 취소를 무시하는 callback의 제한 시간/정리 영수증, (4) 1초 내 종료해야 하는 짧은 Human 대기 시험입니다. 원본과 재검사 오류를 모두 보존했습니다. [같은 환경의 4KiB fsync 표본](cleanup-final.json)은 5회 평균 80.37ms였지만 이 값만으로 실패 원인 전체를 확정할 수 없습니다. 잠금을 훔치거나 SQLite durability/테스트 시간 기준을 낮추지 않았습니다.

추가로 공개 attach 첫 시험의 [10초 timeout](panel-cli-attach-initial.json)을 보존합니다. 다음 진단에서 정상 종료 후 잔여 소켓이 재생성을 막는 경로를 확인해 수정했습니다. 수정 후 공개 명령과 실제 Linux tmux 검사가 통과했지만, 처음의 WSL systemd 사용자 세션 경고 원인은 미확정입니다.

## 자원과 정리

[패널 측정](screens/performance.json): Node 패널 1개, RSS 64,319,488 bytes(약 61MiB). 10초 표본에서 CPU tick 증가는 0이었고 이는 측정 해상도 아래라는 뜻입니다. DB 조회 25회 평균 1.29ms/최대 3.09ms, 기본 갱신 5초, Cleanup 파일 진단은 30초 캐시, 원격 조회는 명시적 요청에만 수행합니다. 별도 상주 폴링 프로세스는 없습니다. tmux 서버와 작업 shell은 이 Node RSS 수치에 포함하지 않습니다.

[Windows native 표본](windows-resource-sample.json)은 CPU 17%, free RAM 11,053,780,992 bytes, WSL working set 1,366,523,904 bytes입니다. 다른 사용자 작업을 포함하므로 하네스 비용이나 Orca 대비 개선율로 해석하지 않습니다. 동일 조건 Orca 비교 자료는 없습니다.

[정리 확인](cleanup-final.json): 신규 두 Controller DB에서 소유 자원 0·대기 결정 0, Codex 기본 선택 복원, Main/ASUS/Mac에서 관측한 소유 job 95/19/18개 모두 종료 영수증 확인, 계정 잠금 0. 이는 표식 있는 합성 테스트 범위이며 전체 OS 프로세스 census가 아닙니다. UI 종료 후의 추가 공개 attach 시험도 자기 세션만 닫았습니다. 종료 소켓 보존 파일·합성 코드·반환 bundle·검토용 Worktree는 복구와 검토를 위해 유지합니다.

[보존 확인](preservation.json): 이전 정책 차단 파일 3개 해시 동일, Python 캐시 유지, 삭제 재시도 없음. 이번 선택 파일 비교에서 정책/Claude 설정 4개는 이전 최종 값과 같고 Codex 설정 2개는 다릅니다. 이는 이번 작업 시작 순간의 전체 스냅샷이 아닙니다. 이전 조사에서 외부 작업 디렉터리 trust 추가가 확인됐으며 단순 사용량 갱신으로 볼 수 없습니다. 전체 변경·작성 주체는 여전히 미확정이고 강제 복원하지 않았습니다. [이전 영향 분석](../cli-environment/evidence/config-investigation.json)을 함께 확인해야 합니다.

## 남은 문제

- WSL 네 회귀 실패와 사용자 systemd 세션 시작 경고. 운영 전환을 막는 안정성 항목입니다.
- ASUS/Mac Claude 전용 프로필 미인증, 원격 OpenCode 모델 실행 미검증. ASUS OpenCode v2는 v1 Adapter로 실행하지 않습니다. 추가 결제나 인증 복사는 하지 않았습니다.
- 원격 중앙 이벤트의 계정은 `host-local`, 관측되지 않은 모델은 `unknown`으로 남습니다. 내부 Provider 자식 Agent나 세션의 대화형 입력을 추정하지 않습니다.
- GitHub 사용자 댓글 수신은 MainPC `start` 경로에 연결됐습니다. `run-hosts`의 동일 자동 수신 옵션과 버튼/자연어 선택 추론은 추가하지 않았습니다.
- Windows native 전체 프로세스/Worktree의 전역 자동 탐색을 하지 않았습니다. 선택한 DB의 소유 기록과 Windows 자원 표본을 분리해서 봅니다.
- 이번 새 화면은 키 기반 사용성 시험이며 실제 사용자 장기 사용성·전체 AI 프로세스 CPU peak·동일 조건 Orca 비교·전체 하네스 독립 승인은 미완료입니다.

[한 장 사용 설명서](ONE-PAGE.md), [설치·중단·제거·복구](INSTALL-RECOVERY.md), [실제 WBS](WBS.md), [독립 검토 요청](REVIEW_REQUEST.md)를 함께 제공합니다. 기존 전체 PRD·아키텍처·이전 실패/증거도 ZIP의 전체 소스에 포함합니다.
