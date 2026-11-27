# 환경 조사 (2026-11-27, MainPC Windows)

확인한 사실:

| 도구 | 설치 버전 | 실제 확인한 인터페이스 |
|---|---|---|
| Node.js | 22.22.2 | 내장 SQLite, child_process |
| npm | 11.19.0 | 저장소 내부 개발 의존성 설치 |
| Codex | 0.172.0 | exec, exec resume/fork/review, --json, --ignore-user-config, --sandbox read-only, --output-schema |
| Claude Code | 2.1.331 | -p, stream-json + --verbose, --resume, --bare, --strict-mcp-config, --max-budget-usd, --tools |
| OpenCode | 1.19.6 | run --format json, --session, --pure, --dir; Windows npm shim 뒤 native exe 존재 |
| GitHub CLI | 2.92.0 | project CRUD/field/item 명령, REST/GraphQL 조회 |
| WSL | docker-desktop만 목록에 존재 | 개발용 Ubuntu를 확인하지 못함. 배포판 시작 안 함 |

GitHub CLI keyring 인증과 repo/project 권한이 확인되었다. 토큰 값은 읽거나 복사하지 않았다. 저장소 메타데이터와 `viewer.projectsV2.totalCount` 실제 조회는 성공했다. 쓰기 권한 보유는 테스트 대상 허가가 아니므로 실제 Issue/PR/Projects 쓰기를 실행하지 않았다.

기존 설정: Codex 전역 설정에는 MCP/agent/features와 광범위 실행 권한이 있고, Claude에는 여러 lifecycle hook과 plugin, auto 권한 모드가 있다. 내용을 새 하네스에 상속하면 기존 서비스·세션과 충돌할 수 있다. 따라서 격리 홈, 최소 환경변수, 도구 차단, 설정 미상속을 시험한다. 전역 파일의 구체적인 개인 설정과 credential은 보고서에 복사하지 않는다. 선택된 12개 범주의 hash 비교는 별도 증거다.

JuTell `.jutell.json`과 `.agents/skills/beginner-bridge/SKILL.md`는 초기 디렉터리와 clone된 빈 원격 저장소 모두에 없었다. JuTell MCP 도구도 제공되지 않았다. 활성 프로필을 추정하거나 새 설정을 생성하지 않았다. 따라서 사용자 지시서에 따른 한국어 사실/미검증 보고를 사용한다.

Agent-Orchestration-Skill-Generator는 로컬 참조 저장소의 README와 src/core.js를 읽었다. 조사 시 HEAD는 `ee25e76edf1f061efb8f034af8ec04ca2d60d391`이다. 역할 목록, workflow graph, 실패 반환, scope/handoff 계약은 재사용 가능한 개념이다. 실행·인증·잠금·복구는 제공하지 않는 export GUI이므로 runtime으로 오인하지 않았다. 코드는 복사하지 않았다.

Orca와 기존 프로젝트는 조회·참조 대상일 뿐 제품 의존성이 아니다. 이번 저장소에 Orca import/호출·Electron·Actions를 추가하지 않았다. 별도 에이전트/작업 세션은 시작하지 않았다.

플랫폼 설계와 검증 범위:

- Windows: shell:false, windowsHide, 네이티브 exe 직접 호출. 직접 자식 종료 실험은 가능하지만 전체 후손 회수는 미완료다. 실제 Codex probe에서 종료 이후 파이프 대기가 발생하여 종료 drain 한도를 추가했다.
- WSL/Ubuntu/macOS: POSIX process group + TERM→KILL과 SSH strict host key를 설계 대상으로 둔다. 실제 호스트에 접근하지 않았고 PASS로 쓰지 않는다.
- 세션 재개: provider마다 옵션과 격리 플래그 호환성이 다르다. 명령 존재와 실제 성공은 별개다. 현 버전은 실제 재개 미검증이다.
- 비용: Codex usage token, Claude result total_cost_usd, OpenCode step_finish 형식의 파서를 fixture로 시험한다. 구독형 실제 비용을 토큰 수로 단정하지 않는다. null usage는 null로 표시한다.

공식 자료와 설치 버전 차이:

- [Claude programmatic execution](https://code.claude.com/docs/en/headless): print/JSON/resume/permissions 참고.
- [GitHub Projects API](https://docs.github.com/en/issues/planning-and-tracking-with-projects/automating-your-project/using-the-api-to-manage-projects): GraphQL과 read:project/project 권한 구분.
- [GitHub CLI 첨부](https://docs.github.com/en/github-cli/github-cli/attaching-files-with-github-cli): 현재 문서는 --attach를 설명한다. 설치된 gh 2.92.0의 issue/pr create 도움말에는 이 옵션이 없었다. 이번 버전에서는 실제 업로드 지원을 주장하지 않는다.
- [OpenCode CLI](https://opencode.ai/docs/cli/): 웹 문서는 새 shared-server/standalone 구조를 설명하지만 설치된 1.19.6 도움말과 다르다. 웹 최신 옵션을 설치본에 그대로 적용하지 않았다.
