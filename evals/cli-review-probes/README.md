# 이번 실행의 보조 검증 소스

이 파일들은 `.qa/cli-environment`에서 실행한 보조 검증 코드를 그대로 보관한 것입니다. 당시 고정된 합성 fixture ID와 로컬 경로를 참조하므로 일반 설치 스크립트가 아닙니다. 재실행 전 해당 소유권과 실제 fixture 존재를 확인해야 합니다. 공개 출력은 `docs/cli-environment/evidence`에 있고, 인증 파일/DB/모델 원문은 포함하지 않습니다.

- `human-resume.mjs`: 사용자의 실제 파랑 답, 실행 중 Controller의 자동 재개. 같은 결정을 두 번 답하지 않도록 원래 waiting 상태 확인.
- `github-fields.mjs`, `github-field-roundtrip.mjs`: 승인된 테스트 Project 6의 필드 조회와 Issue 1 필드 변경·복원. **실제 테스트 보드 쓰기가 있으므로 다른 대상에 재사용하지 않습니다.**
- `opencode-go-activate.mjs`: 새 호스트 프로필의 모델 선택과 공식 사용량 검사, 인증된 native 모델 목록. 모델 실행은 별도 `opencode-go-live.mjs`.
- `opencode-permitted-models.mjs`: 계정에서 허용된 모델의 공식 읽기 전용 조회. 자격 증명이나 응답 원문을 출력하지 않음.
- `final-probes.mjs`, `cleanup-probe.mjs`, `cli-inspection.mjs`: 설치·Mac 검사·소유 자원·실제 완료 DB의 CLI 접근 확인.
- 두 Python 파일: 설정 백업의 제한된 차이 판정, 기존 70개 검사 이름 보존 확인.
- `receipt-postcheck.mjs`, `resume-disposition.mjs`: 사용자 답 이후 실제 종료 영수증, Go 키의 출력 잔류 여부, OpenCode 재개 문자열 실패 원인. 모델 재호출 없음.
- `installation-attestation.mjs`: 최종 커밋 이후 세 호스트의 release/빌드/CLI wrapper가 같은 SHA인지 읽기 전용 확인. 출력은 ZIP의 별도 보충 자료로 제출.

사용 예: `UAH_RELEASE=/home/uah/.local/share/uah/releases/FULL_SHA node evals/cli-review-probes/cli-inspection.mjs`. private request/config 파일은 사용자 계정의 소유 테스트 환경에만 남아 있으며 ZIP에 포함하지 않습니다. 이 보조 코드가 private 파일을 요구한다는 사실은 그 파일을 외부에 제출하라는 뜻이 아닙니다.
