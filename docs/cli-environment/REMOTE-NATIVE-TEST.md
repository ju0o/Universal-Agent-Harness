# 3호스트 실제 Codex 시험 — PARTIAL_FOR_REVIEW

`evals/three-host-native-live.mjs`는 Main WSL의 `runHosts`가 Main·ASUS·Mac에 실제 Codex 작업을 배정하는 **명시적 실행 스크립트**다. 이번 구현 작업에서는 실제 모델·SSH를 실행하지 않았다. 기존 합성 Node 시험과 구분한다.

## 실행 계약

코디네이터가 세 호스트에 동일한 전체 Git SHA의 소스와 빌드를 준비한 뒤 Main WSL의 해당 release에서 실행한다. 기존 Harness 환경·SSH 설정·인증을 사용하며 이 스크립트는 설치, 로그인, 구매, 계정 전환을 하지 않는다.

```sh
cd "$UAH_HOME/releases/<40자리-SHA>"
node evals/three-host-native-live.mjs <40자리-SHA> /absolute/new-native-evidence.json
```

SHA는 실행 중인 스크립트와 세 호스트 release의 HEAD 모두와 같아야 한다. tracked 변경이 있으면 거절한다. 기존 결과 파일도 덮어쓰지 않는다. `UAH_HOME`과 PATH는 코디네이터가 기존 환경으로 준비한다. 기본 호스트 경로는 기존 `three-host-live.mjs`와 같다.

| 위치 | 설정 |
| --- | --- |
| Main | 현재 Node, `environmentRoot()`, 로컬 실행 |
| ASUS | 전용 SSH alias `asus`, `/usr/bin/node`, `/home/skkse12/.local/share/uah` |
| Mac | 전용 SSH alias `mac`, `/Users/codeit/.local/bin/node`, `/Users/codeit/.local/share/uah` |
| SSH | `$UAH_HOME/ssh/config`, 각 호스트의 기존 `env.sh`, StrictHostKeyChecking |

호스트마다 네이티브 `accounts check codex-personal`을 한 번 실행한다. 인증이 `authenticated`이고 최근 `local-cli` 확인이며 disabled/expired가 아니어야 한다. 인증 unknown과 quota exhausted는 모델 실행 전에 중단한다. 코디네이터가 명시한 기존 `accountBlockReason` 계약에 따라 **quota unknown은 사용량 조회 기능이 없는 상태**로 기록하고 이미 허가된 이번 한정 실행을 허용한다. 이를 available로 바꾸거나 가용량을 주장하지 않으며, 실제 한도 오류 후 재시도·대체 계정 선택은 하지 않는다. 프로필 home·identity·인증 출력은 제출 영수증에서 제외한다.

## 작업과 한도

세 호스트 모두 새 `tests/native-three-<UUID>/workspace`에 `app.cjs`의 덧셈 함수를 구현한다. 기존 경로를 채택하거나 지우지 않는다. 합성 초기 파일만 로컬 Git 기준 커밋으로 남기고, Builder의 최종 변경은 **미커밋으로 보존**한다. push·외부 보드 쓰기는 없다.

- 호스트당 task 하나가 Planner → Builder → Evaluator → Finish를 정확히 한 번씩 거친다. provider는 `codex`, account는 `codex-personal`, worker kind는 `native-profile`이다.
- 전체 slots 3, 호스트·프로젝트 slots 1, task별 최대 시도 4회로 실제 모델 호출 상한은 12회다. QA 결함을 다시 주입하지 않는다.
- task별 예약 예산은 0.20이다. 이는 Controller의 admission 단위이며 **실제 달러·토큰 결제 상한이 아니다**. Codex 호출당 기존 실행기 120초, worker 180초, 전송기 185초 제한을 유지한다.
- 10분 Controller 기한에 도달하면 자기 프로세스의 `runHosts` 중단 경로로 취소한다. 이미 실행 중인 전송기/감독기의 정리 시간이 추가되며, 정리 미확인 자원은 중앙에 남는다. 자동 재시도·한도 증액·fallback은 없다.

검사기는 편집 workspace 바깥에 두고 SHA-256으로 고정한다. Evaluator와 Finish의 기존 외부 검사에 더해 마지막에 감독기 안에서 독립 검사를 실행한다. 양수·음수·0·소수 덧셈을 확인하며, 검사 전후 코드/검사기 해시와 Git 상태를 비교한다. `app.cjs`만 변경되고 기준 HEAD가 유지되어야 성공이다.

## 증거와 성공 조건

결과 JSON에는 호스트별 OS·Node·Codex 버전과 SHA, 계정 상태 메타데이터, 12개 검증된 native 실행 영수증 수, 12개 원격 영수증, 프로세스 정리 증명, 코드 해시·변경 파일, 독립 검사 결과, 중앙 배정/수신 시각을 기록한다. 실제 모델 출력·프롬프트·인증 출력·세션 원문은 수집하거나 내보내지 않는다. private 실행 로그와 원격 영수증은 각 소유 root에 보존한다.

수집이 중간에 실패하면 전체 `nativeModelCallsConfirmed`는 `null`(미확인)이며 실제 호출 0회를 뜻하지 않는다. `nativeModelCallsVerifiedSoFar`는 수집을 완료한 호스트의 확인된 부분 집계다. PASS에는 전체 수집 완료와 12건 확인이 필요하다.

`parallel.overlap`은 **중앙 시계의 최초 배정→최초 영수증 구간**이 세 호스트에서 겹친다는 뜻이다. 서로 다른 호스트 시계나 모델 서버 내부 실행 시각이 동기화되었다고 주장하지 않는다. 호스트별 원격 시작/종료 시각도 별도 기록한다.

PASS는 세 task 모두 done/4회, 각 역할 순서 일치, native 성공 12건, 원격 영수증 12건, 중앙 자원 12건 모두 released, 외부 검사와 코드 변경 검증 전부 통과, 중앙 실행 구간 중첩을 요구한다. 영수증 누락·모델 오류·추가 파일 변경·중단·정리 미확인은 실패다. 외부 검사는 해당 호스트의 기존 소유 프로세스 자원이 모두 반환된 뒤에만 실행한다.

중앙 DB·배정 기록·`config.json`은 Main의 `tests/<runId>-controller`에 있고, 각 workspace와 control은 호스트의 `tests/<runId>`에 있다. 실패 시 해당 기록으로 코디네이터가 기존 `remote-reconcile` 경로를 사용한다. 이 시험은 자원을 추정 반환하거나 미커밋 fixture를 삭제하지 않는다.

## 이번 구현 검증

```sh
node --check evals/three-host-native-live.mjs
node evals/three-host-native-live.mjs --self-test
```

Windows에서 구문 검사와 self-test를 통과했다. self-test는 계정 허용·거절 조건 8개, 병렬 구간 3개, verifier 정답/오답 2개, 호스트 helper 구문 3개를 확인하며 runtime·모델·SSH를 호출하지 않는다. 실제 3호스트 Codex 실행과 운영 적용은 이 결과에 포함되지 않는다.
