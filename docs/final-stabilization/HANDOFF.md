# 최종 안정화 작업 인계 — 진행 중

- 작업: UAH-FINAL-STABILIZATION-20261127
- 기준: `e4ab42e43adb73670b7dbef97ddcd338d89303ae`
- 정본: `F:\Universal-Agent-Harness`, 조정 브랜치 `review/final-stabilization-20261127`
- Orca Run: `run_4b7397fec504`, 이 저장소의 실제 터미널을 명시하여 생성
- 초기 상태: 추적 파일/인덱스 깨끗함. 기존 `scripts/__pycache__/package-cli-review.cpython-313.pyc` 보존. 이전 두 검토 Worktree와 세 정책 차단 파일 보존.
- 단계: PARTIAL_FOR_REVIEW. 아직 최종 통합 SHA 검사/승인 전.

## 수정 책임

| 담당 | 기존 Issue | 소유 파일과 검증 |
|---|---|---|
| Astra GPT-6 | #2, #6, #9 | accounts/controller/remote-worker 및 해당 회귀 검사. WSL 실패 4개 원인·수정·전체 재검사, bare wsl. docs/final-stabilization/astra |
| Sol GPT-6 | #7, #8, #4 검증 | github-decisions/github/remote-run/remote-entry 및 해당 검사. 원격 결과 push/fetch, 짧은 댓글/중복/다중 판단 안전성, 테스트 Project 6. docs/final-stabilization/sol |
| Terra | #3, #5, #4 사용성 | panel/tmux/inspector/cleanup-inspector/host-inspector/environment-cli 및 해당 검사. 실제 터미널·좁은 폭·세션·자원 회수. docs/final-stabilization/terra |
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

작업자 3개를 실행하고 결과 이벤트에 따라 해당 담당자에게 수정 요청한다. 변경을 통합한 SHA를 고정한 뒤 전체 Windows/WSL 및 실제 흐름 E2E를 수행한다. 아직 WSL 실패나 전체 사용성 문제가 해결되었다고 표시하지 않는다. 검토에 필요한 Worktree/커밋은 보존하고, 완료 작업자의 프로세스는 Orca release 후 종료를 확인한다.
