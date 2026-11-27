# 인증·격리·API 조사 — 2026-11-27 MainPC

기준 보고서의 설치 버전: Codex 0.172.0, Claude Code 2.1.331, OpenCode 1.19.6, gh 2.92.0, Node 22.22.2. 이번에는 해당 설치본의 login/exec/print/auth/debug 도움말과 공식 문서를 확인했다. 기존 실패 호출을 반복하지 않았다.

| 항목 | 확인한 사실 | 판단과 남은 검증 |
|---|---|---|
| Codex | 기준 probe는 새 CODEX_HOME에서 401. 이번 프로세스에 OPENAI_API_KEY와 CODEX_ACCESS_TOKEN이 없음을 값 출력 없이 확인 | 새 홈에 인증이 없었던 원인과 일치. 실제 격리 인증·개발·resume 성공은 미검증 |
| Claude | 기준 probe는 --bare 사용. 이번 프로세스에 ANTHROPIC_API_KEY와 CLAUDE_CODE_OAUTH_TOKEN 없음 | bare는 OAuth/keychain을 자동 사용하지 않으므로 기존 구독 로그인이 있다는 사실만으로 실행 가능하지 않음. API key/helper가 없는 이 방식의 실패는 예상 가능 |
| OpenCode | 새 HOME/XDG config·data·cache·state/TEMP, pure 모드, 외부 디렉터리·shell 차단. 모델 목록 조회 성공 | 한 파일 실제 수정 성공. 후속 릴레이는 무료 모델 한도 오류 후 timeout. 재호출·유료 변경 없음 |
| GitHub | 현재 project/repo scope, viewer.projectsV2 조회 성공 | 권한 보유와 테스트 대상 승인은 별개. 승인된 테스트 repo/board 쌍이 없어 모든 쓰기 미검증 |
| 미디어 | 공식 문서는 --attach를 지원한다고 설명. 설치본 issue/pr create 도움말에는 없음 | 이 설치본에서 실제 이미지 업로드는 미검증. URL Markdown 생성만 mock 검증 |

Codex 공식 인증은 ChatGPT 로그인 또는 API key를 지원하고 자격 증명 저장 위치는 파일/keyring/auto 등의 설정에 영향을 받는다. 기존 인증을 새 홈으로 복사하거나 기존 홈으로 실행하면 설정 격리와 토큰 갱신의 영향을 따로 검증해야 한다. 이번에는 어느 쪽도 실행하지 않았다. 향후 전용 테스트 홈에서 공식 login/device auth 또는 별도로 제공된 테스트용 키로 검증해야 한다. 키는 CLI 인자·Git·로그에 넣지 않는다. [공식 인증 문서](https://developers.openai.com/codex/auth)

Claude의 `--bare`는 자동 검색과 OAuth/keychain 읽기를 생략한다. 격리 실행에는 명시적인 API key 또는 인증 helper가 필요하다. 기존 OAuth를 유지하는 비-bare 실행은 별도의 hook/MCP/skill/setting-source 격리 검증이 필요하므로 이번에 성공으로 간주하지 않았다. [공식 headless 문서](https://code.claude.com/docs/en/headless)

OpenCode 최신 웹 문서와 설치본 1.19.6은 옵션이 다르다. 설치 도움말 및 해당 버전의 [flag.ts](https://github.com/anomalyco/opencode/blob/v1.19.6/packages/core/src/flag/flag.ts), [global.ts](https://github.com/anomalyco/opencode/blob/v1.19.6/packages/core/src/global.ts), [config.ts](https://github.com/anomalyco/opencode/blob/v1.19.6/packages/opencode/src/config/config.ts)를 근거로 환경변수와 pure 모드를 구성했다. 설치한 전역 plugin/MCP는 복사하지 않았다. 무료 모델 명칭과 제공 조건은 고정된 비용 보장이 아니다. 현재 실험 adapter는 인증 없는 synthetic 작업에만 쓰며 일반 운영 CLI에는 연결하지 않았다.

GitHub Projects는 GraphQL의 항목 추가와 필드 갱신을 별도 호출한다. 조회는 read:project, 변경은 project 범위가 필요하다. 이번 [실제 조회 증거](evidence/github-readonly.json)는 성공만 입증하며 Issue/PR 생성·카드 변경·이미지 첨부 성공을 입증하지 않는다. [Projects API](https://docs.github.com/en/issues/planning-and-tracking-with-projects/automating-your-project/using-the-api-to-manage-projects), [CLI 첨부 문서](https://docs.github.com/en/github-cli/github-cli/attaching-files-with-github-cli)

Windows Job Object는 프로세스 수명 관리 기능이다. 파일·네트워크 접근을 차단하는 보안 sandbox가 아니다. 생성 직후 suspend 상태에서 Job에 배정하고, 루트 종료·timeout·취소·owner 소멸 때 Job 전체를 종료한다. [Microsoft Job Objects](https://learn.microsoft.com/en-us/windows/win32/procthread/job-objects)

Ubuntu/macOS/WSL 및 원격 PC에는 접속하거나 설정을 바꾸지 않았다. SSH 계약은 기존 mock 수준을 유지한다. 세 provider 공통 자동 개발·실제 세션 재개·유료 비용 상한은 아직 미완료다.
