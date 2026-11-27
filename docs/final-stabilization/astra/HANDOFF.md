# Astra 최종 안정화 인계

- 상태: completed / PARTIAL_FOR_REVIEW (통합·독립 검토 대기)
- 작업: task_81dfc8311bd5 / dispatch ctx_ccd4b50896e0
- 세션: orca_session_id:2340ec23-6c22-43dd-8202-95c12e96fea9
- 담당: Astra GPT-6 (지정 모델 gpt-6-astra), 추가 작업자 없음
- Windows 경로: C:\Users\user\orca\workspaces\Universal-Agent-Harness\uah-final-astra-20261127
- 브랜치: ju0o/uah-final-astra-20261127
- 시작 HEAD: a350297d0295f435a46a62349119b280e1941ee1
- 보존 기준: e4ab42e43adb73670b7dbef97ddcd338d89303ae
- 초기 상태: 추적/스테이징/미추적/ignored 출력 모두 없음; 작업 트리 깨끗함.
- 공통 Git 디렉터리: F:/Universal-Agent-Harness/.git. 기존 coordinator 소유권 sidecar 읽음, 수정하지 않음.
- 소유: runtime/accounts.ts, runtime/controller.ts, runtime/remote-worker.ts, evals/accounts.test.ts, evals/remote-worker.test.ts, evals/stabilization.test.ts, scripts/astra-*, docs/final-stabilization/astra/**.
- Linux 격리 경로 예정: /home/uah/src/uah-final-astra-81dfc8311bd5. 기존 checkout/설치 release는 수정하지 않음.
- 검증 계획: 네 기존 실패 집중 재현 → 지연 구간 측정/수정 → 같은 한계의 집중 재검사 → 고정 커밋의 Windows/WSL 전체 검사 및 bare wsl PTY.
- 자원: 기존 보존 작업 트리/캐시/정책 차단 파일 유지. 새 테스트 프로세스만 소유권으로 회수.

## 완료 인계

- 코드 커밋: `032adb0f1e94671d4db291e61db79b8c1111a424`. 후속 `2788638434be83b5e4fced05b680fdf4656e2af7`은 진단/문서만 변경합니다.
- [Draft PR #14](https://github.com/ju0o/Universal-Agent-Harness/pull/14), base `review/baseline-e4ab42e4`. [Bug #12](https://github.com/ju0o/Universal-Agent-Harness/issues/12), 관련 #2/#6/#9. main/병합/배포/Actions 없음.
- WSL 전체: 코드 커밋에서 208 중 200 통과/0 실패/Windows 전용 8 제외. UAH_TMUX_LIVE=1 실제 검사 포함.
- Windows 전체: 후속 문서 커밋에서 208 중 173 통과/0 실패/기존 POSIX·tmux 35 제외. runtime/evals/package/tsconfig는 WSL 코드 커밋과 동일.
- 기존 네 대상은 전체 및 집중에서 모두 통과. 초기 3/4 실패와 과거 0/4 로그는 삭제하지 않았습니다. USB 저장 지연과 동시 I/O 영향, 과거 syscall 원인 확정 한계는 REPORT에 명시했습니다.
- 기본 WSL은 UAH-Ubuntu-24.04 / uah. 대화형 셸만 env.sh를 source하며 자동 Controller는 없습니다. 복구: `wsl --set-default docker-desktop`, `.bashrc.before-astra-81dfc8311bd5` 백업.
- 실제 Linux clone: `/home/uah/src/uah-final-astra-81dfc8311bd5`, HEAD `2788638434be83b5e4fced05b680fdf4656e2af7`. 검토 보존.
- 자원: 소유 PTY 종료, Linux checkout 참조 프로세스/lock 0, Windows 소유 테스트 프로세스 0. Worktree/commit/evidence/backup 보존. Coordinator가 Orca dispatch release를 담당합니다.
- 제출 최종 HEAD는 이 문서 이후 evidence-only 커밋과 worker_done에 기록합니다. 검증하지 않은 후속 SHA를 전체 검사 SHA로 쓰지 않습니다.
