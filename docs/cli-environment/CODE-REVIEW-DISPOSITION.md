# R4-A / R4-B / R5-A 한정 판정 — CLOSED

2026-11-27, 작업 `task_169996bc193d`, 검토자 `orca_session_id:b9bf8631-1172-4764-90ba-3085c27ef73e`. **지정된 세 지적은 아래 소스와 원래 재현 경로에서 해결됐습니다.** 이 범위에서 추가 차단 발견 사항은 없습니다. 전체 Harness 독립 승인·실제 인증/모델 성공·운영 적용 승인은 아니며 프로젝트 상태는 `PARTIAL_FOR_REVIEW`를 유지합니다.

읽기 전용 대상은 `F:/Universal-Agent-Harness/runtime/profile-executor.ts`와 `evals/profile-executor.test.ts`입니다. 시작 HEAD는 `ac13c8d33e1c812fc0db6998740423b86f0ffc23`, 마지막 읽기 시 HEAD는 `3bb73f5e5db80b977ff009014e77a277543efaa2`였고 대상 파일 해시는 같았습니다. 병렬 변경 때문에 커밋 전체가 아니라 아래 파일 해시를 판정 범위로 삼습니다. [원래 검토](CODE-REVIEW.md)와 [이전 후속 검토](CODE-REVIEW-FOLLOWUP.md)는 그대로 보존했습니다.

## 세 지적의 처리

| 지적 | 판정 | 코드와 원래 경로 확인 |
| --- | --- | --- |
| **R4-A** 미확인 cleanup 뒤 receipt/event 실패 시 잠금 해제 | **CLOSED** | `profile-executor.ts:30–34`의 `accountProcess`가 operation 오류와 cleanup 미확인을 먼저 `UnverifiedAccountCleanup`으로 바꾸고, 검증 후에만 persist callback 실행. main 호출과 실제 receipt/event는 `92–95`에서 이 wrapper를 사용 |
| **R4-B** OpenCode 버전 확인의 미확인 cleanup 시 잠금 해제 | **CLOSED** | `profile-executor.ts:82–84`의 `opencode --version`도 같은 wrapper 사용. proof-missing reject와 `allExited=false` 모두 잠금 유지. cleanup이 확인된 잘못된 버전은 일반 task 실패로 잠금 반환 |
| **R5-A** 비계정 실패 문구를 quota 소진으로 기록 | **CLOSED** | `profile-executor.ts:17–26`이 error object의 명시적 code/type 허용 목록만 사용. `invalid_request_error`의 message에 `rate limit`이 있어도 null이며, executor `96–99`에서 계정 변경 없이 일반 실행 실패 처리 |

R4-A에서는 cleanup이 이미 확인된 뒤의 receipt/event 오류까지 잠금을 영구 보존하지 않습니다. 이 경우에도 오류 자체는 호출자에게 전달되고 잠금은 정상 반환됩니다. R5-A에서는 알려진 quota/auth machine code의 기존 차단 동작이 유지되므로 단어 오판을 없애면서 계정 오류 처리까지 제거한 수정이 아닙니다.

## 독립 재현 결과

현재 root 소스를 저장소 dev dependency TypeScript로 메모리에서 CommonJS로 변환했습니다. 실제 `executeProfileTask`, `accountProcess`, `providerAccountFailure`, 그리고 이전 검토 이후 해시가 변하지 않은 `withAccountLock`/`UnverifiedAccountCleanup`을 Node VM에서 사용했습니다. 파일시스템, 계정 manager, `runManaged`만 메모리 fixture로 대체하고 `import.meta.url`을 fixture URL로 치환했습니다. 모든 경로는 `/fixture/...` 문자열이며 실제 디렉터리나 native provider를 만들지 않았습니다.

**executor 호출 경로 11개 및 parser assertion 12개가 모두 기대 결과를 만족했습니다.** 아래 결과는 실제 OS cleanup이나 live 모델 결과가 아니라 실제 소스의 제어 흐름 검증입니다.

| fixture | 관측 |
| --- | --- |
| cleanup 미확인 baseline | 잠금 유지, 진단 callback 0회 |
| cleanup 미확인 + receipt 오류 준비 | 잠금 유지, receipt 호출 0회 |
| cleanup 미확인 + event 오류 준비 | 잠금 유지, receipt/event 호출 0회 |
| cleanup 확인 + receipt 오류 | 원래 진단 오류 전달, 잠금 반환 |
| cleanup 확인 + event 오류 | 원래 진단 오류 전달, 잠금 반환 |
| OpenCode version runner reject | cleanup 보존 예외, 잠금 유지 |
| OpenCode version cleanup 미확인 | cleanup 보존 예외, 잠금 유지 |
| cleanup 확인 + 지원하지 않는 version | 일반 버전 오류, 잠금 반환 |
| 원래 `invalid_request_error` / `rate limit handling` 입력 | task 실패, 계정 변경 0회 |
| `usage_limit_reached` | quota exhausted 기록 1회, task 차단 |
| `authentication_error` | unauthenticated 기록 1회, task 차단 |

별도 parser assertion은 정상 item/result, 비계정 code, code 없는 자유 텍스트 실패, 문자열 result의 5개 음성 사례와 허용된 quota 4개/auth 3개 code를 확인했습니다. 로그에 나온 `codex`/`opencode`는 runner stub으로 전달된 인수이며 실행한 명령이 아닙니다.

## 저장소 테스트와 증거의 경계

`evals/profile-executor.test.ts:51–63`의 새 회귀는 wrapper와 실제 계정 잠금을 결합해 버전 실패·cleanup 미확인 시 persist 미호출/잠금 유지, cleanup 확인 후 진단 실패 시 잠금 반환을 검사합니다. `65–67`은 원래 비계정 오류와 자유 텍스트 오류 분류를 검사합니다. 이 테스트가 직접 지나지 않는 executor의 main receipt/event와 OpenCode version 호출 연결은 위 독립 VM 재현에서 확인했습니다.

Coordinator가 작성한 `docs/cli-environment/evidence/profile-contract.txt`는 현재 **8 PASS / 0 FAIL / 0 SKIP**이며 새 두 회귀가 포함돼 있습니다. 이 로그는 읽어서 확인했으며 이 검토자가 저장소 테스트 suite를 다시 실행한 결과로 표시하지 않습니다. 로그 자체에 실행 소스 SHA가 없으므로 해당 빌드 전체의 정확한 commit 검증도 주장하지 않습니다.

## 검토 해시

| 파일 | raw-byte SHA-256 |
| --- | --- |
| `runtime/profile-executor.ts` | `baae360f5403b51de012973fe16c1a7d93e096c7bd66fd6e5ffa27f29dd8f37e` |
| `evals/profile-executor.test.ts` | `3a9f19fe80cf25ca2a9d854b8d347ae60f78b73c8c94f64433f3c788eced45d5` |
| `runtime/environment-cli.ts` — 재현에 사용한 기존 잠금 함수 | `9d0e2b98371c25a21bcf5da09cde6200f00b252c00ae342b3de8c1789ebcef6f` |
| `runtime/auth-process.ts` — 재현에 사용한 기존 예외 클래스 | `8c28a26c219ef99f0aca1abdf7f3427166f2fc96f345630504fc37e53a1d3e5a` |
| `docs/cli-environment/evidence/profile-contract.txt` | `adeabd92a903618055ee48658379e513b2944bad01dd4d6ecbc28845f7311f93` |

구현·테스트 소스 변경, 실제 인증·모델·네트워크·SSH 호출, 설치는 하지 않았습니다. 이 세 지적 이외의 이전 검토 한계나 별도 작업의 판정은 변경하지 않습니다. 정리 상태는 **NOT NEEDED**이며, bounded 검토용 Node 프로세스는 종료됐고 실제 임시 fixture/worker를 만들지 않았습니다. 이 새 보고서만 추가하고 기존 소스·보고서·증거 및 공통 Git 소유권 기록을 보존했습니다.
