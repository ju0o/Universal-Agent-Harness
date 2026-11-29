# Harness Manager 검증 증거 (2026-11-29, Windows)

## GUI 스크린샷 (실제 앱, 숨은 창 캡처)

- `01-select.png` — AI 선택 첫 화면 (Claude Code만 활성, Codex/OpenCode는 다음 단계 표시)
- `02-home.png` — Home: CLI 버전, user-settings와 실제 섹션 자식들
  (permissions/model/skillOverrides/hooks/statusLine/enabledPlugins — 설치된
  settings.json에서 발견된 항목), 경로·상태 배지
- `03-detail.png` — 항목 상세
- `04-projects.png` — 프로젝트 탭 (빈 상태 안내)
- `05-roles.png` — Agents·Roles 탭
- `06-diag.png` — 진단 탭 (적용 여부 모름 명시)
- `ui-t01-select.png` ~ `ui-t06-restored.png` — 격리 픽스처 프로젝트에서
  UI로 직접 수행한 탐색→편집→미리보기→저장→재열람→복구 흐름과
  `uiTest` 리포트 (pass:true, 7단계).

## 실측 (동일 머신)

- 앱 코드(의존성·빌드 산출 제외): 약 154KB
- Electron 런타임 바이너리: 약 211MB (프로젝트-로컬)
- 시작: 창+렌더러 로드 약 0.8초 (`--smoke-gui` 전체 3.3초 중 2.5초 대기 제외)
- 유휴: electron 프로세스 WorkingSet 합 약 312MB, 10초 추가 CPU 0
  (Chromium 기준선. Tauri 전환은 추후 실측 비교 후 판단, 전면 재작성 없음)

## 테스트

- `npm test`: 25개 모두 통과 (픽스처 + 실제환경 읽기전용 + UI 헬퍼).
  실제 사용자 설정 변경 0. 인증·민감 파일 읽기 시도 0 (테스트로 보장).
- `--scan-test`: 실제 JSON (claude 2.1.331, settings json-ok 등).
- `--uitest <격리프로젝트>`: UI 전 흐름 통과 + 디스크 내용 검증.
- 시각적 최종 확인과 실제 HOME 설정 변경 실증은 사람 승인 후 별도.
