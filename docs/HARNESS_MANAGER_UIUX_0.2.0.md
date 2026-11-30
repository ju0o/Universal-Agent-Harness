# Harness Manager UI/UX 0.2.0

2026-11-30 · PR #35 · UI 사용성 개선 후보

## 사용 흐름 변경

- 실행하면 Claude Code의 기능 대시보드가 바로 열린다. 상단에서 Claude Code, Codex, OpenCode와 실행 환경을 바꾼다.
- 8개 기능은 2열 그리드로 제공한다. 목록 진입은 검색 가능한 한 줄 항목, 긴 설명과 실제 설정 파일은 상세 화면으로 이동한다.
- Projects는 폴더 선택, 경로 입력, 검색, 최근 사용 순 정렬을 제공한다. 최근 경로는 앱의 로컬 저장소에 최대 24개 기록한다.
- WSL 홈 등록·해제는 실행 환경 설정 화면으로 옮겼다. 개발 환경 기본값은 Windows Native이며, 새 WSL 홈의 기본 배포판은 `UAH-Ubuntu-24.04`를 우선 선택하고 `docker-desktop`은 피한다.
- CLI 발견, 설정 파일 발견, 실제 적용 여부를 별도로 표시한다. 적용 여부는 실행 세션에서 검증하지 않으므로 미검증으로 남긴다.
- Claude CLI 검색은 기존처럼 PATH의 `where.exe` 결과를 우선 사용하고, Windows GUI 프로세스가 오래된 PATH를 상속한 경우 사용자 설치 경로 `.local/bin/claude.exe`도 확인한다. 현재 MainPC에서 `where.exe claude`와 해당 파일 존재를 확인했다. WSL Windows-wrapper는 별칭 실행 파일 발견으로 표시하되 버전/실행 결과는 확인하지 않는다.

기존 공급자 탐색·편집·저장·백업·복구와 설정 보호 검사는 유지했다. AI 실행, Hook 실행, 세션 생성은 하지 않는다.

## 화면 증거

실제 Electron renderer를 숨김 창으로 실행한 뒤 캡처했다. 자동화된 GUI capture이며, 물리 데스크톱 조작이나 Mac/WSL Native 사용성 확인으로 간주하지 않는다.

![기능 대시보드](harness-manager/evidence/uiux-0.2.0/dashboard.png)

![프로젝트 탐색](harness-manager/evidence/uiux-0.2.0/projects.png)

추가 캡처는 로컬 ignored 출력 폴더 `manager/release/uiux-0.2.0/`에 있다. 포함된 저장소 이미지는 화면 증거용 두 장이다.

## 검증 범위

- `manager`: `npm test` — 26 suites, 72 passed, 0 failed.
- `manager`: `npm run build` — TypeScript 및 Vite production build 통과.
- `manager`: `npx electron . --shots release/uiux-0.2.0 ai-claude` — 대시보드, 기능 목록, 상세, Skills, Memory, Tools, Rules, Hooks, 진단, 프로젝트, WSL 연결 설정 캡처 완료.
- Windows x64 Portable `0.2.0`: 빌드 및 `--smoke-gui` 종료 코드 0.
- 설정 편집 테스트는 기존 격리 fixture를 사용한다. 실제 사용자 설정 파일은 변경하지 않았다.

## 개인용 Portable 후보

- 새 파일: `manager/release/Harness-Manager-0.2.0-portable.exe` (Windows x64, SHA-256 `26A6B21F4C85DD8D390D83C653FC39CBB4A1B864834FF4FB42CA0F8E285C03DE`).
- 기존 `0.1.0` 파일은 그대로 보존되며 SHA-256은 기존 기록과 같은 `0221831850DE823B4546DF62C4DD1840374906132CB69FA9F74028067868ACEB`이다.
- 새 파일은 로컬 개인용 후보이며 저장소에 바이너리로 추가하거나 공개 배포하지 않았다. Portable은 코드 서명되지 않았고 전용 EXE 아이콘도 설정되지 않았다.

## 남은 범위

- WSL Native CLI 실행·인증, macOS/Linux Native GUI, ASUS, 원격 관리, 실제 provider 적용 상태는 이 작업에서 검증하지 않았다.
- Native 디렉터리 선택은 Windows 환경에서만 연결을 구현했다. WSL 프로젝트는 기존 `\\wsl$` 경로 입력 방식을 유지한다.
- GitHub PR #35는 Draft이며 병합·배포하지 않았다.
