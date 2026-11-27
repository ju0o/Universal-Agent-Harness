# 새 CLI 환경 구조

기존 093edc88의 Controller, SQLite, Outbox, Context, Handoff, 검증/정리 상태 전이를 재사용합니다. 새 환경은 운영 프로젝트와 별개입니다.

```mermaid
flowchart LR
  UI[tmux / Harness CLI] --> C[MainPC WSL Controller]
  C --> DB[(로컬 SQLite)]
  C --> G[승인된 GitHub 테스트 보드]
  C --> L[MainPC Worker]
  C -->|SSH + lease + heartbeat| A[ASUS Worker]
  C -->|SSH + lease + heartbeat| M[Mac Worker]
  L --> LP[MainPC 계정 프로필]
  A --> AP[ASUS 계정 프로필]
  M --> MP[Mac 계정 프로필]
```

- `accounts.ts`: 호스트별 private 인증 홈을 참조합니다. Registry에는 프로필 선택·모델·확인 상태·실행/세션 연결과 식별 지문만 저장합니다. 전역 활성 계정을 바꾸지 않고 인증 파일을 호스트 간 복제하지 않습니다.
- `profile-executor.ts`: 선택한 계정을 실행에 고정하고 Provider마다 다른 argv/env를 구성합니다. Controller가 고정된 외부 verifier를 실행하며 모델의 성공 주장만으로 검증 완료 처리하지 않습니다. `resumeSessions`는 이미 해당 프로필에 연결된 세션만 허용합니다.
- `auth-process.ts`, `auth-supervisor.ts`: 인증 출력은 사용자 TTY 또는 제한된 메모리에만 둡니다. 소유 프로세스 그룹 종료 증명이 없으면 계정 잠금을 유지합니다.
- `posix-group.ts`, `posix-supervisor.ts`: 새 프로세스 그룹을 생성하고 종료·취소·기한·출력 초과·Controller 연결 종료를 처리합니다. 소유 PID를 과거 기록만으로 복원해 종료하지 않습니다. **별도 setsid/process group으로 빠져나간 후손까지 강제 수용하는 cgroup/컨테이너 보장은 아닙니다.** 실제 Agent와 원격 모델의 최종 회수 검증이 필요합니다.
- `remote-worker.ts`: 원격 DB 없이 assignment/heartbeat/cancel/receipt를 교환합니다. 작업·lease·host·workspace의 해시를 고정하고 동일 실행은 영수증만 재전달합니다. 불완전한 과거 실행/소유권 불일치는 재실행하지 않습니다.
- `remote-run.ts`: 중앙 Store가 슬롯·Issue 유일성·lease를 관리합니다. 수신 실패는 자원을 남겨 격리하며, reconnect는 기존 영수증을 읽어 정리만 확인합니다. 만료 실행의 Handoff를 적용하지 않습니다.
- `tmux.ts`: 전용 소켓과 세션 nonce를 사용합니다. tmux 소멸이나 마지막 출력 문장을 작업 성공으로 사용하지 않습니다. 대화형 shell과 비대화형 로그 모니터를 구분합니다.

정본 source는 Git 커밋/로컬 bundle로 전달하고 호스트마다 새 `releases/SHA`에 설치합니다. 상태·계정·로그·시험 작업은 Linux/Mac 로컬 파일시스템의 UAH_HOME 아래에 남깁니다. F: 작업 디렉터리를 WSL이 동시에 편집하지 않습니다. 기존 scratch overlay는 검토 중 자료로 보존하며 설치 경로로 사용하지 않습니다.

한계: 영수증/잠금이 손상되거나 프로세스 종료를 확인할 수 없으면 자동으로 탈취하지 않습니다. 같은 OS 사용자/root의 악의적인 파일 교체를 막는 보안 경계는 아닙니다. 비용을 알 수 없으면 `null`과 예약 예산을 구분하며 실제 청구 비용을 추정하지 않습니다. Quick/Deep/Hotfix 별도 실행 정책은 기존 코드에 없으므로 구현했다고 표시하지 않습니다. 현재 실제 역할 흐름은 Planner→Builder→Evaluator→Finish입니다.
