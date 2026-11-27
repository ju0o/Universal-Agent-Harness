# 관찰한 실패와 수정

1. 첫 `npm test`: 30개 중 26개 통과, 4개 실패. 자원 테이블 7개 컬럼에 8개 placeholder를 쓴 오류 3개, 두 SQLite 연결의 test teardown 순서 때문에 Windows EBUSY 1개. placeholder와 연결 종료 순서를 수정하고 30/30 확인.
2. QA 실패 사이 Builder 통과가 반복 실패 횟수를 초기화할 수 있어, Evaluator 통과일 때만 초기화하도록 수정. 같은 QA 실패 세 번 후 PM/판단 대기 테스트로 확인.
3. 초기 실제 Codex probe: 격리 홈에서 인증 없이 401 재시도. timeout 표시 후에도 종료 파이프 대기가 길어졌다. 후손이 파이프를 들고 있을 수 있으므로 직접 자식 exit 후 drain 500ms와 descendantPipes 결과를 추가했다. 전체 후손 정리 성공으로 취급하지 않는다.
4. Codex 재시험: 직접 프로세스 종료 뒤 격리 `.tmp/plugins-clone-*` 폴더 제거에서 EBUSY. 해당 probe 스크립트는 종료 코드 1. 실제 추론 성공으로 기록하지 않았으며 Windows Codex invocation.supported=false와 Controller 실워커 차단을 유지했다.
5. 일반 정리에서 시험용 plugin clone의 읽기 전용 Git pack 파일이 남았다. 정확한 시험 폴더를 대상으로 한 강제 재귀 삭제는 도구 자동 승인 검토가 `blocked by policy`로 거절했다. 우회하지 않고 `.qa/probe-codex-hLGV9Z/`에 남겨 BLOCKED로 보고한다.
6. 실제 Claude probe: no-tools/MCP 0개 상태로 시작했지만 인증이 없어 실패. result 이벤트 수신을 추론 성공으로 오인하지 않았다.
7. GitHub outbox는 최신 상태만 남기고 sync를 직렬화하도록 보강했다. 이전 상태가 다시 적용되는 문제와 동시 중복 생성 경로를 mock으로 검사했다.
8. doctor의 OpenCode ENOENT는 npm shim 대신 설치된 native exe를 해석하도록 수정하고 실제 1.19.6 출력으로 재검증했다. GhTransport 자체도 기본 쓰기 거절을 강제하도록 보강했으며 최종 38개 검사를 통과했다.

최종 자동 검사는 `tests-final.txt`를 본다. 위 실패 로그 중 provider 원본은 개인 경로가 포함될 수 있어 `.qa/provider-probes-original.json`에만 보존하고 제출 JSON에는 오류와 범위만 요약했다.
