# Harness Manager — Workspace W1 구현 기록 (V0.10, #40)

기준: Master Epic #27, Draft PR #35, V0.9.3 코드 `6afccba`/provenance `effaa38`. 이 문서는 V0.10 W1(#40)의 실제 구현과 검증을 기록한다. V0.9.3 이전 산출물과 Portable은 보존한다.

## 1. 정본 재사용 원칙

- 프로젝트 정본은 기존 CLI Registry `<root>/Registry/projects.json`, 이력은 `<root>/Registry/journal.jsonl`이다. **GUI 전용 중복 Registry/DB를 만들지 않는다.** Harness Manager가 같은 파일을 읽고, 등록 시 같은 파일에 원자적으로 쓴다.
- Registry 루트 해석 순서: 사용자가 선택한 값(앱 사용자 데이터 `workspace-settings.json`) > `WS_ROOT` 환경 변수 > 없음. 개인 절대경로를 제품 기본값으로 강제하지 않는다.
- Registry가 없거나 오류여도 기존 Harness 기능·인증·번역·세션은 그대로 동작한다.

## 2. 구현 범위 (W1 #40)

- **Workspace 탭**: 기존 Provider 화면의 탭에 `Workspace` 추가. 별도 프로그램을 만들지 않고 기존 Electron/React 구조를 확장.
- **조회/요약**: `parseRegistry`가 `projects.json`을 방어적으로 파싱. 프로젝트 수·보호 수·checkout·worktree 요약, 상태/보호/검색 필터, 상세(기준 경로·origin·planned_path·counts·사유·마지막 확인).
- **검색**: ID/이름/origin/기준 경로 부분일치.
- **등록**: 같은 `projects.json`에 추가. 쓰기는 백업(`Registry/backup/projects.<ts>.json`) + tmp→replace 원자적 교체 + `journal.jsonl` append. 중복 ID/이름 거부.
- **기준 경로 변경**: `planned_path` **메타데이터만** 변경하고 `path_migrated=false`로 둔다. 실제 파일 이동은 별도 작업(W2)이며 실행하지 않는다.
- **열기**: 대상 경로 검증 후 OS 파일 관리자로 연다(Electron `shell.openPath`). 경로 없음/Windows에서 열 수 없는 WSL 내부 POSIX 경로는 거부한다. 새 터미널·상시 실행 엔진을 만들지 않고 기존 세션을 변경하지 않는다.
- **경로 변환**: `ws.py`의 `to_native` 규칙을 그대로 포팅(`/mnt/<letter>` ↔ `<L>:\`, `/home/*`·`/mnt/wsl/*`는 Windows에서 그대로 유지).

## 3. W1에서 하지 않은 것 (다음 단계)

- 실제 파일/폴더 이동, Clone/Worktree 생성·정리, 실시간 Git 상태 = W2(#41).
- Tasks/Session/소유권 = W3(#42). Maintenance/Janitor 실행 = W4(#43). 다중 호스트 = W5(#44).
- Native CLI/tmux **자동 실행**은 이번에 구현하지 않았다(프로세스 자동 spawn·기존 세션 변경을 피하기 위함). 현재 "열기"는 OS 파일 관리자로 여는 것이며, 터미널에서 열기 옵션은 W1 후속 또는 W3에서 명시적 선택으로 검토한다. 이 사실을 완료로 과장하지 않는다.

## 4. 개인정보·안전 경계

- 실제 `projects.json` 내용·개인 절대경로·인증/세션 원문을 저장소나 제품에 내장하지 않는다. 검증은 익명 fixture와 읽기 전용 실제 Registry 확인으로만 한다.
- 등록·경로 변경은 사용자가 Registry 루트를 선택한 뒤 화면에서 명시적으로 실행할 때만 실제 파일에 쓴다. 검증 테스트는 임시 fixture 루트만 사용한다.
- 보호(PROTECTED)·활성(live_session)·Archive 상태는 조회에서 구분해 표시하며, W1은 삭제/이동을 수행하지 않는다.

## 5. 검증

| 확인 | 결과 |
|---|---|
| `npm test` (단위) | 173/173 — workspace-registry 9개 추가(파싱/요약, 경로 변환, 필터, 등록·중복 거부, 메타데이터 변경) |
| `--workspace-test` (GUI fixture, 격리 Registry) | 7단계 pass: 탭 열기 → 목록/요약 → 검색 → 상세 → 등록(같은 projects.json + journal + backup) → planned_path 메타데이터 변경 → 없는 경로 열기 거부 |
| 실제 Registry 읽기 전용 dogfood | CLI `ws status`와 GUI 파서 요약 일치: projects 64 · checkouts 72 · worktrees 253 (경로·내용 비노출) |
| `npm run build` | TypeScript + Vite production build 통과 |

## 6. 남은 제약

- 실제 파일 이동·worktree 관리·실시간 Git 상태는 W2 이후.
- Native CLI/tmux 자동 실행은 미구현(위 3절).
- Windows에서 WSL 내부 POSIX 경로(`/home/*`)는 직접 열지 않고 안내만 한다(원격/WSL 래퍼는 W5·기존 SSH 경로에서 검토).
- Registry 스키마의 최신 필드 일부(path_migrated, move_notes 등)는 파싱/표시 위주이며 쓰기 범위는 등록·planned_path로 제한한다.

## 7. 코드·Portable 대응

Portable: `manager/release/Harness-Manager-0.10.0-portable.exe` (215,719,496 bytes, SHA-256 `2AAD542CDABE9AF19FFE4DDD298B3CC1B99238F83FCE25BA1C2461064C2C1FE4`), `--smoke-gui` 종료 코드 0. 코드 커밋 `445d351daf4584526ced1fd62d2cd724bca388a3`. 이전 0.9.1·0.9.2·0.9.3 Portable은 그대로 보존한다.
