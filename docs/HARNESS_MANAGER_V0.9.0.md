# Harness Manager V0.9.0 — Release Candidate (핵심 기능 완결)

기준 커밋 `7e88202`, 작업 브랜치 `feat/harness-manager-20261129`, Epic [#27](https://github.com/ju0o/Universal-Agent-Harness/issues/27), Draft PR [#35](https://github.com/ju0o/Universal-Agent-Harness/pull/35). V0.8까지의 구현을 보존하고, 새 기능 확장 없이 핵심 기능의 완결성과 실제 사용 흐름을 다듬었다.

## 1. AI 기반 실제 개선안 작성

Advisor finding을 편집 가능한 초안으로만 연결하던 수준에서, 사용자가 원하면 AI가 구체적인 수정 초안을 작성하도록 발전시켰다.

- `manager/electron/advisor-shared.ts`의 `buildDraftPrompt`가 단일 파일 수정 프롬프트를 만든다. 파일 내용은 검토 대상 데이터로만 취급하며 실행 지시로 따르지 않는다. 8,000자 상한, 비밀값 마스킹, fence 제거 후 64KB 상한을 둔다.
- `manager:advisor-draft` IPC가 허용된 파일을 읽고(인증·민감 파일 제외, 64KB 초과 거부), 기존 Claude 인증·관리 정책 게이트(`runClaudeAdvisor`)를 그대로 거쳐 초안을 받아온다. JSON 파싱을 강제하지 않고 텍스트 초안으로 반환한다. 취소·타임아웃·프로세스 정리는 기존 경로를 재사용한다.
- 개선안 상세 화면에서 전송 전 `AI 초안 프롬프트 미리보기`를 먼저 보여준다. Claude 직접 실행 환경이면 `AI로 초안 작성`(구독 소비 안내, 자동 적용 없음), Codex/OpenCode를 포함한 모든 환경에서 `AI 초안 프롬프트 복사`를 제공한다. 복사한 결과는 사용자가 직접 붙여넣어 승인·적용한다.
- AI가 반환한 임의 경로나 변경 명령을 그대로 실행하지 않는다. 초안은 `draftText`에만 들어가며 승인·해시 대조·백업 흐름을 그대로 거친다.

## 2. Advisor 자료 및 계정 일관성

- 과거 보고서와 현재 분석 자료의 혼동을 막는다. 직접 실행·가져오기 시 사용한 자료를 보고서 id별로 묶어(`boundSources`) 둔다. 이전 세션 등 연결을 확인할 수 없는 보고서는 읽기 전용으로 표시하고 `개선안으로 연결`을 제공하지 않는다.
- 선택하지 않은 Memory가 전송되지 않도록 한다. 경험 분석에서 넘어온 자료를 포함해 모든 추가 자료는 점검 범위의 kind 필터를 그대로 통과해야 미리보기에 들어간다.
- 미리보기 이후 범위·포함 자료가 바뀌면 기존 미리보기와 전송 확인을 무효화한다. 다시 준비해야 실행 버튼이 활성화된다.
- 승인 스냅샷(내용·경로·범위) 검증을 실제 사용자 흐름에서 확인한다. 승인 후 편집하면 승인이 해제되고, 적용 전에 스냅샷과 최신 파일 해시를 다시 대조한다. fixture로 승인 후 편집→적용 차단을 검증했다.
- 기존 코드에서 확인된 부족한 부분만 수정했다. 그 외 Advisor 실행 경로·게이트·파싱은 그대로다.

## 3. Native AI Advisor 공급자 지원

- Claude Code 직접 점검 구현을 유지한다. V0.8과 동일한 게이트·제한을 사용한다.
- Codex `0.172.0`과 OpenCode `1.19.6`의 설치 버전 도움말을 다시 대조했다(모델 호출 없음). Codex `exec`는 `--sandbox read-only`, `--ephemeral`, `--ignore-user-config`(단 auth는 여전히 CODEX_HOME 사용), `--ignore-rules`, `--output-schema`를 제공한다. read-only sandbox에서도 모델 생성 셸 실행과 신뢰된 프로젝트의 MCP 초기화를 배제한다고 단정할 수 없어 직접 실행을 구현하지 않았다. OpenCode `run`은 `--pure`, `--format json`을 제공하지만 도구 실행 제한 플래그가 없어 직접 실행을 구현하지 않았다.
- 별도 API Key·신규 로그인을 강제하지 않으며 다른 계정으로 자동 전환하지 않는다. 같은 조사·실패한 실험을 반복하지 않았다.
- 직접 실행 미지원을 구현 완료로 보고하지 않는다. 두 공급자는 제한 사항을 GUI의 `수동 실행` 표시와 본 문서에 그대로 남기고 수동 방식을 유지한다.

## 4. 전체 UI/UX 통합 점검

- AI 공급자 및 계정 선택, 전역·프로젝트 범위 선택, 8개 기능 탐색, 설정 열람·편집, Inspector 진단, Advisor 점검, AI 개선 초안, 변경 비교, 승인·적용·복구, 경험 분석·재점검 흐름을 실제 화면 기준으로 확인했다(fixture + 스모크 GUI).
- Inspector 발견 카드의 `개선안으로`, Advisor 보고서의 `개선안으로 연결`, 개선 탭의 경험→Advisor 전송이 탭을 오가며 이어진다. Compact UI와 기존 탭 구조를 유지했다.

## 5. 실제 사용 검증

- 기존 합성 모델 호출을 반복하지 않았다. GUI fixture로 검증할 수 있는 항목(개선 생성→승인 전 적용 차단→프롬프트 미리보기→승인→적용·백업→복구→승인 무효화→Review Skill 초안)은 fixture로 검증했다.
- 실제 Codex 경고(설정 구조 읽기 전용)와 Claude Memory는 읽기 전용 Dogfooding으로만 활용했다. 사용자 설정 변경 없음.
- 개선 효과는 사용자가 이후 실제 작업에서 확인하기 전까지 미검증으로 표시한다. 루프 비교는 `적용 결과 유지 중` / `적용 이후 변경됨`까지만 말하고 성공으로 판정하지 않는다.

## 6. 배포 준비

- Windows Portable 실행 후보를 제공한다(아래 결과물 참조). 사용자 이름·설치 경로를 가정하지 않는다. 스캔 경로는 `os.homedir`·환경 변수·상대 탐색으로만 구성되며, 하드코딩된 사용자 경로는 없다(Orca 관리 계정 제외 필터는 환경 구분용 패턴이다).
- AI 미설치·미로그인 상태에서도 앱은 정상 실행된다. CLI 미발견·정책 미확인·빈 하네스·취소·오류는 각 화면의 안내 상태로 처리한다.
- 기존 Portable과 `release/backup/` 사본은 보존한다. macOS/Linux는 검증한 수준까지만 문서에 적고 Windows 출시 후보를 차단하지 않는다(본 RC는 Windows Portable 기준이다).

## 7. 검증

| 확인 | 결과 |
|---|---|
| `npm test` | 135/135 통과, 40 suites (AI 초안 프롬프트 1건 포함) |
| `npm run build` | 통과 (TypeScript + Vite production bundle) |
| `electron . --improvement-test` | pass (개선 생성 → 승인 전 적용 차단 → 프롬프트 미리보기 → 승인 → 적용·백업 → 복구 → 승인 무효화 → Review Skill 초안, 격리 fixture) |
| `electron . --smoke-gui` | loaded, 종료 코드 0 |
| 실제 사용자 환경 읽기 전용 분석 | 격리 fixture로 검증. 실제 사용자 설정 변경 없음 |
| Packaged Portable `--smoke-gui` | 종료 코드 0 (아래 결과물 참조) |

## 8. 결과물

- V0.9.0 Portable: `manager/release/Harness-Manager-0.9.0-portable.exe`, Windows x64, 94,400,975 bytes, SHA-256 `11442962910877059846760477E42D617BB08D01E47FBD0E1DACE9CE7076EDE5`, 패키지 `--smoke-gui` 종료 코드 0. 리뷰 지적(draft 읽기 범위 검사) 반영 후 최종 코드로 재빌드했다.
- 사용 방법 문서: `docs/USER_GUIDE.md`.
- 실제 화면 캡처: `manager/artifacts/v0.9.0/v090-improvement-flow.png`(격리 fixture, hidden renderer 캡처이며 실제 데스크톱 입력은 아님).
- 기존 0.8.0 Portable과 `release/backup/` 사본은 보존한다.
- 독립 리뷰는 사용 가능한 리뷰어로 진행하고, PR #35는 Draft 유지, 병합·공개 전환 없음.

## 9. V1.0 출시 체크리스트

- [ ] 사람 리뷰 승인 (코드 + 실제 화면 사용성)
- [ ] Windows Portable 스모크 통과 (신규 사용자 환경 1곳 이상)
- [ ] 사용 문서와 실제 화면 일치 확인
- [ ] Superseded: V0.9 이후 발견 결함 목록 확정·수정
- [ ] PR #35 병합 여부 결정 (별도 승인)
- [ ] 공개 배포 여부 결정 (별도 승인, 서명 여부 포함)
- [ ] V1.0 버전 태그·릴리스 노트 (병합 승인 후)
