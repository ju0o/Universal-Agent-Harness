# 실패와 수정 이력

1. ZIP의 처음 manifest 대조가 CRLF 변환으로 실패했다. 전역 설정을 바꾸지 않고 명령 한 번에 `git -c core.autocrlf=false archive`를 사용했다. 소유한 미완성 ZIP을 재생성한 후 원본 manifest가 전부 일치했다. 최종 ZIP hash는 패키지 영수증에 고정되어 있으며 후속 변경을 섞지 않았다.
2. PowerShell Add-Type 기반 Job 보조 실행기는 정상 종료·timeout은 동작했지만 owner crash에서 결과 파일이 없었다. detached 실행 변형도 정상 시작/결과 보장을 충족하지 못했다. 실패 로그를 보존하고 이 구현을 제거했다. .NET native WinExe로 바꾸어 생성 정지→Job 배정→실행, owner retained handle 확인, 결과 파일 원자 기록을 구현했다. 최종 실제 owner crash 검사가 통과했다.
3. OpenCode 단일 개발 작업은 실제 모델이 sum.cjs의 `a-b`를 `a+b`로 수정하여 실제 테스트가 통과했다. 별도 실 relay는 첫 평가 호출에서 무료 사용 한도를 만났다. CLI 표준 출력이 비어 있어 90초 deadline이 작동했다. Controller는 해당 작업만 판단 대기로 옮기고 Job 자원을 회수했다. 격리 로그에서 `Free usage limit reached`를 확인했다. 같은 실패를 재시도하거나 유료 설정을 바꾸지 않았다.
4. 코드 검토 중 Controller heartbeat가 현재 DB의 lease를 읽으면 교체된 워커 lease를 연장할 위험을 확인했다. 배정 당시 lease를 보관하도록 수정하고 교체 lease의 만료 시간이 변하지 않는 검사로 확인했다.
5. Outbox의 늦은 apply 실패가 superseded 카드를 uncertain으로 되돌릴 수 있었고, 네트워크 대기 뒤 sync lease 교체를 확인하지 않았다. 조건부 update와 await 후 소유권 확인을 추가했다. 중복 키만 달리한 Issue/PR 생성도 논리 identity로 차단했다.
6. OpenCode tool-calls 중간 이벤트를 완료로 취급하지 않도록 수정했다. 빠른 프로세스 종료 시에도 출력 한도를 재확인하며, 이미 취소된 Job은 target을 시작하지 않는다. 사용량이 일부 단계라도 없으면 합계를 무료로 추정하지 않고 null로 남긴다.

실제 AI relay는 여전히 미완료다. 합성 응답으로 수행한 프로세스/계약 검사 통과가 이 실패를 대체하지 않는다.
