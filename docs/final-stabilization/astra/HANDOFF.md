# Astra 최종 안정화 인계

- 상태: active / PARTIAL_FOR_REVIEW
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
