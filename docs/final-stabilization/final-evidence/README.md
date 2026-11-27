# 고정 후보 실행 증거

실행 소스: `8e913a63b60428e425d9fe5784dc7c5b8100817c`. `executed-source-tree.txt`는 해당 소스의 Git 객체 목록이며 `installation.json`은 세 호스트의 wrapper/build/SHA 재조회입니다. 이 디렉터리는 텍스트 줄바꿈 자동 변환을 끄므로 원본 출력 바이트와 manifest 해시를 보존합니다. 개인 모델 세션 전문, DB, 계정 인증 홈, 키·토큰은 포함하지 않습니다.

실제 명령은 아래 순서로 실행했습니다. `$release`는 MainPC WSL의 `/home/uah/.local/share/uah/releases/8e913a63b60428e425d9fe5784dc7c5b8100817c`, `$request`는 해당 호스트에만 보존된 `tests/final-review-8e913.request.json`, `$evidence`는 이 디렉터리의 WSL 절대 경로입니다. 테스트 자료의 재실행은 추가 실제 모델 호출이므로 검토를 위해 무조건 반복하지 않습니다.

```text
Windows: npm test
WSL: source ~/.local/share/uah/env.sh
WSL release: UAH_TMUX_LIVE=1 node --test --test-concurrency=1 dist/evals/*.test.js

node evals/panel-live.mjs prepare $request
node evals/final-review-next-task.mjs $request
node evals/panel-live.mjs run $request $evidence/local-native.json
node local-final-receipts.mjs $release $request $evidence/local-native.json $evidence/local-native-receipts.json

node evals/terra-panel-probe.mjs $release <actual-db> <fresh-ui> $evidence/panel-live
UAH_PANEL_STATE=<fresh-ui> node evals/panel-cli-attach-live.mjs $request $release/dist/runtime/cli.js $evidence/public-cli-attach.json
node panel-final-probe.mjs $release <actual-db> <fresh-ui> $evidence/panel-final

node evals/three-host-native-live.mjs 8e913a63b60428e425d9fe5784dc7c5b8100817c $evidence/three-host-native.json
node host-postcheck.mjs $release $request $evidence/three-host-native.json $evidence/cleanup-postcheck.json
```

`local-final-receipts.mjs`, `panel-final-probe.mjs`, `host-postcheck.mjs`는 이번 read-only 외부 검증 스크립트입니다. 제품 runtime을 바꾸거나 별도 Controller를 시작하지 않습니다. `panel-live` 캡처 도구의 cast 제목은 재사용한 원본의 `historical Controller DB`지만 실제 이번 진행 중 DB를 읽었습니다. 실행 시점은 `controller-after-ui-close.json`과 실제 실행 trace에 대응합니다. `panel-final`은 완료된 같은 DB의 실제 화면입니다. 녹화는 tmux capture-pane 내용을 asciicast 형식으로 저장했으며 합성 GUI나 이미지 생성 결과가 아닙니다.

구분:

- 자동 221개 검사는 Mock/실제 로컬 OS·SQLite·tmux 검사의 조합이고 모델 호출은 없습니다. Windows와 WSL의 제외 수는 플랫폼 차이입니다.
- `local-native.json`은 합성 코드 fixture에서 실제 Codex 14회, `three-host-native.json`은 별도 합성 fixture에서 실제 Codex 12회입니다. 전체 26회 모델 호출, UI 관측기 추가 모델 호출 0입니다.
- 원격 개발 성공과 commit/push 반환은 다릅니다. 후자는 `../sol/remote-return.json`에 ASUS 실제 push와 Mac bundle을 나누어 기록했습니다.
- Projects/Actions/댓글 결과는 실제 API입니다. 짧은 사용자 답변은 아직 대기하며 새 수신 성공을 주장하지 않습니다.
- 첫 WSL launch의 환경 파일 누락과 후처리 스크립트의 DB 파일명 오류는 각각 별도 실패 원본으로 보존했습니다. 제품 검사 실패를 숨기거나 SKIP으로 바꾼 것이 아닙니다.
- 오래된 미커밋 파일, 정책 차단 3개 파일과 Python 캐시를 삭제하지 않았습니다. `.qa`의 원본 합성 코드/DB/개인 실행 로그는 로컬에 보존하며 원격에 올리지 않습니다.
