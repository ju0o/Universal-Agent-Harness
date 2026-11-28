# OpenCode 진입점

실제 진입점(버전별 검증 필요):
- 프로젝트: `<repo>/AGENTS.md`
- 사용자: `~/.config/opencode/opencode.json` 또는 설치된 OpenCode의 지원 설정 경로

연결 방법: 기존 설정을 덮어쓰지 않는다. `AGENTS.md` 방식이 지원되면 다음 한 줄을 추가한다.

```md
@C:/path/to/harness/bootstrap.md
```

JSON 설정에 instruction 필드를 쓰는 방식은 기존 파일을 백업한 뒤 배열에 항목을 추가한다.
`--pure` 등 격리 실행에서는 프로젝트 설정이 비활성화될 수 있으므로, 일반 세션 검증과 격리 실행 검증을 구분한다.

## 확인된 동작 (2026-11-28, OpenCode 1.19.6, 실제 모델)

- 프로젝트 `AGENTS.md`는 자동 로딩된다 (마커 인용 증명).
- `@절대경로` import는 인식되어 read 시도로 이어진다.
- 단, 작업 디렉터리 밖 경로의 read는 기본 권한에서 거부될 수 있다.
  이 경우 bootstrap 내용이 컨텍스트에 들어오지 않는다.
  프로젝트 안에 bootstrap을 두거나 해당 경로를 허용 목록에 넣는다.
