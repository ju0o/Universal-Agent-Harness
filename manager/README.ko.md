# Harness Manager

개인 하네스(지침/스킬/규칙/도구 연결)를 확인하고 관리하는 로컬 데스크톱 앱입니다.

## 주요 기능
- 에이전트/환경 탐색 (Windows 우선)
- 지침·스킬·규칙·도구 연결 상태 확인
- 한국어/영어 UI 전환
- GitHub Releases 기반 업데이트 확인/다운로드(SHA256 검증)

## 실행
```powershell
npm install --no-audit --no-fund
npm run build
npm start
```

## Windows portable 빌드
```powershell
npm run dist:win:portable
```

## 개인정보
- 로컬 파일을 읽어 상태를 표시합니다.
- 민감값은 마스킹을 시도합니다.
- 사용자 설정은 로컬 앱 데이터에 저장됩니다.

## 제한 사항
- macOS/Linux는 코드 호환성은 유지하나 이번 릴리스에서 실검증되지 않았을 수 있습니다.
- 자동 모델 전달/오케스트레이션 엔진은 포함하지 않습니다.
