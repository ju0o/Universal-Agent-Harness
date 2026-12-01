# Harness Manager — 선택형 번역 엔진 (Local AI / My AI / Disabled)

기준 브랜치 `feat/harness-manager-20261129`. 기존 V0.9.2 한국어 열람과 Native AI Advisor를 유지하면서, 사용자가 환경에 맞는 번역 엔진을 고르도록 확장한다. 하네스 원본은 어떤 엔진에서도 변경하지 않는다.

## 1. 엔진 선택

설정은 앱 사용자 데이터의 `translation-engine.json`에 저장한다. 번역 탭에서 `Local AI / My AI / Disabled`를 언제든 전환한다. 다른 엔진으로 자동 전환하지 않으며, 사용자 동의 없이 AI 사용량을 소비하지 않는다. 기본값은 기존 동작 보존을 위해 `my-ai`다.

| 엔진 | 동작 | 비용 |
|---|---|---|
| Local AI | 이 컴퓨터에서 ONNX 모델로 한국어 번역 | 무료·오프라인 |
| My AI | 기존 Claude 구독 인증으로 직접 실행 | 기존 구독·사용량 |
| Disabled | 번역 탭 숨김(원본 보기만) | 없음 |

## 2. Local AI (검증 완료)

- 모델: `teamwon/opus-mt-en-ko-onnx` (base `Helsinki-NLP/opus-mt-tc-big-en-ko`, MarianMT). ONNX INT8, 총 약 278 MB (encoder 105 MB + merged decoder 162 MB + 토크나이저).
- 라이선스: CC-BY-4.0 (University of Helsinki OPUS-MT). 저작자 표시 유지.
- 런타임: `@huggingface/transformers` v3 + `onnxruntime-node`(CPU). 상시 서버·Ollama 불필요.
- 이 모델은 **sepvoc**(소스/타깃 어휘 분리)이다. 입력은 `tokenizer.json`(영어), 출력 디코딩은 `tokenizer_target.json`(설치 시 `tgt/tokenizer.json`)으로 해야 한다. 소스 어휘로 디코딩하면 깨진다.

### 설치 흐름 (Install)
1. 호환성: ONNX Runtime 로드 가능 여부 확인.
2. 예상 설치 용량·라이선스·출처 안내.
3. 파일별 다운로드 → SHA-256 + byte 크기 무결성 검사(매니페스트에 고정).
4. 임시 폴더 검증 후 원자적 교체, `installed.json`(버전·파일·해시) 기록.
5. 실행 테스트: 고정 샘플을 번역해 한글 포함·핵심어 일치를 확인. 실패 시 설치를 롤백하고 오류로 보고한다.

모델은 Portable에 강제 포함하지 않는다. 미설치 상태에서도 기본 프로그램과 원본 보기는 정상 동작한다. `제거`·재설치(갱신)를 지원하며, 사용하지 않는 모델은 90초 유휴 후 메모리에서 해제한다.

### 구조 보존
prose만 번역하고 다음은 원문 그대로 둔다: YAML frontmatter, 코드 펜스(```/~~~), 인라인 코드, 링크 대상, URL. 문단을 480자 이하 청크로 나눠 번역하고 sentinel로 보호한 인라인 요소를 복원한다.

### 사양: 실제 측정 vs 추정 최소

**실제 측정 (이 개발 PC, CPU, 개발 스파이크/검증 실행)**

| 항목 | 측정값 |
|---|---|
| 설치 파일 합계 | 약 266 MB (매니페스트 파일 크기 합 279,147,000 bytes) |
| 최초 로드 | 약 1.2–1.3초 |
| 문장당 번역 | 약 90–150 ms |
| 프로세스 RSS | 대략 0.5–0.9 GB (모델·런타임 포함, 문장 길이에 따라 변동) |
| 품질 표본 | `2, 4, 6 etc. are even numbers.` → `2, 4, 6 등은 짝수입니다.` / ``Run `npm test` before commit.`` → "커밋 전에 `npm test`를 실행한다." |

**추정 최소 사양 (보장 아님)**

- RAM: 1 GB 이상 권장(모델·ONNX 런타임 로드 여유 포함 추정). 문장이 길거나 다른 앱과 동시에 쓰면 더 필요할 수 있다.
- 저장 공간: 모델 약 266 MB + 임시 다운로드 공간.
- CPU: x64 또는 arm64, ONNX Runtime CPU 실행 가능 환경. GPU 불필요.

측정값은 이 환경 기준이며 모든 PC에 동일하지 않다. 추정 최소 사양은 실제 최악 조건 측정이 아니라 보수적 안내값이다.

## 3. My AI

기존 Claude 직접 번역 경로를 재사용한다(관리 정책·`claude.ai` 구독 인증·safe/restricted 도구 제한 게이트). Codex·OpenCode는 직접 실행을 제공하지 않으며, 공식적으로 허용·검증된 연동만 지원한다. 미지원 기능을 지원으로 표시하지 않는다. 쉬운 설명(explain)은 My AI에서만 제공한다.

## 4. 캐시

기존 `translation-cache.json`(최대 200개)을 재사용하되, 키에 provider + accountId + 문서 + 언어 + 모드 + **엔진 스코프(local:버전 / my-ai / disabled)**를 포함한다. 원본 바이트 해시는 항목에 보관해 hit/stale/miss를 판정한다. 엔진·모델 버전이 다르면 다른 항목으로 취급한다.

## 5. 검증

| 확인 | 결과 |
|---|---|
| `npm test` | 160/160 (엔진 설정·캐시 스코프·매니페스트 무결성·마크다운 보존·로컬 자기검증 추가) |
| `npm run build` | TypeScript + Vite production build 통과 |
| `--translation-test` | 12단계 pass: 탭 → 기본값 → 엔진 선택기 → Local 설치 CTA(미설치, 다운로드 없음) → 캐시 표시 → 동의 게이트 → 공급자/경로 가드 → 갱신 표시 → 수동 가져오기 → stale 거부 → 설명 전용 → Disabled 탭 숨김 |
| `--local-mt-test` | `localMtTest: true` — 설치된 모델로 한글 생성 + 코드 펜스 보존 확인 (검증 모델 파일을 격리 userData에 배치) |
| `--local-mt-install-test` | `localMtInstallTest: true` — 새 userData에서 실제 다운로드·SHA-256 무결성·원자적 설치·실행 테스트 전체 경로 통과 |
| `--local-mt-dispose-test` | `localMtDisposeTest: true` — 번역 1회 후 유휴 해제를 호출하면 모델 ONNX 파일 잠금이 풀려(rename 성공) 실제 자원 해제 확인 |
| 재설치 안전 | `install-swap` 단위 테스트 4종: 성공/무이전설치/활성화 실패 시 기존 복원/tmp 누락 시 기존 보존 |
| 패키지 검증 | `Harness-Manager-0.9.3-portable.exe` `--smoke-gui` 종료 코드 0, 패키지된 실행 파일에서 `--local-mt-test` 종료 코드 0 (asar/asarUnpack 런타임 로드 확인) |
| 실제 사용자 환경 | 격리 userData만 사용. 실제 사용자 설정·인증 변경 없음. My AI 직접 모델 호출 없음 |

Portable: `manager/release/Harness-Manager-0.9.3-portable.exe` (215,707,008 bytes, SHA-256 `DF94C801FE41E52E1EC690CD23EFDFCAF6DEB82AFD71A9EA8B84552D9A27CE18`). 런타임(@huggingface/transformers + onnxruntime-node)을 포함해 크기가 0.9.2(약 94MB)보다 커졌다. 모델 파일은 포함하지 않는다(사용자 데이터로 별도 설치). 기존 0.9.1/0.9.2 Portable은 보존한다.

## 6. 남은 제약

- 로컬 번역 품질은 범용 기계번역 수준이다. 전문 용어·긴 문맥은 원본 대조가 필요하다.
- 로컬 엔진은 '한국어 번역'만 지원하고 '쉬운 설명'은 My AI 전용이다.
- 런타임(`onnxruntime-node`)이 앱 패키지에 포함되어 배포물 크기가 증가한다(0.9.3 약 215MB). 모델 파일은 사용자 데이터로 별도 설치한다.
- 코드 서명·전용 아이콘이 없어 SmartScreen 경고가 있을 수 있다.
- 모델에는 CC-BY-4.0 저작자 표시가 필요하다(앱 `THIRD_PARTY_NOTICES.md`, 모델 폴더 `NOTICE.md`, 설치 패널에 표시).
- 병합·공개 전환은 별도 승인 대상이다.

## 7. 향후 최적화 후보 (지금 구현하지 않음)

- **런타임 선택 설치:** 현재 런타임(@huggingface/transformers + onnxruntime-node)은 앱 패키지에 포함되어 약 215MB를 차지한다. 런타임을 선택 설치/지연 로드로 옮겨 기본 배포물을 줄이는 방안은 후속 최적화 후보로만 기록한다. 이번 범위에서 구현하지 않는다.
- 더 작은 다국어/경량 번역 모델, GPU 가속, 문장 배치 처리 등도 후보이나 이번에는 다루지 않는다.

## 8. 코드·Portable 대응 관계

| 코드 | Portable | 크기 | SHA-256 |
|---|---|---|---|
| V0.9.3 코드 커밋 `6afccba684f29422c9f3405c2a6f08047b899ee6` | `manager/release/Harness-Manager-0.9.3-portable.exe` | 215,715,786 bytes | `84E57259EE29D6CB32FD996F4795083BAA00AC84704326458F3F31E3F4553600` |
| (이전 빌드, 참고) | `manager/release/backup/Harness-Manager-0.9.3-portable.exe.2026-12-01T11-19-56-378Z.exe` | 215,707,008 bytes | `DF94C801FE41E52E1EC690CD23EFDFCAF6DEB82AFD71A9EA8B84552D9A27CE18` |

Portable 0.9.3(215,715,786 bytes)은 코드 커밋 `6afccba`의 빌드다. 이 커밋의 provenance 기록은 별도 후속 커밋으로 남긴다. Portable은 저장소 `manager/` 최신 빌드에서 `npm run dist:win:portable`로 생성하며, `scripts/guard-release.mjs`가 같은 버전의 기존 실행 파일을 `release/backup/`으로 보존한 뒤 새로 만든다. 이전 0.9.1·0.9.2 Portable도 그대로 둔다.

## 9. 개발 상태

V0.9.3으로 선택형 번역 엔진의 1차 구현·검증을 마쳤다. 이후 실제 사용 피드백을 받기 전까지 신규 기능 개발을 종료한다. 병합·공개 전환·V1.0 출시는 별도 승인 대상이다.
