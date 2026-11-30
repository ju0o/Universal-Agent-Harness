# Harness Manager 검증 증거 (2026-11-29 업데이트: Memory 필터·#30 적용범위·#31 Codex/OpenCode)

매핑 근거: 공식 문서(memory/MCP/skills/ codebase#codex) + 설치된 Claude Code 2.1.331, Codex CLI 0.172.0, OpenCode 1.19.6 + 실측.

## 카드-공식 구조 매핑

- Context: 매 세션 시작 시 읽히는 지침 (사용자·프로젝트 CLAUDE.md, CLAUDE.local.md, 관리 지침, AGENTS.md)
- Memory: 자동 기억만 (`~/.claude/projects/<slug>/memory/`, MEMORY.md 인덱스+주제 파일). CLAUDE.md를 나누어 기억처럼 보이지 않는다.
- Rules: `.claude/rules/*.md` (paths 범위 표시). 없으면 빈 상태. permissions는 별도 실행 권한으로 분리.
- Skills: SKILL.md 이름·설명·사용 목적·방법·모델·도구·범위. 편집 가능.
- Roles: 에이전트 지침·담당·모델·지원 도구. 편집 가능.
- Hooks: 언제·조건·무엇을·상태·범위. 실행 효과와 구분 표시.
- Tools: `claude mcp list` 결과(상태·방식·범위) + 플러그인 이름 + 프로젝트 .mcp.json. `~/.claude.json`은 읽지 않는다. 없으면 단정하지 않는다.
- Settings: 의미+현재값 우선 표시, 항목별 입력(선택/토글/텍스트), 실행 권한 추가·삭제, 원본 보기 유지.

## GUI 스크린샷 (실제 앱, 숨은 창 캡처)

- 01-select ~ 03-funcs, 04-skills, 05-skill-detail, 05b-memory, 05c-tools, 05d-rules, 06-hooks, 07-diag (Claude 기준)
- codex-01-select, codex-02-home: Codex 동일 흐름 (funcs/skills/detail/memory/tools/rules/hooks/diag 동일 구조로 동작 확인)
- opencode-01-select, opencode-02-home, opencode-03-funcs, opencode-05c-tools: OpenCode 동일 흐름
- ui-t01 ~ ui-t06: 격리 픽스처에서 UI로 직접 수행한 탐색→기능→설정→미리보기→저장→재열람→복구 (`uitest` pass:true, 디스크 검증, 픽스처 원복)

## 테스트·실측

- `npm test`: 전부 통과 (공식 매핑·마스킹·병합·허용범위·Memory 필터·#30 우선순위·#31 Codex/OpenCode 스캔·회귀).
- 인증·민감 파일 읽기 시도 0, 실제 사용자 설정 변경 0, 추가 모델 호출 0.
- 앱 코드 약 540KB, 로드 약 0.7초, 유휴 RAM 약 311MB(Chromium 기준선).

## Windows Native · Codex 홈 선택 (2026-11-30)

- `codex-02-home.png`: 기존 UI, Codex 홈 선택 UI 추가 전.
- `codex-profiles-20261130.png`: Windows Native 앱에서 현재 환경/HOME 및 Codex 홈 선택·설정 루트를 표시한 실제 앱 캡처. 인증값과 동적 Orca 계정 경로는 포함하지 않음.
- 검증: `npm test` 57 passed / 0 failed / 0 skipped; `npm run build` PASS; `npx electron . --smoke-gui` PASS; 격리 fixture UI 저장·복구와 Windows 실제 Codex 홈 전환 PASS.
- Codex 홈 발견은 `CODEX_HOME`이 설정된 현재 프로세스에서 6개, 해당 override가 없는 격리 실행에서 5개. 경로 resolver 단위 테스트는 Windows/WSL/macOS/Linux 모두 통과.
- Native WSL/macOS/Linux 앱 실행은 NOT TESTED. Codex 폴더 선택 등록 대화상자의 직접 클릭 검증은 NOT TESTED; 등록/해제 함수는 단위 테스트 통과.
- 인증 파일 내용 읽기 0; 실제 사용자 설정 변경 0; 모델 호출 0. PR #35는 Draft이며 미병합·미배포.
