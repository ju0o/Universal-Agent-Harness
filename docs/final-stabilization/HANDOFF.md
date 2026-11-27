# 최종 안정화 작업 인계 — 검토 후보·외부 인증 대기

- 작업: UAH-FINAL-STABILIZATION-20261127
- 기준: `e4ab42e43adb73670b7dbef97ddcd338d89303ae`
- 정본: `F:\Universal-Agent-Harness`, 조정 브랜치 `review/final-stabilization-20261127`
- Orca Run: `run_4b7397fec504`, 이 저장소의 실제 터미널을 명시하여 생성
- 초기 상태: 추적 파일/인덱스 깨끗함. 기존 `scripts/__pycache__/package-cli-review.cpython-313.pyc` 보존. 이전 두 검토 Worktree와 세 정책 차단 파일 보존.
- 단계: PARTIAL_FOR_REVIEW. 최종 실행 소스 `8e913a63b60428e425d9fe5784dc7c5b8100817c`의 Windows/WSL 전체 검사와 실제 모델 26회 검증을 완료했습니다. 전체 소스의 외부 독립 승인과 인증 대기 범위는 남았습니다. [최종 보고서](REPORT.md)가 현재 결과의 정본입니다.

## 수정 책임

| 담당 | 기존 Issue | 소유 파일과 검증 |
|---|---|---|
| Astra GPT-6 | #2, #6, #9 | accounts/controller/remote-worker 및 해당 회귀 검사. WSL 실패 4개 원인·수정·전체 재검사, bare wsl. docs/final-stabilization/astra |
| Sol GPT-6 | #7, #8, #4 검증 | github-decisions/github/remote-run/remote-entry 및 해당 검사. 원격 결과 push/fetch, 짧은 댓글/중복/다중 판단 안전성, 테스트 Project 6. docs/final-stabilization/sol |
| Terra | #3, #5, #4 사용성 | panel/tmux/inspector/cleanup-inspector/host-inspector/environment-cli 및 해당 검사. 추가 배정: cleanup.ts의 게시/병합 구분 결함과 core/cleanup 회귀 검사. 실제 터미널·좁은 폭·세션·자원 회수. docs/final-stabilization/terra |
| Coordinator | #1, #9 | 공통 문서·검토 이력 검사·원격 기준 ref·PR 연결·최종 통합·정확한 후보 SHA E2E |

다른 소유 파일 수정이 필요하면 담당자에게 직접 Orca 메시지로 전달한다. 다른 작업자의 수정은 되돌리지 않는다. 새 Scheduler/DB/GUI/대규모 기능을 만들지 않는다. 각 작업자는 별도 Orca Worktree/branch의 절대 경로, 초기 상태, 커밋, 명령/원본 결과, 잔여 자원을 자신의 보고서에 기록한다.

## 배치 근거

MainPC Orca에 이 저장소가 ready 상태다. ASUS/Mac Orca의 전체 project setups 조회는 성공했고 이 저장소는 등록되지 않았다. 따라서 조정 작업자는 MainPC의 별도 Worktree에 배치하며 WSL 및 기존 SSH 테스트 환경에서 실제 검증한다. Windows 가용 RAM 약 10GiB, CPU 표본 20%; WSL available 약 15GiB. ASUS available 약 6.4GiB이나 swap 약 4GiB 사용 중이므로 무거운 동시 모델 실행을 피한다. Mac RAM 16GiB, load 약 2.0. 이 수치는 배치 전 표본으로 지속 가용성을 보장하지 않는다.

## 재사용할 증거

`docs/tmux-panels/REPORT.md`와 해당 원본을 재사용한다. 실제 두 계정/10회 Codex 릴레이, OpenCode 엄격 재개, 긴 ID GitHub 답변→Claude 재개는 이미 증거가 있다. 이번에는 미완료 범위와 변경 영향만 검사한다. WSL 4개 실패 원본은 `wsl-tests.txt`, `wsl-failure-focused.txt`. 기존 원격 커밋 반환은 bundle 방식으로, 이번 push/fetch 검증과 구분한다.

## 원격 제출

기준 ref: [review/baseline-e4ab42e4](https://github.com/ju0o/Universal-Agent-Harness/tree/review/baseline-e4ab42e4). 원격 SHA는 기준 커밋과 같다. 이 ref를 재작성하지 않는다. 각 개발 PR과 통합 PR의 base는 이 검토 기준이며 main은 대상이 아니다. GitHub Actions는 disabled를 API로 재조회했다. 비밀값/인증 홈/개인 세션/.qa를 push하지 않는다.

전체 41개 commit, 169개 tree, 524개 blob을 패턴 검사했다. 발견된 과거 unit test 합성 문자열 1건은 정확한 blob 해시로 검토했고 다른 일치 항목은 없다. [검사 원본](baseline-secret-scan.json)은 패턴 검사의 한계를 명시한다. 인증 관련 제출 파일은 상태/해시/합성 검증 자료이며 인증 원문이 아니다.

## 다음 단계

세 작업자의 수정을 통합하고 Windows 186 PASS/35 플랫폼 제외, WSL 213 PASS/8 플랫폼 제외를 확인했습니다. 두 계정 실제 Codex 14회와 세 호스트 12회, 실제 PTY 화면·attach·정리 영수증을 남겼습니다. 현재 후속 작업자 3개는 released/exited이며, 역사적인 실패 Dispatch는 성공으로 바꾸지 않았습니다. 검토 Worktree와 미커밋 합성 코드, 사용자 답변 대기 DB는 보존합니다. 외부 인증/짧은 GitHub 답변이 도착하면 해당 대기 항목만 이어서 검증할 수 있습니다. 운영 적용은 승인 전 금지합니다.

## 시작 영수증과 후속 판단

| 담당 | Dispatch | 실제 브랜치 | 시작 결과 |
|---|---|---|---|
| Astra | ctx_ccd4b50896e0 | ju0o/uah-final-astra-20261127 | ready, gpt-6-astra |
| Sol | ctx_34211b1e5d4a | ju0o/uah-final-sol-20261127 | ready, gpt-6-sol |
| Terra | ctx_c039c368f0ac | ju0o/uah-final-terra-20261127 | ready, gpt-6.1-terra |

세 Worktree는 `C:/Users/user/orca/workspaces/Universal-Agent-Harness/<브랜치의 마지막 이름>`에 있으며 시작 SHA는 `a350297d0295f435a46a62349119b280e1941ee1`다. 시작 확인은 작업 완료나 모델 결과 검증을 뜻하지 않는다.

- Terra가 `cleanupWorktree`의 `HEAD --not --remotes` 검사가 게시만 확인하고 기준 브랜치로의 병합을 확인하지 않는다고 보고했다. Coordinator가 해당 코드를 직접 확인하고 최소 수정·합성 재현·회귀 검사를 Terra에 배정했다. 실제 미병합 검토 Worktree는 삭제하지 않는다.
- 원격 Claude 첫 `unknown`은 비대화형 SSH에서 전용 `env.sh`를 읽지 않아 CLI가 PATH에 없었던 관측 오류였다. 담당자가 전용 환경을 적용하고 올바른 설정 디렉터리로 재검사한 결과 ASUS/Mac 모두 native `loggedIn=false`, exit 1이다. 로그인 요청을 사용자에게 전달했으며 모델 실패 호출은 하지 않았다.
- Mac 최초 GitHub invalid 관측은 전용 프로필이 아닌 기존 전역 인증에 대한 것이었다. 기존 전역 상태는 변경하지 않았다. 새 Harness `github-personal` 프로필을 등록했고 사용자에게 그 프로필의 로그인만 요청했다. 실제 Mac push는 인증 전 미검증이다.
- 짧은 댓글 요청은 [테스트 Issue #2](https://github.com/ju0o/uah-integration-test-20261127/issues/2#issuecomment-7217507147)에 게시되어 사용자에게 전달했다. 이번 실행기는 Mock이며, 실제 GitHub 수신 검증과 실제 AI 개발 검증을 구분한다. 사용자 답변 수신·재개는 아직 결과 대기다.

[최종 후보 검증표](FINAL-VALIDATION.md)는 기존 증거 재사용과 새 후보 검증을 구분한다.
