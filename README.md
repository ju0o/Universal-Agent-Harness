# Universal Agent Harness

> **2026-12-01 제품 방향 — Local-first Harness Manager.** 사용자가 한 대의 컴퓨터와 한 계정만 사용해도 자기 AI의 지침·기억·Skill·Hook·도구·설정을 이해하고 안전하게 개선하도록 돕는다. [제품 정의](docs/HARNESS_MANAGER_PRD.md) · [Master Roadmap](docs/HARNESS_MANAGER_WBS.md) · [Epic #27](https://github.com/ju0o/Universal-Agent-Harness/issues/27) · [PR #35](https://github.com/ju0o/Universal-Agent-Harness/pull/35). V0.5 Inspector → V0.6 Native AI Advisor → V0.7 Harness Improvement → V0.8 Experience Loop → V1.0 Local-first completion이 핵심 경로다. 기존 SSH, Shared Environment(#32), Orchestration(#33)은 보존되는 선택 확장이며 V1.0 필수 조건이 아니다.


> **이전 제품 방향 기록 (2026-11-28).** Passive Harness와 Active Orchestration 분리 설계의 당시 기준입니다. 현재 정본과 작업 상태는 위 Harness Manager PRD/WBS 및 Draft PR #35를 따릅니다.

## Harness Manager 빠른 시작

Windows 개인용 최신 Portable 후보는 manager/release/Harness-Manager-0.13.2-portable.exe입니다 (215,915,037 bytes, SHA-256 307290CEF21270260A5E06ABE862246A9693F4A91943BC14931A3BB3202ED541). 일상 사용용 unpacked는 manager/release/Harness-Manager-0.13.2-unpacked-win-x64.zip (381,132,207 bytes, SHA-256 DD266395215C620FD7660B01C7383B89285743CD91438A46CDC5BFEE8680F738)입니다. V0.13.2는 Codex 다중 CODEX_HOME·Provider/Model 일치, 실제 두 Manager 프로세스 재시작 수명주기 검증, 실제 첫 화면 측정(443ms unpacked/18.7s Portable), unpacked 배포를 반영한 후보입니다. 실제 Advisor 모델 E2E, Manager-연결 AI, WSL 실제 실행, Local AI RAM은 NOT_TESTED입니다. 이전 0.9.x~0.13.1 실행 파일은 보존했습니다. 코드를 개발 모드로 실행하려면 다음을 사용합니다. PR #35는 Draft이며 미병합·미배포입니다.

```powershell
Set-Location manager
npm install --no-audit --no-fund
npm start
```

### Unpacked 실행과 바로가기

1. `Harness-Manager-0.13.2-unpacked-win-x64.zip`을 원하는 폴더(예: `C:\Users\user\HarnessManager`)에 압축 해제합니다.
2. 폴더의 `Harness Manager.exe`를 우클릭 → `바로가기 만들기` → 바탕화면/시작 메뉴로 이동합니다.
3. 바로가기 대상은 `"C:\Users\user\HarnessManager\Harness Manager.exe"`처럼 압축 해제한 실제 경로를 사용합니다. Portable은 매 실행 압축 해제가 필요하지만 Unpacked는 즉시 시작됩니다.
4. 기존 Portable과 이전 버전 폴더는 삭제하지 않습니다.

앱은 실행된 OS의 공식 설정 경로를 탐색하며 tmux나 AI CLI를 자동 실행하지 않습니다. 기존 CLI 환경의 계정 분리는 `docs/cli-environment/` 아래 ACCOUNTS, TMUX, QUICKSTART 및 HANDOFF 문서를 참고하세요.

## 번역 엔진 (Local AI / My AI / Disabled)

문서 상세의 `한국어 번역`·`쉬운 설명` 탭은 번역 엔진을 사용자가 고릅니다. 상세: [선택형 번역 엔진](docs/HARNESS_MANAGER_TRANSLATION_ENGINE.md) · [비용·AI 사용 정책](docs/HARNESS_MANAGER_AI_COST_POLICY.md).

| 엔진 | 비용 | 설치 방식 | 지원 범위 |
|---|---|---|---|
| **Local AI** | 무료·오프라인 | 사용자가 Install을 누르면 모델(약 266 MB 측정)을 내려받아 무결성 검사·실행 테스트 후 사용자 데이터에 설치. Portable에 모델 미포함 | `한국어 번역`만. 코드·명령·경로·설정 키·Markdown 구조는 원문 유지 |
| **My AI** | 사용자의 기존 AI 인증·사용량·요금 정책 | 별도 설치 없음(기존 Claude Code 인증 재사용) | `한국어 번역` + `쉬운 설명`(심층). 실행 전 전송 자료·사용량 안내 후 명시적 확인 |
| **Disabled** | 없음 | 없음 | 번역 탭 숨김, 원본 보기만 |

Local AI 모델은 `teamwon/opus-mt-en-ko-onnx`(base Helsinki-NLP/opus-mt-tc-big-en-ko, CC-BY-4.0)입니다. 저작자 표시는 앱의 `THIRD_PARTY_NOTICES.md`와 설치된 모델 폴더의 `NOTICE.md`에서 확인할 수 있습니다. 모델 미설치 상태에서도 기본 프로그램과 원본 보기는 정상 동작합니다.

## 이전 Orchestration 구현 및 검증 기록

아래 CLI·상태 저장소 안내는 이전 독립 협업 도구의 기록이며 Harness Manager가 AI를 실행한다는 뜻이 아닙니다.


CLI와 중앙 상태 저장소로 작업 배정·릴레이·검증·정리를 관리하는 독립 검토용 구현입니다. **현재 상태: PARTIAL_FOR_REVIEW.** 새 WSL의 Codex·Claude 실제 수정 릴레이와 세션 재개, MainPC·ASUS·Mac의 실제 Codex 병렬 개발을 확인했습니다. 이전 승인 GitHub 연동과 새 WSL 인증 상태는 구분합니다. 전체 소스 독립 승인과 운영 적용은 별도입니다.

Node.js 22.22 이상에서 저장소 내부만 사용합니다.

```powershell
npm ci --ignore-scripts --no-audit --no-fund
npm test
npm run demo
npm start -- status
npm start -- help
```

demo는 `.harness/`에 새 mock 프로젝트를 만들고 병렬 작업, QA 실패→수정→재검증, 의존 작업 실행을 보여 줍니다. 실제 AI 호출·GitHub 쓰기는 없습니다. 테스트가 끝난 demo 상태와 로그는 검토용으로 보존합니다.

- [최신 tmux 패널 보고서](docs/tmux-panels/REPORT.md), [한 장 사용법](docs/tmux-panels/ONE-PAGE.md), [실제 화면](docs/tmux-panels/screens/graph-history.png), [독립 검토 요청](docs/tmux-panels/REVIEW_REQUEST.md). Windows 전체 207개 중 172 PASS/35 SKIP, WSL 네 회귀 실패는 보존합니다.
- [이전 CLI 환경 보고서](docs/cli-environment/REPORT.md), [환경 사용법](docs/cli-environment/QUICKSTART.ko.md), [설치·복구](docs/cli-environment/INSTALL-RECOVERY.md)
- [이전 안정화 보고서](docs/stabilization/REPORT.md): 실제 실행, 설정 차이 조사, 측정과 남은 검증
- [이전 실제 연동 보고서](docs/integration/REPORT.md): 승인된 테스트 저장소 연동
- [최신 CLI 사용·복구](docs/integration/OPERATIONS.md), [독립 검토 요청](docs/integration/REVIEW_REQUEST.md)
- [최초 보고서](docs/REPORT.md), [57개 검사 기준 보고서](docs/followup/REPORT.md): 보존된 이전 단계
- [요구사항](docs/PRD.md), [구조](docs/ARCHITECTURE.md), [데이터 관계](docs/schema.dbml), [WBS](docs/WBS.md)
- [환경 조사](docs/PHASE0.md), [설치·사용·복구](docs/OPERATIONS.md)

하네스의 런타임은 Node 내장 모듈을 사용합니다. 새 Ubuntu에는 승인된 개발 도구를 설치했고 Agent/하네스는 전용 사용자 경로에 배치했습니다. 기존 Windows/Orca 전역 설치, 상주 서비스·스케줄러·Electron·GitHub Actions는 추가하지 않았습니다.

새 POSIX 테스트 환경의 실제 실행은 `harness start CONFIG.json`, 원격 배정은 `harness run-hosts CONFIG.json`입니다. 호스트별 계정과 소유 테스트 workspace가 필요합니다. 이전 Windows `run-isolated`는 Claude 전용이며 `run`과 `demo`는 Mock입니다. `projects`, `agents`, `tree`, `session`, `worker-logs`, `inbox`, `open`으로 프로젝트·실행·로그·판단 대기를 찾고 `delivery`로 구현·검증·병합·배포를 구분합니다. 개인 세션을 임의로 재사용하지 않습니다.

이번 환경 비교는 12개 중 10개 동일, Codex 설정 2개 변경입니다. 현재 백업에서는 하네스 외 작업 디렉터리의 신뢰 항목 추가를 확인했지만 전체 변경 원인·주체는 확정하지 못했습니다. 강제 복원하지 않았으며 환경 전체 미변경 PASS를 주장하지 않습니다. [최신 조사와 제한](docs/cli-environment/REPORT.md), [이전 표시 모드·신뢰 차이](docs/stabilization/REPORT.md)를 구분해 확인하십시오.
