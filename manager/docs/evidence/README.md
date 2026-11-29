# Harness Manager 검증 증거 (2026-11-29, Windows, 기능 중심 UI 개편 후)

## GUI 스크린샷 (실제 앱, 숨은 창 캡처)

- `01-select.png` — AI 선택 첫 화면
- `02-home.png` — Home: CLI 버전 + 기능 살펴보기 진입
- `03-funcs.png` — 기능 카드 8종 (Context/Memory/Skills/Hooks/Roles/Rules/Tools/Settings),
  실제 발견 수·빈 상태 표시. 파일 경로·JSON 키는 최상위에 없음
- `04-skills.png` — Skills 목록 (실제 SKILL.md 이름+설명+범위)
- `05-skill-detail.png` — 스킬 상세 (이름·설명·방법·원본 버튼)
- `06-hooks.png` — Hooks 목록 (언제→무엇을, 조건, 사용자는 전역/프로젝트)
- `07-diag.png` — 진단 (적용 여부 모름 명시)
- `ui-t01-select.png` ~ `ui-t06-restored.png` — 격리 픽스처에서 UI로 직접 수행한
  탐색→기능→설정→미리보기→저장→재열람→복구와 `uitest` 리포트 (pass:true, 8단계)

## 실측 (동일 머신)

- 앱 코드+문서+증거: 약 525KB (Electron 런타임 별도, 프로젝트-로컬 약 211MB)
- 시작: 창+렌더러 로드 약 0.7초 (`--smoke-gui` 전체 3.2초 중 2.5초 대기 제외)
- 유휴: electron 프로세스 WorkingSet 합 약 311MB, 10초 추가 CPU 약 0.1초
  (Chromium 기준선. Tauri 전환은 추후 실측 비교 후 판단, 전면 재작성 없음)

## 테스트

- `npm test`: 34개 전부 통과 (픽스처, 실제 환경 읽기 전용, 경로 허용, 비밀값 마스킹, diff)
- 실제 사용자 설정 변경 0. 인증·민감 파일 읽기 시도 0 (테스트로 보장).
- `--scan-test`: 실제 JSON (claude 2.1.331, settings json-ok 등)
- `--uitest <격리 프로젝트>`: UI 전 흐름 통과 + 디스크 내용 검증 + 픽스처 원복
- 시각적 최종 확인과 실제 HOME 설정 편집 실증은 사람 승인 후 별도 (#29)
