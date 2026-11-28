# Passive Harness (독립 컴포넌트)

일반 CLI(`claude`, `codex`, `opencode`)를 평소처럼 실행하면 적용되는 업무 역량 강화 환경.
Active Orchestration 없이 단독 동작한다. 별도 실행 명령·필수 DB·상주 AI·강제 멀티에이전트를 요구하지 않는다.

## 취득

```text
# 이 저장소에서 harness/ 만 취득 (예시)
git clone --no-checkout https://github.com/ju0o/Universal-Agent-Harness.git uah
cd uah
git sparse-checkout init --cone
git sparse-checkout set harness
git checkout <sha>
```

## 설치 (기존 설정 보존)

Windows (PowerShell):

```powershell
.\harness\install.ps1
.\harness\install.ps1 -TargetHome $HOME
```

POSIX:

```sh
sh harness/install.sh
sh harness/install.sh --target-home "$HOME"
```

- 기존 `CLAUDE.md` / `AGENTS.md` / OpenCode 설정이 있으면 덮어쓰지 않고 백업(`*.uah-backup-*`) 후 import 한 줄만 추가한다.
- 반복 설치는 멱등하다. 제거·복구는 `uninstall` 스크립트 참조.

## 제거·복구

```powershell
.\harness\uninstall.ps1
```

```sh
sh harness/uninstall.sh
```

백업 파일에서 원본을 복원하고 추가한 import 줄만 제거한다.

## 검증

```sh
node harness/verify.mjs
node harness/scripts/search-memory.mjs --query "relay" --top 3
```

실제 초기 로딩 증거는 설치 대상 HOME에서 해당 CLI를 실행해 bootstrap이 읽혔는지 확인한다.
경로 안내와 실제 로딩 증거를 구분한다.

## 구성

- `bootstrap.md`: 공통 최소 지침. 상세 내용은 관련성에 따라 점진 로딩.
- `providers/`: 공급자별 실제 진입점과 import 방법.
- `memory/`: Project+Role 중심 파일 기반 경험. `_index.json` + 검색 스크립트.
- `install/uninstall/verify`: 기존 설정 보존·멱등·복구.

상세 제품 정의는 `../docs/PRODUCT_DEFINITION.md`, 분류는 `../docs/SEP-01-MATRIX.md`.
