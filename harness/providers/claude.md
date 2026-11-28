# Claude 진입점

실제 진입점(버전별 검증 필요):
- 프로젝트: `<repo>/.claude/CLAUDE.md` 또는 `<repo>/CLAUDE.md`
- 사용자: `~/.claude/CLAUDE.md`

연결 방법: 기존 파일을 덮어쓰지 않는다. 파일 상단 또는 하단에 다음 한 줄을 추가한다.

```md
@C:/path/to/harness/bootstrap.md
```

`@` import가 지원되지 않는 버전에서는 해당 CLI의 지원되는 import/Hook 방식으로 동일한 파일을 참조한다.
지원되지 않으면 경로를 직접 읽도록 안내하고, 실제 로딩 증거 없이 로딩됐다고 주장하지 않는다.

최소 동작: 읽기 전용 작업이면 추가 모델 호출 없이 bootstrap만으로 동작한다.
