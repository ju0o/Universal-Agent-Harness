# Active Orchestration (독립 스킬)

필요할 때 자연어로 호출하는 독립 실행 도구. Passive Harness 없이 단독 동작한다.
사용자 요청 또는 승인 없이 추가 에이전트를 실행하지 않는다.

## 취득

```text
git clone --no-checkout https://github.com/ju0o/Universal-Agent-Harness.git uah
cd uah
git sparse-checkout init --cone
git sparse-checkout set orchestration
git checkout <sha>
```

## 호출

- 사용자가 "오케스트레이션으로 진행해"라고 지시하거나 제안을 승인했을 때만 실행한다.
- 복잡한 작업에서는 사용을 제안할 수 있지만 명시 요청·승인 없이 추가 작업자를 실행하지 않는다.
- 미호출 시 추가 에이전트 0, 추가 모델 호출 0이 정상이다.

## 실행

```sh
node orchestration/relay/run.mjs --task demo-001 --from builder --to evaluator --message "handoff ready" --dir ./.orchestration
node orchestration/relay/run.mjs --ack --task demo-001 --by evaluator --dir ./.orchestration
node orchestration/relay/run.mjs --verify --task demo-001 --dir ./.orchestration
```

실제 CLI 실행(명시 승인 후):

```sh
node orchestration/relay/run.mjs --spawn --provider codex --prompt "repo 상태만 읽고 보고" --dir ./.orchestration
```

## 전체 모드 (기존 런타임 재사용, repo checkout + build 필요)

`relay/full-run.mjs`는 기존 `runtime/` (Store, Controller, agentExecutor,
runManaged)를 그대로 import해 사용한다. 중복 런타임이 없다.
독립 checkout에서는 최소 파일 릴레이(`run.mjs`)만 동작한다.

```sh
node orchestration/relay/full-run.mjs --dir C:/Temp/uah-fullrun      # mock + real
node orchestration/relay/full-run.mjs --mock-only --dir C:/Temp/uah-m # 의존·병렬·복구·정리만
```

- 실제 단계는 명시 승인된 무료 모델로만 실행하고, 인증은 실사용자 설정을
  그 자리에서 상속한다 (자격 파일 읽기·복사·출력 없음).
- 수신자는 실행 전 `message_delivered` ACK를 기록하며, 이는 `result_stored`(완료)와
  순서로 구분된다. 한도·인증 실패 시 자동 전환 없이 중단·기록한다.

## 구성

- `SKILL.md`: 호출 조건·ACK·릴레이 규율.
- `relay/run.mjs`: 파일 기반 outbox/inbox/ack 최소 릴레이 + 실제 CLI 스폰(명시 승인 시).
- `install/uninstall/verify`: 독립 설치·제거·복구.

전체 Controller/SQLite 모드(`runtime/controller.ts`, `runtime/store.ts`)는 선택적 상위 호환 경로로 문서화하고,
최소 릴레이가 파일 계약을 먼저 증명한다. 원본 런타임은 수정하지 않는다.
