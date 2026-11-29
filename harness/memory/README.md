# 파일 기반 경험 (PAS-02)

Project+Role 중심으로 기록 범위를 정한다. 강제 SQLite·영구 Agent ID·외부 API를 쓰지 않는다.
사람이 직접 읽고 수정할 수 있다.

## 기록 형식

`memory/records/<project>-<slug>.md`:

```md
# <제목>
- project: <id>
- role: planner|builder|evaluator|finish
- scope: <적용 범위>
- verified: true|false
- evidence: <commit/test/output 경로>
- claim: <무엇을 했고 결과는 무엇이었는지>
- reuse: <다음에 언제 다시 읽을지>
```

검증 전 추정은 `verified: false`로 별도 보존하고 공유 판단 근거로 쓰지 않는다.
개인 기억·비밀값은 커밋하지 않는다.

## 인덱스

`memory/_index.json`:

```json
{
  "records": [
    { "path": "records/proj-relay.md", "project": "proj", "role": "builder",
      "keywords": ["relay", "ack"], "verified": true }
  ]
}
```

## 검색

```sh
node .uah/tools/search-memory.mjs --query "relay ack" --top 3
node .uah/tools/search-memory.mjs --query "relay" --project proj --verified-only
```
(저장소 루트에서는 `harness/`가 번들 위치다.)

매번 요약 모델을 호출하지 않는다. 키워드 일치 + verified 우선의 단순 검색이다.
새 세션 재사용 검증은: 새 디렉터리에서 검색 → 상위 기록 읽기 → 실제 작업에 적용 → 결과를 새 기록으로 남기기 순서로 증명한다.
