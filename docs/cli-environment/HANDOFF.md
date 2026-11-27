# CLI 환경 구축 인계 — PARTIAL_FOR_REVIEW

- 작업 ID `UAH-CLI-ENV-20261127`, 실제 경로 `F:\Universal-Agent-Harness`, 브랜치 `build/cli-environment-20261127`, 기준 `093edc8875017ca1a8bba299b9dea9600a7d78a4`.
- Runtime 검증 커밋 `cd8b1cbe56d9ea2908eaa7ad3149c8dd12ecebd8`. 이후 문서·보조 검사·ZIP 도구와 증거를 추가한 최종 제출 SHA는 package-manifest와 로컬 ownership sidecar에 기록합니다. 런타임 변경 여부는 source-manifest로 대조합니다.
- 설치: MainPC 전용 WSL `UAH-Ubuntu-24.04` / ASUS 기존 Ubuntu / Mac 기존 macOS. 모두 사용자 홈 `.local/share/uah/releases/<SHA>`에 불변 release를 사용합니다. 원본 F: checkout과 WSL의 Git 작업 디렉터리는 분리했습니다.
- 실제 성공: Main Codex/Claude 개발·QA 실패 수정·다음 작업·세션 재개, Main OpenCode Go 개발 4역할, Main/ASUS/Mac Codex 병렬 12역할, 실제 SSH 단절/복구, tmux 재접속, 사용자 파랑 답 후 Claude 자동 재개, 새 WSL GitHub 카드/필드 변경·복구, Chrome PR 좌우 이미지.
- OpenCode 세션 재개: 동일 native session과 정확한 이전 lease는 확인했지만 구분자 공백으로 기존 엄격 문자열 검사는 FAIL입니다. 실패를 PASS로 바꾸거나 같은 호출을 반복하지 않았습니다.
- 남은 검증: 두 실제 계정 전환, 원격 작업 변경 커밋 생성/반환, 중앙 원격 계정/모델 표기, GitHub 댓글 응답 자동 수신. ASUS OpenCode v2는 지원하지 않으며 원격 Claude private 프로필은 로그인되지 않았습니다. 전체 소스 독립 검토가 필요합니다.
- 검사는 [VALIDATION](VALIDATION.md)과 원본 TAP, 실제 실행은 [REPORT](REPORT.md)의 JSON으로 확인합니다. 기존 70개 test 이름/파일 유지, platform skip은 성공으로 세지 않습니다. 실패 원본도 보존합니다.
- 자격 증명·계정 개인 세션·DB·SSH private key는 host-local private 환경에만 있습니다. 소스/ZIP에 포함하지 않았으며 Go 키가 합성 job 설정/출력에 기록됐는지도 별도 검사했습니다.
- 두 Orca worker는 release/전용 terminal 종료 완료. 검토 worktree, 불변 release, 실패 fixture와 미커밋 테스트 코드는 보존합니다. 소유 프로세스·잠금·자원은 cleanup-final.json을 확인합니다. 기존 packfile 3개와 정책 거절 Python cache 1개는 삭제하지 않습니다.
- 환경 비교 12개 중 10개 동일, Codex 설정 2개 변경. 백업 비교에서 하네스 밖 디렉터리 trust 추가를 확인했으나 전체 변경 원인·주체는 미확정입니다. 강제 복원하지 않았습니다. 운영 프로젝트·Orca 제거·원격 push·병합·배포·Actions·자동 시작은 수행하지 않았습니다.
- 다음 담당자는 ZIP 전체 소스와 증거를 독립 검토하십시오. 운영 적용 권한은 별도입니다. 실행 중인 사용자 세션·Docker·WSL 전체를 종료하지 말고, 보존한 실패 작업의 시도/예산을 초기화해 같은 모델 호출을 반복하지 마십시오.
