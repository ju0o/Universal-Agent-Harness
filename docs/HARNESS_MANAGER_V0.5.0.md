# Harness Manager V0.5.0 — Local-first Inspector 착수

기준 커밋 `6dbb938`, 작업 브랜치 `feat/harness-manager-20261129`, Epic [#27](https://github.com/ju0o/Universal-Agent-Harness/issues/27), Draft PR [#35](https://github.com/ju0o/Universal-Agent-Harness/pull/35). WBS: [HM-07 / #36](https://github.com/ju0o/Universal-Agent-Harness/issues/36), [HM-08 / #37](https://github.com/ju0o/Universal-Agent-Harness/issues/37).

## 제품 방향

Local-first 단일 컴퓨터·단일 계정 사용자가 핵심 가치를 얻도록 로드맵을 개정했다. V0.5 Inspector → V0.6 Native AI Advisor → V0.7 Harness Improvement → V0.8 Experience Loop → V1.0 Local-first Harness Manager가 핵심 경로다. V0.4 SSH와 #32 Shared Environment, #33 Orchestration은 보존되는 선택 확장이다. 이전 버전의 코드와 검증 기록은 소급 변경하지 않는다.

## V0.5 첫 구현 범위

- 기존 스캐너가 실제 발견한 항목에 한해 실행하지 않는 정적 진단 원시 모듈을 추가했다.
- Claude Markdown `@path` 참조를 읽기 쉬운 줄 근거와 함께 연결한다. 탐색 밖 대상은 후보로 남겨 두며, UI에서는 이를 “누락”으로 확정하지 않는다.
- 공급자 간 문단이 정확히 같으면 동일 문구 관찰로 표시한다. 의미 충돌이나 실제 적용을 뜻하지 않는다.
- 호출자가 출처가 명확한 우선순위 규칙을 제공한 경우에만 해당 범위 중첩을 진단할 수 있다. 현재 UI는 공급자별 완전한 우선순위 규칙을 아직 주입하지 않았다.
- 로컬 스캐너가 제공하는 수정 시각으로 오래된 Context·Rule·Skill·Role을 검토 후보로 표시한다. Hook 관련성은 실행 여부를 알 수 없는 후보로만 다룬다. Plugin 경로를 Inspector UI 입력에 연결하는 작업은 남아 있으며, plugin 코드를 열거나 실행하지 않는다. 자동 비활성화·삭제는 없다.
- Diagnostics 탭에 “발견 항목 정적 점검”을 연결했다. instruction 형태 Markdown만 크기 제한을 두고 읽으며 설정 파일, Hook 명령, MCP endpoint, Memory DB 및 Plugin 코드는 내용 분석을 위해 열지 않는다. 공급자 CLI, Hook, MCP, Plugin, 모델을 호출하지 않는다.
- 디렉터리 컨테이너는 문서처럼 열지 않도록 하고, 문장 끝 마침표가 Claude 참조 경로에 붙지 않도록 수정했다.

## 검증

| 확인 | 결과 | 범위 |
|---|---|---|
| `npm test` | 101/101 통과, 34 suites | 기존 manager 전체 회귀 + Inspector 참조/중복/범위 후보 테스트 |
| `npm run build` | 통과 | TypeScript 및 Vite production bundle |
| `electron . --inspector-test .\artifacts\v0.5.0\inspector-final` | 통과 | 격리된 hidden Electron 창. 합성 파일의 중복·명시 참조·탐색 밖 후보, 사용자 전역/프로젝트 범위, 미검증 적용 상태, 설정/Hook 명령 미노출 확인 |
| GUI 캡처 | 확인 | `manager/artifacts/v0.5.0/inspector-test/v050-inspector-diagnostics.png`; hidden renderer 캡처이며 실제 데스크톱 입력은 아님 |
| Packaged Portable `--smoke-gui` | exit 0 | V0.5.0 앱 로드 확인. 임시 사용자 데이터와 합성 config roots, 격리 PATH를 사용했으며 실제 사용자 설정이나 CLI를 열지 않음 |
| 실제 사용자 설정 | 변경 없음 | GUI 검증은 임시 `CLAUDE_CONFIG_DIR`/프로젝트에 격리했다. 실제 설정, 인증, 실행 중인 AI 세션은 변경하지 않음 |

V0.5.0 Portable: `manager/release/Harness-Manager-0.5.0-portable.exe`, Windows x64, 94,364,812 bytes, SHA-256 `92A84212C8201910E0E44F1B6504228588FEAE660E794BE379ABE71851053AC0`. 빌드는 로컬 `manager/release/`에 저장되는 ignored 개인용 후보이며 공개 배포가 아니다. 이전 V0.4.0 (`94,356,826` bytes, SHA-256 `4D101A02B719B30DB6FB9599601A367E1FBE9159F1B45BD959B2D2A74EFF24BB`)과 V0.3.0 (`94,351,754` bytes, SHA-256 `D29DEE81E72B53ACE0051C7138DC441C63F3FAD923E24D4D09012AD34F2B1421`)은 보존을 확인했다. Packaged `--smoke-gui` exit 0; packaged Inspector 전체 fixture는 별도로 검증하지 않았다. 서명은 되지 않았으며 Electron 기본 아이콘을 사용한다.

## V0.6 실행 안전 최소 실험

기록된 MainPC 설치 CLI 버전은 Claude Code `2.1.332`, Codex `0.172.0`, OpenCode `1.19.6`이다. 해당 버전의 Codex `codex exec`로 synthetic-only prompt를 한 번 요청했다. `--ignore-user-config --sandbox read-only --ephemeral --json`와 빈 `C:\Windows\Temp` 작업 디렉터리를 사용했고, 프로젝트 Git 검사 우회 옵션을 덧붙였다. 기존 ChatGPT CLI 인증으로 응답을 받았으며, JSON event에는 tool/command 실행 이벤트가 없었다.

- 실제 요청 사용량: input 27,535 tokens, output 57 tokens. 사용량이 소비됐다.
- 인증 파일을 직접 열거나 복사하지 않았다. 사용자 하네스/Memory/세션 내용은 수집하거나 전송하지 않았다.
- 이 결과는 Codex가 읽기 전용 sandbox에서 synthetic prompt에 답했다는 실증이다. 도구 호출 전체를 차단했다거나 실제 사용자 하네스를 안전하게 점검했다는 증거는 아니다.
- 현재 공식 Codex 안내는 `codex exec`의 기본 read-only sandbox, `--ephemeral`, `--ignore-user-config`, `--ignore-rules` 동작을 구분한다. `--ignore-user-config`는 설정 전체 격리와 다르며 trusted project의 MCP를 자동 배제한다고 단정하지 않는다. 이 실행은 그와 같은 tool 차단을 입증하지 않았으므로 Codex Advisor도 아직 안전하게 완료되지 않았다.
- Claude 문서는 `claude -p`, `--bare`, `--safe-mode`, tool denylist 지원을 설명하지만, `--bare` 자체는 Bash/read/edit 도구를 계속 둘 수 있어 자동 점검 안전 모드로 간주하지 않는다. OpenCode의 non-interactive run은 tool permission을 사용하며 project/plugin/MCP 실행 제한을 별도로 입증해야 한다. 두 공급자의 Advisor 실행은 미착수/보류다.

## 남은 작업

- HM-07/#36은 진행 중이다. 현재 연결은 Claude 명시 참조, provider 공통 exact-text 중복, old-file/Hook/Plugin 검토 후보의 첫 slice다. Codex/OpenCode 공식 참조 규칙, 실제 공급자별 우선순위의 UI 연결, 명시적 충돌·끊긴 참조 확인, completeness 판정 및 나머지 기능의 관계 그래프는 완료되지 않았다.
- HM-08/#37은 별도 진행 중이다. Codex의 명령 실행까지 차단하는 안전 제어를 입증하고 자료 미리보기·취소·timeout·오류 흐름을 만들어야 한다. Claude/OpenCode는 독립 검증 전 자동 분석을 보류한다.
- 독립 리뷰, PR 승인, 병합, 공개 배포는 아직 없다. PR #35는 Draft 유지.

## 공식 문서 확인

- [Codex non-interactive mode](https://learn.chatgpt.com/docs/non-interactive-mode)
- [Claude Code CLI reference](https://code.claude.com/docs/en/cli-reference)
- [OpenCode CLI](https://opencode.ai/docs/cli/), [Permissions](https://opencode.ai/docs/permissions)
