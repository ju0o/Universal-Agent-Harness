# 독립 검토 요청 — PARTIAL_FOR_REVIEW

기준: `ea5e37ba84be23ee63502aa48a26e99d6459874e`. 최신 커밋은 ZIP의 `package-manifest.json`, 실행 증거와 소스의 대응은 `source-manifest.json`을 확인해 주세요.

[REPORT.md](REPORT.md)에서 실제 AI/API/OS 검증과 Mock, 실패, 미검증을 구분했습니다. 기존 Controller와 DB를 재사용하며 새 Scheduler/상주 관제 서비스는 없습니다.

검토 우선순위:

- `runtime/inspector.ts`: 읽기 전용 DB, 실행별 메타데이터 결합, 실제 ACK/다음 실행 구분, 알려지지 않은 상태의 처리.
- `runtime/tmux.ts`, `panel.ts`, `environment-cli.ts`: 소유 세션/Pane 검증, 동일 registry, pane 종료와 작업 실행 분리, 낮은 조회 빈도, SSH 조회 취소.
- `runtime/cleanup-inspector.ts`, `host-inspector.ts`: 작업 소유권, 종료 증거, 미커밋 보존, PID만으로 삭제/종료하지 않는 경계.
- `runtime/github-decisions.ts`: 지정된 사람과 Issue/요청 이후 댓글 검증, 단순 선택의 유일성, 모호한 답 보존, 원자적 답변+출처 기록.
- WSL에서 재현된 계정 잠금/시간 한도 실패 4개. 테스트를 완화하거나 실패를 성공으로 바꾸지 않았습니다.

실제 터미널 원본은 `screens/*.txt`와 `.cast`입니다. PNG는 해당 캡처 텍스트를 기존 headless Chromium에서 렌더링한 것입니다. 물리 데스크톱 스크린샷이나 고정 예시 상태가 아닙니다.

긴 UUID 없는 답변은 자동 계약 검사로 검증했고, 실제 GitHub→Claude 재개는 사용자가 작성한 ID 포함 댓글로 검증했습니다. 이 둘을 혼동하지 마세요. 실제 원격 커밋 반환은 이전 실제 Codex 변경을 별도 복제본에 커밋해 SSH로 전달하고 격리된 MainPC 복제본에 cherry-pick한 검증입니다. 운영 branch 병합이나 remote push가 아닙니다.

전체 하네스 독립 승인은 아직 없고 이번 제출도 운영 적용 승인이 아닙니다. 승인 전 운영 프로젝트 전환·Orca 제거·배포를 진행하지 않습니다.
