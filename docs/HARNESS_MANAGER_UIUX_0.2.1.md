# Harness Manager UI/UX 0.2.1

기준 커밋: `a501a64` · PR #35 · 2026-11-30

V0.2.0의 2열 기능 대시보드와 공급자 전환 구조는 유지했다. 이번 변경은 항목의 의미와 적용 상태를 빠르게 이해하도록 표시를 고치고, 실제 발견 데이터와 상세 편집 경로 사이의 잘못된 연결을 수정한다.

## 변경 사항

- 본문 글자 크기와 대비, 줄 간격, 긴 Markdown 본문 표시를 보완했다. 대시보드와 Compact 화면 틀은 유지하고 아이콘은 SVG로 통일했다.
- Context 행을 상세 화면의 Context 파일로 라우팅한다. 이전에는 선택한 지침이 `settings` 종류로 처리되어 원본 텍스트처럼 보이고 참조 관계도 확인할 수 없었다.
- Context 상세에서 fenced code와 inline code를 제외한 `@...md` 가져오기 표기를 찾는다. 동일 스캔 범위에서 정규화 경로가 일치하는 파일을 표시한다. 파일이 발견된 것과 세션에서 실제로 읽힌 것은 별도 상태이며, 외부 가져오기 승인도 확인하지 않는다.
- AGENTS.md 안내는 Claude Code 공식 규칙에 맞춰 조건부로 표현한다. Claude Code v2.1.277 이상에서 작업 디렉터리와 상위 경로에 CLAUDE.md 계열 파일이 없을 때 AGENTS.md를 읽는 조건이 있다. Manager는 실제 세션 로딩을 검증하지 않는다. [Claude Code 공식 메모리·지침 문서](https://code.claude.com/docs/en/memory)
- Context의 선택 파일은 “누락 오류” 대신 “선택적으로 지침 추가”로 표시한다.
- Memory는 MEMORY.md 색인에 적힌 파일명만 상세 본문처럼 보여주던 문제를 수정했다. 발견된 topic 파일과 색인 항목을 모두 읽고 Markdown 본문, 제목, 미리보기로 표시한다. 제목/본문 검색과 프로젝트 필터를 제공한다. 저장소 slug가 Manager에 등록되어 실제 스캔된 경로와 정확히 대응할 때만 프로젝트명을 표시하고, 아니면 “프로젝트 확인 안 됨”으로 둔다.
- Hook은 이벤트별로 그룹화하고 동일 이벤트의 각 항목을 구분한다. 조건(matcher), 명령, 범위, timeout 또는 공급자 기본값을 나눈다. matcher가 없으면 명령 내부 조건을 검사하지 않았다고 표시한다. 명령 텍스트에 Paseo, Orca, Herdr가 나타난 경우에만 해당 문자열 근거를 표시한다. 명령은 실행하지 않는다.
- Skills/Roles/Rules/Settings에서 미분류 파일명 및 설정 키를 사용자용 이름으로 대체하고 원본 식별 정보는 고급 영역으로 옮겼다. 프로젝트 화면은 폴더 선택, 검색, Manager에 저장된 최근 프로젝트를 우선하고 직접 경로 등록은 고급 섹션에 둔다.

## 검증

- `npm test`: 72/72 통과 (26개 suite, 실패 0).
- `npm run build`: TypeScript 및 Vite production build 통과. 기존 `ui-utils.ts` 정적/동적 import 혼용 경고는 남아 있다.
- Windows x64 Portable 패키징 통과: `manager/release/Harness-Manager-0.2.1-portable.exe`, 94,328,851 bytes, SHA-256 `A6D39A3F6E0188223F5C5B2C6BEF69BEADE8F8AD218EC27EB4D45258087DC468`.
- 패키지 `--smoke-gui` 종료 코드 0.
- 격리 합성 Claude 설정을 사용한 Electron renderer tour와 Memory 목록/상세 캡처. 사용자 설정·기억은 읽거나 변경하지 않았다.
- 기존 Portable 0.2.0 SHA-256 `26A6B21F4C85DD8D390D83C653FC39CBB4A1B864834FF4FB42CA0F8E285C03DE`, 0.1.0 SHA-256 `0221831850DE823B4546DF62C4DD1840374906132CB69FA9F74028067868ACEB` 확인. 기존 파일은 보존했다.

## 남은 확인 범위

- 이번 변경에서는 실제 사용자 설정 파일을 저장·삭제하거나 Hook을 실행하지 않았다. 백업/복구 보호 코드는 기존 회귀 검사를 통과했지만 이번 빌드에서 실제 사용자 데이터 대상으로 다시 수행하지 않았다.
- Native CLI가 지침을 실제로 적용했는지, 외부 참조 승인이 완료됐는지 확인하지 않았다. Hooks의 명령 내부 조건은 분석하지 않는다.
- Projects는 Manager가 저장해 둔 등록 경로를 사용한다. Claude Code/Codex/OpenCode의 별도 최근 프로젝트 기록은 이번 변경에서 탐색하지 않는다. 전체 드라이브 검색도 수행하지 않는다.
- 이 문서는 Electron Portable 실행 후보를 기록한다. 코드 서명, 공개 배포, PR 병합은 수행하지 않았다. 파일은 로컬 `manager/release/`의 개인용 산출물이다.

## 화면 캡처

숨김 Electron renderer에서 격리한 `CLAUDE_CONFIG_DIR`와 합성 기억 파일을 사용해 캡처했다. 사용자 기억이나 실제 설정 파일을 캡처하거나 수정하지 않았다.

![Memory 목록](harness-manager/evidence/uiux-0.2.1/memory-list.png)

![Memory 상세](harness-manager/evidence/uiux-0.2.1/memory-detail.png)
