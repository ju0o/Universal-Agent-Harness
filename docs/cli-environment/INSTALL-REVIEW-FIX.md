# 설치 소유권·소스 보존 수정 — R6 / R7

상태: **PARTIAL_FOR_REVIEW**. 2026-11-27, MainPC 로컬 작업이며 승인된 R6·R7만 수정했습니다. [원래 독립 검토](CODE-REVIEW.md)는 `f01a24cd49db9a43951a43f5848c4e9177e5eaa4`로 먼저 커밋했고, 그 내용을 변경하지 않았습니다. R1–R5·원격 Worker·실제 SSH 통합은 coordinator 범위입니다.

## R6: 첫 쓰기 이전에 소유권 확인

두 설치 스크립트는 이제 공통 `scripts/install-ownership.py` 검사를 통과한 후에만 디렉터리 생성·다운로드·설치를 시작합니다. 기존 디렉터리에 먼저 `mkdir/chmod`하거나 소유권 표시를 덧붙이던 동작을 제거했습니다.

- 새 루트만 생성합니다. 이미 존재하는 루트는 정확한 `.uah-environment-owner`가 필요하며, **비어 있어도 표시가 없으면 거부**합니다. 기존 권한을 자동으로 고치지 않습니다.
- 절대 POSIX 경로, 전용 루트, 각 조상의 실제 디렉터리 여부·소유자·쓰기 권한을 검사합니다. 조상은 root 또는 실행 사용자 소유여야 하며, 다른 사용자에게 쓰기가 허용된 조상은 sticky 보호가 필요합니다. 루트와 쓰기 대상에는 group/world 쓰기를 허용하지 않습니다.
- 루트·조상·직접 쓰기 디렉터리의 symlink, 소유권 표시와 `env.sh`의 symlink/hardlink, 중첩 쓰기 경로의 외부·끊어진 링크와 특수 파일을 거부합니다. 같은 toolchain 안의 검증된 일반 파일로 향하는 네이티브 실행 별칭은 허용합니다.
- 기존 `env.sh`는 현재 스크립트가 생성할 내용과 **바이트 단위로 동일**한 이전 파일 또는 관리 헤더가 붙은 동일 파일만 인정합니다. 다른 내용이면 디렉터리를 생성하기 전에 거부하며, 수정된 사용자 설정을 인수하거나 덮어쓰지 않습니다.
- 환경 파일은 같은 루트의 mode `0600` 임시 파일에 쓴 뒤 재검사하고 `os.replace`합니다. 새 디렉터리는 `0700`이며, 같은 설정으로 반복하면 기존 파일을 다시 쓰지 않습니다. 버전·경로 변경으로 생성 내용이 달라지는 경우는 자동 마이그레이션하지 않습니다.
- `profiles`·`accounts`의 최상위 디렉터리만 확인합니다. 네이티브 인증·세션·캐시 내용을 읽거나 복사하지 않습니다. 재사용 도구의 내부 링크 검사는 `toolchain`·`downloads`·`bin`에 한정합니다.

두 Bash 스크립트와 Python 보조 파일을 **같은 scripts 디렉터리에 함께 배포**해야 합니다. 보조 파일이 없으면 첫 쓰기 전에 실패합니다. 스크립트의 `--check`는 같은 소유권 검사를 수행하고 종료하며 설치하거나 디렉터리를 만들지 않습니다.

```sh
# 전용 POSIX 사용자로 실행; 설치나 설정 변경 없이 검사만 수행
bash scripts/install-user-tools.sh --check
bash scripts/install-remote-tools.sh --check
```

보조 파일 내부 API는 표준입력으로 생성할 환경 파일 본문을 받고 `check ROOT`, `prepare ROOT`, `write-env ROOT`를 제공합니다. `prepare`는 새 소유 루트/레이아웃만 만들고, `write-env`는 이미 소유권이 확인된 루트에서만 동작합니다. 정상 종료는 0, 검사/작업 실패는 1입니다. 설치의 후속 네트워크·디스크 실패가 전체 도구 설치를 rollback한다고 주장하지 않으며, 그 경우 새로 만든 task-owned 부분 파일을 보존합니다.

## R7: manifest 없는 소스 overlay 중단

`stage-wsl-source.py`의 tar 생성·기존 WSL checkout 덮어쓰기·`wsl.exe` 호출을 제거했습니다. 실행 시 **exit 2**로 명확히 중단하며, 기존 scratch와 dirty 파일을 보존하고 검토된 커밋 번들에서 새 불변 release 디렉터리를 준비하도록 안내합니다. 자동으로 다른 staging 명령을 실행하지 않습니다.

이전 WSL scratch에는 목적지 소유권 manifest가 없으므로 현재 내용이 작업 소유 원본이라는 가정을 하지 않습니다. 실제 release staging과 `sync-release.sh` 적용은 coordinator가 새 목적지를 확인한 뒤 수행할 작업이며 이번 변경에서는 실행하거나 수정하지 않았습니다.

## 검증 증거

`evals/install-ownership.test.ts`는 실제 Python/Bash 자식 프로세스와 실제 Linux 파일시스템을 사용합니다. 모든 변경 대상·외부 링크의 합성 목표 파일은 테스트가 새로 만든 `/tmp/uah-installer-fixture-*` 아래에 있고, 테스트 후 그 정확한 루트만 회수합니다. 프로세스별 제한은 10초이며 설치 스크립트는 `--check`로만 실행했습니다.

| 검사 | 결과 | 범위 |
| --- | --- | --- |
| 저장소 dev dependency의 `tsc -p tsconfig.json` | PASS | 기존 TypeScript와 새 테스트 컴파일 |
| WSL `UAH-Ubuntu-24.04`, 사용자 `uah`, Node `v22.23.5` | **22 PASS, 0 FAIL, 0 SKIP** | 실제 파일 생성·링크·권한·반복·보존 검사, 5.58초 |
| 두 Bash 스크립트 `bash -n` | PASS | 실제 WSL Bash 구문 검사 |
| 두 Python 소스 `compile(...)` | PASS | bytecode 파일을 만들지 않는 구문 검사 |
| 기존 검토 보고서 및 runtime/기존 테스트 diff | 변경 없음 | 기존 original 70 및 account 테스트 수정 없음 |

최종 WSL 실행 명령:

```powershell
wsl.exe -d UAH-Ubuntu-24.04 -u uah --exec /home/uah/.local/share/uah/toolchain/node-v22.23.5-linux-x64/bin/node --test --test-concurrency=1 /mnt/c/Users/user/orca/workspaces/Universal-Agent-Harness/uah-accounts-20261127/dist/evals/install-ownership.test.js
```

원본 TAP 로그는 이 checkout의 `.qa/install-ownership-linux-final-22.txt`에 보존했습니다. 거부 테스트는 전후 파일 바이트·권한·소유자·inode·수정 시각·디렉터리 목록·링크 목표를 비교합니다. 빈/비어 있지 않은 미소유 루트, 잘못된 표시, 알 수 없는 환경 파일, hardlink, 조상/중첩 symlink, unsafe writable 경로, 기존 생성 환경의 재사용, atomic 환경 교체, dirty 소스 보존을 포함합니다. 최초 19개·확장 21개 실행도 통과했으며 최종 수치는 22개입니다. Windows에서 최초 19개 실행은 모두 **SKIP**이었고 Linux 성공 근거로 계산하지 않았습니다.

기존 전체 테스트는 이 스크립트 수정에서 다시 실행하지 않았습니다. 전체 native 설치·도구 업그레이드·실제 기존 toolchain 재설치·macOS 실행·외부 API/모델·login·SSH·원격 쓰기는 **NOT TESTED / NOT RUN**입니다. 사용자의 실제 계정 인증은 여전히 사용자 작업입니다. 검사와 쓰기 사이에 같은 OS 사용자가 악의적으로 경로를 교체하는 상황을 방어하는 sandbox나 동시 installer transaction은 제공하지 않으므로 같은 루트의 설치는 직렬로 수행해야 합니다.

## 통합 정보와 정리

세 기존 스크립트는 `F:/Universal-Agent-Harness`의 실제 소스를 복사한 뒤 수정했습니다. 복사 원본 SHA-256은 아래와 같으며, 수정 완료 시 공유 checkout의 같은 파일이 여전히 이 해시임을 확인했습니다.

| 파일 | 복사 원본 SHA-256 |
| --- | --- |
| `install-user-tools.sh` | `f5cce589c25885d448877140c981f86c975232860f9f2bf376619834f96fbe5d` |
| `install-remote-tools.sh` | `db24de852178479505b2a2bb966562566fb271c9291dca1395dccdbc93c6a06a` |
| `stage-wsl-source.py` | `96dbf0330643e746522e428eb54de59d335608d24e8e580055621be0d32c5e55` |

이 worker의 오래된 기준 커밋에는 scripts 파일이 없어 구현 커밋에서는 추가 파일로 나타납니다. Coordinator 통합 시 기존 세 파일의 add/add 충돌을 이 수정 내용으로 해결하고, 새 `install-ownership.py`를 함께 포함해야 합니다. 다른 runtime·CLI·package·scripts 파일은 수정하지 않았습니다.

정리 상태: **DONE** — 테스트 소유 임시 루트와 자식 프로세스를 회수했으며 기존 WSL scratch·실제 도구·계정 홈·Orca·전역 설정은 변경하지 않았습니다. Checkout, 생성된 dist, 기존 node_modules, 검토 문서 및 ignored 증거 로그는 통합을 위해 보존했습니다. 공통 Git ownership sidecar는 덮어쓰지 않았고 이 worktree 전용 기록만 갱신합니다.
