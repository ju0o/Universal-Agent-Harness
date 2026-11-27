# 독립 검토 요청 — 최종 안정화 후보

**무슨 작업이었나:** 기존 작업 배정·진행 패널·자원 정리의 결함을 수정하고 검토 가능한 소스와 증거를 공개 범위가 제한된 저장소에 모았습니다.

**사용자에게 무엇이 달라졌나:** 기본 Ubuntu 접속, 패널 탐색, 잘못된 정리 방지, 요청별 GitHub 오류 격리가 개선됐습니다.

**직접 확인할 곳:** [통합 검토 PR #10](https://github.com/ju0o/Universal-Agent-Harness/pull/10), [보고서](REPORT.md), [한 장 사용법](ONE-PAGE.ko.md). 미배포.

**왜 그 판정을 했나:** 원래 검사 기준을 유지한 전체 회귀와 실제 계정·프로세스·터미널·세 호스트 실행 자료를 연결했습니다.

**지금 실제 상태:** 외부 전체 소스 독립 검토 전입니다. 인증과 실제 짧은 댓글 수신 일부는 대기 상태입니다.

**다음 단계와 내가 할 일:** 검토자는 아래 경계를 확인하고, 사용자는 보고서에 남긴 로그인·선택 항목만 진행하면 됩니다. 운영 적용은 별도 승인 후입니다.

## 정확한 검토 대상

실행한 소스는 `8e913a63b60428e425d9fe5784dc7c5b8100817c`, 비교 기준은 `e4ab42e43adb73670b7dbef97ddcd338d89303ae`입니다. 후속 문서·증거 커밋과 실행 소스는 구분합니다. [Git 객체 목록](final-evidence/executed-source-tree.txt), [명령·집계](final-evidence/test-summary.json), [실제 설치 SHA](final-evidence/installation.json)를 참고하세요. 상위 PR은 모든 변경을 포함하며, 작업별 PR #14/#15/#16은 같은 기준에서 담당 변경을 검토하는 용도입니다. main 병합 대상이 아닙니다.

## 우선 검토할 경계

1. `runtime/cleanup.ts`, `cleanup-inspector.ts`: 활성 작업·프로세스·dirty·미병합 보존, origin 기본 ref 검증, 정리 직전 재확인. [독립 재현과 수정 전후 원본](astra-review-evidence/README.md)은 이 부분의 검사이며 전체 제품 승인으로 확대하지 않습니다.
2. `runtime/github-decisions.ts`: 요청 댓글 ID/Issue/시각/허용 사용자 고정, 같은 Issue의 다중 결정, 같은 batch의 모호한 답변, API 실패 격리와 중복/재시작 안전성. 실제 한 단어 답변은 대기이며 단위 검사 통과로 대신하지 않습니다.
3. `runtime/controller.ts`: 단조 시계와 남은 대기 예산. USB VHD에서 네 역사적 실패를 단순 런타임 결함으로 단정하거나 타임아웃 완화로 감추지 않았는지 확인합니다.
4. `runtime/panel.ts`: Controller 상태의 read-only 표시, 페이지·대기/완료/연결 불명, ACK와 다음 실행 구분. [실제 Codex DB 화면](final-evidence/panel-final/terminal.cast)과 [합성 PTY 성능 측정](terra/pty-performance/result.json)을 구분합니다.
5. [실제 모델 영수증](final-evidence/local-native-receipts.json), [세 호스트](final-evidence/three-host-native.json), [자원 재조회](final-evidence/cleanup-postcheck.json): 코드 변경·검증기 불변·종료 증거와 미커밋 보존. 모델의 마지막 문장만으로 성공한 것으로 보지 않았는지 확인합니다.

## 통과로 확장하면 안 되는 범위

- 자동 검사 전체 통과는 실제 Provider/계정/API 전체 통과가 아닙니다. 실제 모델 14회+12회와 별도 API 증거만 해당 범위의 성공입니다.
- ASUS push/fetch는 실제 확인됐고 Mac은 bundle 반환까지만 확인됐습니다. 이번 세 호스트 모델 수정은 자동 commit/push 증거가 아닙니다.
- 실제 계정 2개 격리 성공은 다른 모든 Provider의 동시 계정 격리를 뜻하지 않습니다. 원격 Claude·OpenCode와 Mac GitHub 인증 제한은 남아 있습니다.
- 보존 파일 해시 일치는 전체 Windows 환경 미변경 증거가 아닙니다. Codex 설정 차이의 전체 원인·작성자는 확정되지 않았습니다.
- 실제 물리 네트워크 단절은 이번에 새로 수행하지 않았습니다. 기존 SSH 취소/영수증 재조회와 회귀 검사를 재사용했습니다.
- 미병합 작업 폴더와 사용자 판단 대기 DB는 보존 대상입니다. 검토 완료 전 삭제·운영 적용·Orca 제거·병합·배포를 승인한 것이 아닙니다.
