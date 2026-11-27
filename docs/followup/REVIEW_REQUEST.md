# 후속 구현 독립 검토 요청

판정 요청: PARTIAL_FOR_REVIEW. 자체 검증과 독립 검토는 다르다. 운영 적용 승인을 요청하는 단계가 아니다.

기준 ZIP `F:\Universal-Agent-Harness-Review.zip`은 커밋 `70bf7ccc9204336b12fc36c0e5c98b03c10e14dd` 전용이며 이번 후속 변경을 포함하지 않는다. 후속 소스는 `followup/runtime-recovery-20261127` 브랜치다. [보고서](REPORT.md), [실제 WBS](WBS.md), [소스 manifest](evidence/source-manifest.json)를 함께 검토한다.

중점 확인:

1. Windows Job 배정이 ResumeThread보다 앞서는지, root/owner 종료와 결과 파일이 실제 전체 프로세스 종료를 입증하는지, 경로·token·소유권 경계가 적절한지.
2. Controller가 잃어버린 lease로 새 작업을 heartbeat하거나 결과를 제출하지 않는지. cleanup 미완료가 재배정을 막는지.
3. 세 provider parser가 중간 이벤트·불명확한 사용량·모델이 주장한 성공을 과신하지 않는지. OpenCode 한 파일 PASS를 전체 실운영 PASS로 확장하지 않았는지.
4. Outbox의 lost response, 논리적 중복, superseded 카드, sync 소유권 교체가 안전한지. GitHub 쓰기 미검증과 100개 제한이 문서에 명시됐는지.
5. 기존 38개 검사를 유지했는지. 새 회귀의 실제 OS/Git와 synthetic provider 응답을 구분했는지. 실제 AI relay 실패가 드러나 있는지.
6. 기준 ZIP에 후속 코드·자격 증명·개인 세션이 섞이지 않았는지. 기존 잔여 파일을 사용자 지시대로 보존했는지.

우선 남은 항목은 인증된 Codex/Claude 시험, 실제 AI relay 완료, 허가된 GitHub 쓰기/미디어, 원격 및 다른 OS 시험, 일반 작업의 보안 sandbox다. 독립 검토와 사용자 승인 전 기존 환경에 적용하지 않는다.
