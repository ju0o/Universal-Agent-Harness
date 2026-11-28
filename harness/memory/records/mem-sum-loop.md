# 한 줄 정수 합산 (read-then-add)

- project: mem
- role: builder
- scope: 한 줄에 정수 하나씩 적힌 텍스트 파일의 합산
- verified: true
- evidence: opencode session `ses_ddd850d8fffekor5ruzjTAirkU` (model opencode/big-pickle, cost 0), data.txt [3,1,4,1,5] → `{sum: 14}` 정답
- claim: read 도구로 파일을 읽고 각 줄을 정수로 더한다. 셸·계산기 도구를 쓰지 않고 직접 합산해도 작은 파일은 정확하다.
- reuse: "한 줄 정수 합산" 유사 작업에서 이 순서(read → 직접 합산 → ONLY JSON 출력)를 그대로 적용한다. 미검증 추정·다른 프로젝트 기록과 섞지 않는다.
