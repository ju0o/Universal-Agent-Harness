# 자원 정리·보존 기록

기존 Cleanup BLOCKED 3개 파일은 사용자 지시로 그대로 보존했다. 재삭제·속성 변경·정책 우회는 하지 않았다.

공통 경로:
`F:\Universal-Agent-Harness\.qa\probe-codex-hLGV9Z\home\.tmp\plugins-clone-68CMuO\.git\objects\pack\`

| 파일 | 크기(bytes) | 소유 출처·현재 상태 |
|---|---:|---|
| pack-d9fb1979abdce90ccbe6709a54007d332f32cedd.idx | 207572 | UAH-20261127 Codex 격리 probe / ReadOnly, Archive / 사용자 지시 보존 |
| pack-d9fb1979abdce90ccbe6709a54007d332f32cedd.pack | 26160493 | 동일 |
| pack-d9fb1979abdce90ccbe6709a54007d332f32cedd.rev | 29552 | 동일 |

이전 강제 재귀 삭제가 자동 승인 검토에서 `blocked by policy`로 거절된 것이 차단 원인이다. 현재 프로세스가 계속 점유한다는 뜻으로 추정하지 않는다. 전체 경로·hash·상태는 [legacy-cleanup.json](evidence/legacy-cleanup.json)에 있다. ZIP에는 넣지 않았다.

개선 항목 **CLEANUP-01**: 모든 실제 provider를 시작 전에 OS 프로세스 그룹/Job에 편입시키고, 종료 증명 없는 경우 잠금·슬롯을 재사용하지 않는다. Windows 경로는 이번에 구현·실제 검사했고 기존 잔여 파일은 회수 대상으로 소급 적용하지 않았다. 다른 OS와 Codex/Claude 실제 작업 경로는 남아 있다.

이번에 생성한 Windows Job 워커·후손은 정상 종료/timeout/취소/owner crash/출력 한도 각각에서 active=0을 확인했다. 실제 OpenCode 단일 작업과 실패한 relay도 전체 종료 증명을 받았다. 새로운 worktree는 실제 Git 테스트 fixture 안에서만 생성·제거했으며 저장소의 검토 checkout/브랜치는 보존한다. 기존 38개 검사의 미커밋·미발행 보존 검사를 그대로 유지했다.

실패한 PowerShell host 검사의 임시 진단 폴더 3개는 경로·소유권을 확인한 뒤 OS Temp에서 `.qa/followup-diagnostics/`로 옮겨 보존했다. 이름은 `uah-managed-lmtTIg`, `uah-managed-Zj04Lq`, `uah-managed-WjZEg3`다. 새 native host를 채택한 이유를 추적할 수 있다. 기존 plugin pack 3개와는 다른 자료다.

초기 .NET restore가 만든 `runtime/windows/obj`도 제출 소스에서 제외하고 `.qa/followup-diagnostics/native-obj-beforefix`로 보존했다. 최종 빌드는 중간/restore 경로를 명시적으로 .qa 안에 지정하며 소스 폴더에 obj가 재생성되지 않았음을 확인했다.

검토 증거로 `.qa/followup-opencode/`, `.qa/followup-relay/`, `.qa/followup-diagnostics/`, `.qa/followup-audit/`, 로컬 빌드 산출물과 기존 `.harness`를 보존한다. 토큰을 복사하지 않은 synthetic 설정/로그이며, 이들 실행 홈을 다음 작업이나 전역 홈으로 재사용하지 않는다. 새 Executor는 실행 홈을 temp resource로 등록하고 증거 보존 상태를 기록한다. 테스트 fixture의 임시 폴더는 teardown에서 정리한다.

초기 .NET 빌드 뒤 공용 SDK의 VBCSCompiler 프로세스가 관찰되었다. 다른 작업과의 공유 여부 및 독점 소유권을 확인할 수 없어 종료하지 않았다. 최종 빌드는 `--disable-build-servers`, `UseSharedCompilation=false`, `nodeReuse:false`를 사용한다. 공용 build-server shutdown도 실행하지 않았다. 따라서 모든 PC 프로세스를 정리했다고 주장하지 않는다.

정리 판정: 새 Job 실행 자원은 **DONE**, 검토 checkout·증거는 **PRESERVED**, 기존 잔여 3개는 **PRESERVED_BY_USER (이전 BLOCKED 이력 유지)**. 다른 소유권의 자원은 변경하지 않았다.
