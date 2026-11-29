# Harness Manager (M1/M2 + #30 적용 범위 + #31 Codex/OpenCode)

Native-first 로컬 데스크톱 앱. 공식 AI 환경을 탐색·수정·복구한다.
새 하네스·모델 실행 엔진을 설치하지 않는다. 동일 UI로 Claude Code,
Codex, OpenCode를 탐색하며, 공급자별 공식 구조 차이만 분리한다.

## 기술 결정 (실측 기반)

- Tauri 2는 이 환경에서 빌드 불가: Rust 툴체인 없음, MSVC 없음
  (`cl.exe` 부재 — Tauri Windows 빌드 필수), 전역 설치는 범위 밖.
  WebView2 158 시스템 설치는 확인됨.
- M1/M2는 **Electron + React + Vite + TypeScript** (Node만으로 빌드·실행,
  프로젝트-로컬 설치). 스캔 코어(`electron/scan.ts`)는 순수 TS 모듈이라
  나중에 Tauri(Rust 명령)로 옮겨도 규격이 유지된다.
- 스캔·탐색은 모델 호출·Hook 실행·쓰기를 절대 하지 않는다.

## 실행·검증

```powershell
npm install --no-audit --no-fund   # 프로젝트-로컬
npm test                            # 코어 빌드 + 전체 테스트 (픽스처 + 실제환경 읽기전용)
npm run build                       # 코어 + UI 빌드
npx electron . --scan-test [--provider codex|opencode] [--project-dir <경로>...]   # 실제 환경 스캔 JSON
npx electron . --smoke-gui          # 숨은 창 생성 + 렌더러 로드 확인
npx electron . --shots <dir> [ai-claude|ai-codex|ai-opencode]   # 화면별 스크린샷
npx electron .                      # 실제 앱 실행
```

## #28 범위 (읽기 전용)

- Claude CLI 존재·버전, 설치 경로 vs 설정 경로 구분.
- 사용자 전역 파일(설정/기억/에이전트/스킬/프로젝트 폴더) 존재·파싱 상태.
- 인증·민감 설정은 존재 여부만 (내용 읽기 금지 — 테스트로 보장).
- 프로젝트 경로(사용자 지정) + Git worktree 감지. 파일 존재와 실제 적용은
  구분하고 적용 판단은 `unknown`으로 둔다 (#30 범위).
- macOS/Linux는 미검증 범위로 명시한다.

## #29 범위 (편집)

상세 화면에서 공식 파일 편집·미리보기·저장·복구. 저장은 전체 백업 후,
동시 변경 감지 시 덮어쓰기 금지. 인증·토큰 파일은 편집 대상에서 제외.
모델 호출 없이 스캔+편집만으로 동작한다.

## #30 적용 범위·우선순위 분석

관리 > 로컬 > 프로젝트 > 사용자 순으로 같은 키의 유효값을 계산하고
목록형은 병합한다. 동일 키 충돌을 표시하고, 프로젝트 allow는 신뢰 전
미적용·deny/ask는 즉시 적용임을 안내한다. 실제 로딩 확인(`/status`,
`claude doctor`)은 사용자가 직접 수행하며 앱이 모델을 호출하지 않는다.

## #31 Codex·OpenCode 지원 (동일 UX, 구조만 분리)

- Codex: AGENTS.md/override·config.toml(섹션·키만 표시)·hooks.json·skills·agents(.toml)·project chain(루트→현재)·`codex mcp list` 상태. 지원 안 함: 자동 기억 내용 표시(sqlite), 프로젝트→전역 아닌 추가 스코프.
- OpenCode: AGENTS.md·opencode.json(c)(주석 보존 읽기)·skills·프로젝트 설정·`opencode mcp list`·plugins 이름. 지원 안 함: agents/commands 전용 폴더(없으면 빈 상태), MCP OAuth 실행.
- 공통: Memory 프로젝트 필터, 파일 발견≠적용 구분, 경로 기반 편집 허용, 원자 저장·복구, 비밀값 마스킹.
