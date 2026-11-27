# 독립 코드 검토 요청

상태: **PARTIAL_FOR_REVIEW**. 새 CLI 테스트 환경 설치 권한과 운영 전환 권한은 별개입니다. 전체 소스의 ChatGPT 독립 승인은 아직 없습니다.

ZIP의 `PACKAGE-INDEX.md`, `package-manifest.json`, [REPORT](REPORT.md), [WBS](WBS.md), [아키텍처](ARCHITECTURE.md) 순서로 확인해 주세요. 기준 093edc88 대비 전체 변경과 정확한 Git archive를 포함합니다. 개인 인증·세션·전역 설정 원문은 반출하지 않습니다.

특히 다음을 검토해 주세요.

1. `accounts.ts`, `environment-cli.ts`, `auth-process.ts`: 호스트별 프로필과 기존 세션의 불변 연결, native auth 실패/취소 시 잠금 보존.
2. `profile-executor.ts`, `posix-group.ts`, `posix-managed.ts`: 실제 Provider의 서로 다른 argv, 구조화 결과, 외부 verifier, cleanup proof와 소유 프로세스 경계.
3. `remote-worker.ts`, `remote-run.ts`: 중앙 배정, heartbeat/lease, 중복 실행과 이전 실행자 결과 차단, SSH 단절 후 durable receipt 복구.
4. `profile-github.ts`, `github.ts`: 승인된 테스트 대상만 쓰는 Outbox, 인증 프로필 고정, API 오류/중복/상태 불일치 복구.
5. 설치·sync 스크립트의 경로/소유권, dirty workspace 보존, Windows와 WSL을 동시에 편집하지 않는 구성.
6. 원본 실패·Mock·실제 OS·실제 모델·실제 API의 구분과 최종 증거의 소스 대응.

초기 및 후속 검토의 REQUEST CHANGES 원본과 제한된 해결 판정을 모두 포함합니다. 부분 판정을 전체 승인으로 해석하지 말아 주세요. 이후 추가한 `opencode-go.ts`, OpenCode 단일 JSON fence 처리와 profile 실행의 Store 전달도 새 검토 대상입니다. 사용자 로그인과 실제 파랑 선택은 반영됐으며 두 번째 실제 Team 계정 전환, 원격 변경 커밋 반환, 프로세스 수용 한계는 REPORT에 구분했습니다.

검토 후에도 별도의 사용자 적용 승인 전에는 운영 프로젝트 전환·Orca 제거·push·병합·배포를 진행하지 않습니다.
