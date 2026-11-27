# 경량 tmux 패널 구현 계획

기준 ea5e37ba84be23ee63502aa48a26e99d6459874e. 기존 Controller만 배정·상태 전이·정리를 담당한다. 새 화면은 같은 SQLite를 read-only로 읽는다. 새 상태 DB, 스케줄러, 웹 서비스, 의존 패키지는 추가하지 않는다.

사용 흐름: `harness --db 기존DB panel` → 전용 tmux의 작업 shell과 sidebar → 프로젝트/Task/실행을 선택 → graph/relay/cleanup/inbox → 로그 또는 명시적 세션 접근. 패널의 q/닫기/화면 전환은 Controller를 취소하지 않는다. 기존 tmux 서버·설정은 쓰지 않는다.

화면 초안: 왼쪽 프로젝트 > Task > 실제 실행 트리, 오른쪽 기본 shell. 패널 내부 s/g/r/c/i로 Agent/Graph/Relay/Cleanup/Inbox를 전환한다. Tab은 프로젝트, Enter는 확장/축소, j/k는 선택, r 새로고침은 별도 키와 충돌하지 않도록 실제 구현에서 확정한다. 기본 갱신은 최소 5초, 네트워크 호스트 검사는 명시적 요청 또는 30초 이상 간격으로 제한한다.

| WBS | 작업 | 완료 기준 |
|---|---|---|
| P1 | 읽기 전용 snapshot와 실행 metadata | DB 생성/수정 없음, bounded query, 상태/기간/계정/호스트 출처 구분 |
| P2 | 세 Graph와 Relay | hierarchy/dependency/workflow 및 planned/live/history 구분, ACK와 실제 다음 시작 구분 |
| P3 | tmux Sidebar·키·로그 접근 | 전용 서버 소유권 검증, 닫기 후 실행 지속, 중복 모델 실행 없음 |
| P4 | Cleanup 진단과 기존 정리 연결 | Windows/WSL 구분, PID 이름만으로 종료 금지, dirty/unpublished 보존, 결과 재확인 |
| P5 | 기존 미완료 검증 | 두 계정·재개·원격 커밋·GitHub 답 수신의 실제/미검증 분리 |
| P6 | 실제 두 프로젝트/화면/성능/회귀 | 실제 화면 capture, 병렬/QA loop/단절/정리, 패널 종료 뒤 polling 없음 |
| P7 | 독립 검토 패키지 | 전체 소스/원본 결과/실패/한 장 안내/최신 SHA, 원격 push 없음 |

관측 범위는 Controller→Task→실제 run이다. Provider 내부의 미관측 자식은 생성하지 않는다. `previousId`는 릴레이 관계이며 부모로 표시하지 않는다. 계획 workflow는 실제 Runtime 전이 상수를 공유하고 의존성은 기존 dependencies를 읽는다. 전송·Controller 저장 ACK·다음 run 배정·실제 executor 진입·검증 완료를 따로 표시한다.

Cleanup은 소유 증거로 확인된 기존 정리 API만 사용한다. 사라진 원격 연결은 프로세스 종료 증거가 아니다. Zombie는 부모 회수 문제로 표시한다. 보존 packfile 3개/Python 캐시는 제외 목록으로 유지한다. 새 인터페이스를 이유로 기존 인증/자원 정책을 완화하지 않는다.
