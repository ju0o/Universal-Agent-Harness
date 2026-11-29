import { useEffect, useState } from 'react';
import { loadScan, statusText, friendlyError, lineDiff, type ClaudeScan, type ScannedFile } from './api.js';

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

function DetailView({ file: f, onBack }: { file: ScannedFile; back: Screen; onBack: () => void }) {
  const [text, setText] = useState<string | null>(null);
  const [hash, setHash] = useState('');
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [preview, setPreview] = useState(false);
  const [backups, setBackups] = useState<string[]>([]);
  const [msg, setMsg] = useState('');
  const [isErr, setIsErr] = useState(false);
  const editable = f.status.exists && (f.kind === 'settings' || f.kind === 'memory');

  useEffect(() => {
    if (!editable || !window.manager) return;
    window.manager.read(f.path).then((r) => { setText(r.text); setDraft(r.text); setHash(r.hash); })
      .catch((e) => { setMsg(friendlyError(e)); setIsErr(true); });
    window.manager.backups(f.path).then(setBackups).catch(() => {});
  }, [f.path]);

  const save = async () => {
    if (!window.manager) return;
    try {
      const r = await window.manager.write(f.path, draft, hash);
      setText(draft); setHash(r.hash); setEditing(false); setPreview(false);
      setBackups(await window.manager.backups(f.path));
      setMsg('저장됨 · 백업 보관됨'); setIsErr(false);
    } catch (e) { setMsg(friendlyError(e)); setIsErr(true); }
  };

  const restore = async (b: string) => {
    if (!window.manager) return;
    try {
      await window.manager.restore(f.path, b);
      const cur = await window.manager.read(f.path);
      setText(cur.text); setDraft(cur.text); setHash(cur.hash); setEditing(false); setPreview(false);
      setMsg('복구됨 · 내용 확인됨'); setIsErr(false);
    } catch (e) { setMsg(friendlyError(e)); setIsErr(true); }
  };

  return (
    <div className="app">
      <div className="header">
        <button className="back" onClick={onBack}>← 뒤로</button>
        <h1>상세</h1>
      </div>
      <div className="detail">
        <div className="row"><span>이름</span><span>{f.key}</span></div>
        <div className="row"><span>종류</span><span>{KIND_LABEL[f.kind] ?? f.kind}</span></div>
        <div className="row"><span>범위</span><span>{f.scope === 'user' ? '사용자 전역' : f.scope === 'project' ? '프로젝트' : '설치'}</span></div>
        <div className="row"><span>상태</span><Badge file={f} /></div>
        <div className="path" style={{ marginTop: 8 }}>{f.path}</div>
        {f.note && <div className="note">{f.note}</div>}
        {!editable && <div className="note">이 항목은 여기서 바꾸지 않습니다.{f.kind === 'auth' || f.kind === 'config-sensitive' ? ' 인증·민감 파일은 존재만 확인합니다.' : ''}</div>}
        {editable && text === null && !msg && <div className="note">읽는 중…</div>}
        {editable && text !== null && !editing && (
          <>
            <pre className="path" style={{ whiteSpace: 'pre-wrap', marginTop: 8 }}>{text.slice(0, 2000)}{text.length > 2000 ? '\n…(길어서 일부만)' : ''}</pre>
            <button className="btn" onClick={() => { setEditing(true); setPreview(false); setMsg(''); }}>편집</button>
          </>
        )}
        {editable && editing && !preview && (
          <>
            <textarea className="input" style={{ minHeight: 180, marginTop: 8, fontFamily: 'Consolas, monospace' }} value={draft} onChange={(e) => setDraft(e.target.value)} />
            <button className="btn" onClick={() => setPreview(true)}>미리보기</button>
            <button className="back" style={{ marginLeft: 6 }} onClick={() => { setEditing(false); setDraft(text ?? ''); }}>취소</button>
          </>
        )}
        {editable && editing && preview && text !== null && (
          <>
            <div className="detail" style={{ marginTop: 8 }}>
              {lineDiff(text, draft).slice(0, 60).map((d, i) => (
                <div key={i} className="path" style={{ color: d.type === 'add' ? '#7ddba0' : d.type === 'del' ? '#e88' : '#9a9aa3' }}>
                  {d.type === 'add' ? '+ ' : d.type === 'del' ? '- ' : '  '}{d.text.slice(0, 120)}
                </div>
              ))}
            </div>
            <button className="btn" onClick={save}>이대로 저장 (백업 후)</button>
            <button className="back" style={{ marginLeft: 6 }} onClick={() => setPreview(false)}>돌아가기</button>
          </>
        )}
        {msg && <div className={isErr ? 'error' : 'note'}>{msg}</div>}
        {editable && backups.length > 0 && (
          <>
            <div className="note" style={{ marginTop: 12 }}>백업 ({backups.length}개) — 골라서 되돌릴 수 있습니다.</div>
            {backups.slice(-3).map((b) => (
              <div key={b} className="row"><span className="path">{b.split(/[/\\]/).pop()}</span><button className="back" onClick={() => restore(b)}>복구</button></div>
            ))}
          </>
        )}
        <div className="note">파일이 있다고 실제 AI에 적용된다는 뜻은 아닙니다.</div>
        {f.kind === 'settings' && <div className="note">Hook·권한·MCP 값은 표시되지만, 실행 효과와 다를 수 있습니다. 적용 판단은 다음 단계에서 다룹니다.</div>}
      </div>
    </div>
  );
}

export default function App() {
  const [screen, setScreen] = useState<Screen>({ name: 'select' });
  const [scan, setScan] = useState<ClaudeScan | null>(null);
  const [error, setError] = useState('');
  const [projectInput, setProjectInput] = useState('');
  const [projectPaths, setProjectPaths] = useState<string[]>([]);

  useEffect(() => {
    loadScan(projectPaths).then(setScan).catch((e) => setError(String(e).slice(0, 300)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
    return <DetailView file={screen.file} back={screen.back} onBack={() => setScreen(screen.back)} />;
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
