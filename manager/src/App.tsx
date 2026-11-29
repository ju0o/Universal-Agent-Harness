import { useEffect, useState } from 'react';
import { loadScan, statusText, type ClaudeScan, type ScannedFile } from './api.js';

type Screen =
  | { name: 'select' }
  | { name: 'claude'; tab: 'home' | 'projects' | 'roles' | 'diag' }
  | { name: 'detail'; file: ScannedFile; back: Screen };

const KIND_LABEL: Record<string, string> = {
  cli: '실행 파일', settings: '설정', memory: '기억', agents: '에이전트',
  skills: '스킬', 'hooks-config': '훅 설정', 'mcp-config': 'MCP 설정',
  auth: '인증', 'config-sensitive': '민감 설정', dir: '폴더', other: '기타',
};

function Badge({ file }: { file: ScannedFile }) {
  const t = statusText(file.status);
  const cls = !file.status.exists ? '' : file.status.readable === false || file.status.parse === 'json-error' ? 'warn' : 'ok';
  return <span className={`badge ${cls}`}>{t}</span>;
}

export default function App() {
  const [screen, setScreen] = useState<Screen>({ name: 'select' });
  const [scan, setScan] = useState<ClaudeScan | null>(null);
  const [error, setError] = useState('');
  const [projectInput, setProjectInput] = useState('');
  const [projectPaths, setProjectPaths] = useState<string[]>([]);

  useEffect(() => {
    loadScan(projectPaths).then(setScan).catch((e) => setError(String(e).slice(0, 300)));
  }, [projectPaths.join('|')]);

  if (screen.name === 'select') {
    return (
      <div className="app">
        <div className="header"><h1>My Agent Environment</h1></div>
        <div className="card" onClick={() => setScreen({ name: 'claude', tab: 'home' })}>
          <div className="title">Claude Code</div>
          <div className="sub">설치됨 · 눌러서 탐색</div>
        </div>
        <div className="card disabled">
          <div className="title">Codex</div>
          <div className="sub">다음 단계에서 지원 (#31)</div>
        </div>
        <div className="card disabled">
          <div className="title">OpenCode</div>
          <div className="sub">다음 단계에서 지원 (#31)</div>
        </div>
        <div className="note">실제 설치된 환경만 보여줍니다. 바꾸지 않고 들여다봅니다.</div>
      </div>
    );
  }

  if (screen.name === 'detail') {
    const f = screen.file;
    return (
      <div className="app">
        <div className="header">
          <button className="back" onClick={() => setScreen(screen.back)}>← 뒤로</button>
          <h1>상세</h1>
        </div>
        <div className="detail">
          <div className="row"><span>이름</span><span>{f.key}</span></div>
          <div className="row"><span>종류</span><span>{KIND_LABEL[f.kind] ?? f.kind}</span></div>
          <div className="row"><span>범위</span><span>{f.scope === 'user' ? '사용자 전역' : f.scope === 'project' ? '프로젝트' : '설치'}</span></div>
          <div className="row"><span>상태</span><Badge file={f} /></div>
          <div className="row"><span>크기</span><span>{f.status.exists ? `${f.status.size ?? 0} bytes` : '-'}</span></div>
          {f.note && <div className="note">{f.note}</div>}
          <div className="path" style={{ marginTop: 8 }}>{f.path}</div>
          <div className="note">파일이 있다고 실제 AI에 적용된다는 뜻은 아닙니다. 적용 판단은 다음 단계에서 다룹니다.</div>
        </div>
      </div>
    );
  }

  const tab = screen.tab;
  const back = screen;
  return (
    <div className="app">
      <div className="header">
        <button className="back" onClick={() => setScreen({ name: 'select' })}>← AI</button>
        <h1>Claude Code</h1>
      </div>
      <div className="tabs">
        {([['home', 'Home'], ['projects', 'Projects'], ['roles', 'Agents·Roles'], ['diag', '진단']] as const).map(([k, label]) => (
          <div key={k} className={`tab${tab === k ? ' active' : ''}`} onClick={() => setScreen({ name: 'claude', tab: k })}>{label}</div>
        ))}
      </div>
      {error && <div className="error">{error}</div>}
      {!scan && !error && <div className="note">읽는 중…</div>}
      {scan && tab === 'home' && (
        <>
          <div className="card" onClick={() => {}}>
            <div className="title">실행 파일 {scan.cli.found ? scan.cli.version : '없음'}</div>
            <div className="path">{scan.cli.path ?? '찾지 못함'}</div>
            <div className="sub">설치 경로와 설정 경로는 다릅니다.</div>
          </div>
          {scan.files.map((f) => (
            <div key={f.key} className="card" onClick={() => setScreen({ name: 'detail', file: f, back })}>
              <div className="title">{f.key} <Badge file={f} /></div>
              <div className="path">{f.path}</div>
            </div>
          ))}
        </>
      )}
      {scan && tab === 'projects' && (
        <>
          <input className="input" placeholder="프로젝트 경로 입력 (예: C:\work\proj)" value={projectInput} onChange={(e) => setProjectInput(e.target.value)} />
          <button className="btn" onClick={() => { if (projectInput.trim()) setProjectPaths([...projectPaths, projectInput.trim()]); setProjectInput(''); }}>추가</button>
          {scan.projects.length === 0 && <div className="note">등록된 프로젝트가 없습니다. 위에서 경로를 추가하세요.</div>}
          {scan.projects.map((p) => (
            <div key={p.input} className="card">
              <div className="title">{p.input}</div>
              <div className="sub">{!p.exists ? '경로 없음' : p.isGitWorktree ? `Git · ${p.toplevel}` : 'Git 아님'}</div>
              {p.files.map((f) => (
                <div key={f.key} className="row" onClick={() => setScreen({ name: 'detail', file: f, back })}>
                  <span>{f.key}</span><Badge file={f} />
                </div>
              ))}
            </div>
          ))}
        </>
      )}
      {scan && tab === 'roles' && (
        <>
          <div className="note">설정 범위에서 역할을 새로 만들지 않고, 기존 항목을 모아 보여줍니다.</div>
          {scan.files.filter((f) => f.kind === 'agents' || f.kind === 'skills').map((f) => (
            <div key={f.key} className="card" onClick={() => setScreen({ name: 'detail', file: f, back })}>
              <div className="title">{f.key} <Badge file={f} /></div>
              <div className="path">{f.path}</div>
            </div>
          ))}
        </>
      )}
      {scan && tab === 'diag' && (
        <div className="detail">
          <div className="row"><span>적용 여부</span><span>모름 (존재만 확인)</span></div>
          <div className="row"><span>CLI</span><span>{scan.cli.found ? '감지됨' : '없음'}</span></div>
          <div className="note">{scan.appliedNote}</div>
          <div className="note">읽기 실패·형식 오류·권한 오류는 항목 상태에서 구분합니다. 스캔과 탐색은 모델을 호출하지 않습니다.</div>
        </div>
      )}
    </div>
  );
}
