# Codex 진입점

실제 진입점(버전별 검증 필요):
- 프로젝트: `<repo>/AGENTS.md`
- 사용자: `~/.codex/AGENTS.md` (설치 방식에 따라 다를 수 있음)

연결 방법: 기존 파일을 덮어쓰지 않는다. 파일에 다음 한 줄을 추가한다.

```md
@C:/path/to/harness/bootstrap.md
```

`codex exec`에서 `--ignore-user-config` / `--ignore-rules`를 사용하면 harness 지침이 로딩되지 않는다.
일반 세션 검증을 할 때는 해당 플래그 없이 실행한다. 지원되지 않는 버전에서는 경로를 직접 읽도록 안내한다.
