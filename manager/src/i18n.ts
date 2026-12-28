export type Lang = 'ko' | 'en';
const KEY = 'harness-manager.lang';
export function getLang(): Lang { try { return localStorage.getItem(KEY) === 'en' ? 'en' : 'ko'; } catch { return 'ko'; } }
export function setLang(l: Lang){ try { localStorage.setItem(KEY,l);} catch {} }
const M: Record<string,{ko:string;en:string}> = {
  appName:{ko:'내 하네스',en:'My Harness'},
  workspace:{ko:'작업 공간',en:'Workspace'},
  tasks:{ko:'작업 기록',en:'Tasks'},
  maintenance:{ko:'정리',en:'Cleanup'},
  home:{ko:'홈',en:'Home'},
  projects:{ko:'프로젝트',en:'Projects'},
  diag:{ko:'적용 상태',en:'Status Check'},
  advisor:{ko:'AI 점검',en:'AI Review'},
  improve:{ko:'개선 제안',en:'Suggestions'},
  checkStatus:{ko:'상태 확인',en:'Check status'},
  checking:{ko:'확인 중...',en:'Checking...'},
  harnessStatus:{ko:'공통 하네스 상태',en:'Shared harness status'},
  readOnlyCheck:{ko:'지침·연결·Task Space·코드 독해 (읽기 전용 확인)',en:'Instructions, connections, Task Space, code literacy (read-only)'},
  fileConnectionCheck:{ko:'파일/연결 기준 확인입니다. 실제 모델 호출이나 자동 전달은 별도 확인이 필요합니다.',en:'Based on files/connections. Model calls or auto-delivery need separate verification.'},
  update:{ko:'업데이트',en:'Update'},
  currentVersion:{ko:'현재 버전',en:'Current version'},
  latestVersion:{ko:'최신 버전',en:'Latest version'},
  updateAvailable:{ko:'업데이트 있음',en:'Update available'},
  upToDate:{ko:'최신',en:'Up to date'},
  checkUpdate:{ko:'업데이트 확인',en:'Check for updates'},
  download:{ko:'다운로드',en:'Download'},
  releaseNotes:{ko:'변경 내용',en:'Release notes'},
  downloadVerified:{ko:'다운로드 완료(검증됨)',en:'Download complete (verified)'},
  downloadUnverified:{ko:'다운로드 완료(검증 정보 없음)',en:'Download complete (no checksum provided)'},
  updateNote:{ko:'다운로드 후 SHA256 확인. portable은 기존 파일을 유지한 채 새 파일로 저장됩니다.',en:'SHA256 is verified after download. Portable keeps the existing file and saves a new one.'},
  beforeCheck:{ko:'확인 전',en:'Not checked'},
  language:{ko:'언어',en:'Language'},
};
export function t(key:string, lang:Lang){ return M[key]?.[lang] ?? key; }
