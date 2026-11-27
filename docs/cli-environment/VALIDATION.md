# 실제 실행 명령과 결과 읽는 법

아래 검사는 로컬/SSH에서 실행했습니다. GitHub Actions는 사용하지 않았습니다. 자동 검사도 mock transport와 실제 OS 프로세스 검사가 섞여 있으므로 숫자 전체를 AI 실행 횟수로 해석하지 않습니다.

| 범위 | 실행한 명령 | 원본 |
|---|---|---|
| Windows 전체 | `npm test` | [TAP](evidence/windows-regression.txt), 소스 cd8b1cbe |
| 새 Ubuntu 전체 | `UAH_TMUX_LIVE=1 npm test` | [TAP](evidence/linux-regression.txt), 소스 cd8b1cbe |
| Mac POSIX/tmux | `UAH_TMUX_LIVE=1 node --test --test-reporter=tap --test-concurrency=1 dist/evals/posix.test.js dist/evals/posix-review.test.js dist/evals/tmux.test.js` | [31/31](evidence/mac-posix-tmux.txt), 소스 9a51d2a9 |
| 기존 70개 유지 | `python evals/cli-review-probes/regression-inventory.py` | [이름/파일 대조](evidence/regression-preservation.json), 제거 0개. 이름 대조와 실행 결과는 별개 |
| Codex·Claude 개발 | `node evals/profile-relay-live.mjs PROVIDER PROFILE EVIDENCE_PATH` | [Codex](evidence/codex-native-relay.json), [Claude](evidence/claude-native-relay.json) |
| 3호스트 Codex | `node evals/three-host-native-live.mjs FULL_SHA EVIDENCE_PATH` | [실제 12회](evidence/three-host-native-after-evidence-fix.json), 소스 48982897 |
| OpenCode Go 개발 | `node evals/opencode-go-live.mjs EVIDENCE_PATH PRIVATE_REQUEST_PATH` | [실제 4역할](evidence/opencode-go-development.json), 소스 cd8b1cbe |
| 모델 세션 재개 | `node evals/profile-resume-live.mjs PROVIDER OWNED_FIXTURE EVIDENCE_PATH` | [Codex PASS](evidence/codex-session-resume.json), [Claude PASS](evidence/claude-session-resume.json), [OpenCode FAIL](evidence/opencode-session-resume.json) |
| 실제 사용자 선택 | `UAH_RELEASE=ABSOLUTE_RELEASE node .qa/cli-environment/human-resume.mjs` | [파랑 답 이후 자동 완료](evidence/human-choice-resumed.json). 실행 소스의 보관본은 evals/cli-review-probes |
| 신규 GitHub | `node evals/github-profile-live.mjs APPROVED_CONFIG EVIDENCE_PATH` 및 보조 `github-field-roundtrip.mjs` | [API](evidence/github-new-wsl.json), [필드 변경/복원](evidence/github-field-roundtrip.json). 승인된 테스트 대상만 사용 |
| 정리 확인 | `UAH_RELEASE=ABSOLUTE_RELEASE node .qa/cli-environment/cleanup-probe.mjs` | [세 호스트 소유 자원](evidence/cleanup-final.json). 삭제 명령 아님 |

실제 모델/API 스크립트는 과금 가능 계정과 테스트 보드에 접근하므로 일반 `npm test`에 자동 포함하지 않습니다. 보관된 fixture/config는 private이며 ZIP에 포함하지 않습니다. 검토자가 같은 실제 시험을 재실행하려면 승인된 테스트 환경과 자신의 인증 프로필이 필요합니다.

최초 실패의 대표 원인과 수정은 다음과 같습니다.

- 원격 종료 직전 stdin EPIPE: 이미 종료된 transport를 안전히 처리하고 기존 receipt로 복구.
- 느린 WSL fsync 중 heartbeat 타임아웃: durable prepare 완료 후 deadline 시작. 데이터 동기화 보장 유지.
- 취소 시험의 1초 grace 부족: 실제 제품 기본 10초 유예로 검사. 강제 종료·EOF·짧은 연결 단절의 별도 검사는 유지.
- Mac의 긴 TMPDIR: fixture만 짧은 소유 `/tmp` 경로로 옮김. runtime socket 길이 제한은 유지.
- OpenCode MiMo: 계정 모델 권한 거절. 같은 호출 반복 없이 공식 허용 모델 사용.
- OpenCode 단일 JSON fence: 엄격 JSON 수집 보완 후 실제 4역할 성공. 복수 fence/다른 lease/잘못된 검증은 거부.
- OpenCode 재개: 실제 동일 세션과 이전 lease는 맞지만 응답 구분자 공백으로 정확 형식 FAIL. 추가 호출·기준 변경 없이 실패와 분석을 함께 보관.

원본 이름에 `final`이 있어도 실패한 파일이 있습니다. `linux-modules-final.txt`와 `three-host-native.json`은 이전 실패 자료이며 최종 성공 근거가 아닙니다. `main-linux-inventory.json`의 초기 CPU 음수 값은 잘못된 샘플로 폐기했고 수정된 `main-final-inventory.json`만 사용합니다. 파일별 출처와 SHA-256은 `evidence/source-manifest.json`에 있습니다.
