import { useEffect, useState } from 'react';
import { loadScan, statusText, friendlyError, lineDiff, redactSecrets, maskSecretsInText, settingHelp, parseSkillMd, FUNC_CARDS, type ClaudeScan, type ScannedFile, type FuncId, type FuncItem } from './api.js';

type Screen =
  | { name: 'select' }
  | { name: 'claude'; tab: 'home' | 'projects' | 'roles' | 'diag' }
  | { name: 'funcs'; scope: 'user' | 'project'; projectInput?: string; back: Screen }
  | { name: 'funclist'; func: FuncId; scope: 'user' | 'project'; projectInput?: string; back: Screen }
  | { name: 'detail'; file: ScannedFile; back: Screen }
  | { name: 'itemdetail'; item: FuncItem; back: Screen };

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
  // Sections (settings sub-keys) are read-only views of the parent file.
  const editable = !f.section && f.status.exists && (f.kind === 'settings' || f.kind === 'memory' || f.kind === 'skills' || f.kind === 'agents');

  useEffect(() => {
    if (!window.manager) { setMsg('앱 다리가 없습니다'); setIsErr(true); return; }
    if (f.section) {
      window.manager.read(f.path).then((r) => {
        try {
          const obj = JSON.parse(r.text);
          setText(JSON.stringify(redactSecrets(obj[f.section!]), null, 2));
        } catch { setText('(JSON 파싱 실패: 원본을 읽을 수 없음)'); }
      }).catch((e) => { setMsg(friendlyError(e)); setIsErr(true); });
      return;
    }
    if (!editable) return;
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
      await window.manager.restore(f.path, b, hash);
      const cur = await window.manager.read(f.path);
      setText(cur.text); setDraft(cur.text); setHash(cur.hash); setEditing(false); setPreview(false);
      setMsg('복구됨 · 내용 확인됨'); setIsErr(false);
    } catch (e) { setMsg(friendlyError(e)); setIsErr(true); }
  };

  return (
    <div className="app">
      <div className="header">
        <button className="back" data-testid="btn-back" onClick={onBack}>← 뒤로</button>
        <h1>상세</h1>
      </div>
      <div className="detail" data-testid="detail-pane">
        <div className="row"><span>이름</span><span>{f.key}</span></div>
        <div className="row"><span>종류</span><span>{KIND_LABEL[f.kind] ?? f.kind}</span></div>
        <div className="row"><span>범위</span><span>{f.scope === 'user' ? '사용자 전역' : f.scope === 'project' ? '프로젝트' : '설치'}</span></div>
        <div className="row"><span>상태</span><Badge file={f} /></div>
        <div className="path" style={{ marginTop: 8 }}>{f.path}{f.section ? ` · 섹션: ${f.section}` : ''}</div>
        {f.note && <div className="note">{f.note}</div>}
        {f.section && <div className="note">섹션 보기는 읽기 전용입니다. 바꾸려면 상위 파일 전체에서 편집하세요. 비밀값은 ***로 가려집니다.</div>}
        {!f.section && !editable && <div className="note">이 항목은 여기서 바꾸지 않습니다.{f.kind === 'auth' || f.kind === 'config-sensitive' ? ' 인증·민감 파일은 존재만 확인합니다.' : ''}</div>}
        {(editable || f.section) && text === null && !msg && <div className="note">읽는 중…</div>}
        {text !== null && !editing && (
          <>
            <pre className="path" data-testid="detail-content" style={{ whiteSpace: 'pre-wrap', marginTop: 8 }}>{text.slice(0, 2000)}{text.length > 2000 ? '\n…(길어서 일부만)' : ''}</pre>
            {editable && <button className="btn" data-testid="btn-edit" onClick={() => { setEditing(true); setPreview(false); setMsg(''); }}>편집</button>}
          </>
        )}
        {editable && editing && !preview && (
          <>
            <textarea className="input" data-testid="edit-area" style={{ minHeight: 180, marginTop: 8, fontFamily: 'Consolas, monospace' }} value={draft} onChange={(e) => setDraft(e.target.value)} />
            <button className="btn" data-testid="btn-preview" onClick={() => setPreview(true)}>미리보기</button>
            <button className="back" style={{ marginLeft: 6 }} onClick={() => { setEditing(false); setDraft(text ?? ''); }}>취소</button>
          </>
        )}
        {editable && editing && preview && text !== null && (
          <>
            <div className="detail" data-testid="diff-preview" style={{ marginTop: 8 }}>
              {lineDiff(text, draft).slice(0, 60).map((d, i) => (
                <div key={i} className="path" style={{ color: d.type === 'add' ? '#7ddba0' : d.type === 'del' ? '#e88' : '#9a9aa3' }}>
                  {d.type === 'add' ? '+ ' : d.type === 'del' ? '- ' : '  '}{d.text.slice(0, 120)}
                </div>
              ))}
            </div>
            <button className="btn" data-testid="btn-save" onClick={save}>이대로 저장 (백업 후)</button>
            <button className="back" style={{ marginLeft: 6 }} onClick={() => setPreview(false)}>돌아가기</button>
          </>
        )}
        {msg && <div className={isErr ? 'error' : 'note'} data-testid="detail-msg">{msg}</div>}
        {editable && backups.length > 0 && (
          <>
            <div className="note" style={{ marginTop: 12 }}>백업 ({backups.length}개) — 골라서 되돌릴 수 있습니다.</div>
            {backups.slice(-3).map((b) => (
              <div key={b} className="row"><span className="path">{b.split(/[/\\]/).pop()}</span><button className="back" data-testid="btn-restore" onClick={() => restore(b)}>복구</button></div>
            ))}
          </>
        )}
        <div className="note">파일이 있다고 실제 AI에 적용된다는 뜻은 아닙니다.</div>
        {f.kind === 'settings' && <div className="note">Hook·권한·MCP 값은 표시되지만, 실행 효과와 다를 수 있습니다. 적용 판단은 다음 단계에서 다룹니다.</div>}
      </div>
    </div>
  );
}

function FileCard({ f, back, onOpen, testid }: { f: ScannedFile; back: Screen; onOpen: (f: ScannedFile) => void; testid?: string }) {
  return (
    <div key={f.key}>
      <div className="card" data-testid={testid ?? `file-${f.key}`} onClick={() => onOpen(f)}>
        <div className="title">{f.key} <Badge file={f} /></div>
        <div className="path">{f.path}</div>
      </div>
      {(f.children ?? []).map((c) => (
        <div key={c.key} className="card" data-testid={`file-${f.key}-${c.section ?? c.key}`} style={{ marginLeft: 12 }} onClick={() => onOpen(c)}>
          <div className="title">↳ {c.section ?? c.key} <Badge file={c} /></div>
          <div className="path">{c.section ? f.path : c.path}</div>
        </div>
      ))}
    </div>
  );
}

function scopeLabel(scope: string): string {
  return scope === 'user' ? '사용자 전역' : scope === 'project' ? '프로젝트' : '설치';
}

function filesOf(scan: ClaudeScan | null, scope: 'user' | 'project', projectInput?: string): ScannedFile[] {
  if (!scan) return [];
  if (scope === 'user') return scan.files;
  return scan.projects.find((p) => p.input === projectInput)?.files ?? [];
}

function memFiles(files: ScannedFile[]): ScannedFile[] {
  return files.filter((f) => f.kind === 'memory' && f.status.exists);
}

function skillFiles(files: ScannedFile[]): ScannedFile[] {
  const out: ScannedFile[] = [];
  const walk = (fs: ScannedFile[]) => {
    for (const f of fs) {
      if (f.kind === 'skills' && f.status.exists && /\.md$/i.test(f.path) && !/\/skills$/i.test(f.path) && !f.status.error) out.push(f);
      if (f.children) walk(f.children);
    }
  };
  walk(files);
  return out;
}

function agentFiles(files: ScannedFile[]): ScannedFile[] {
  const out: ScannedFile[] = [];
  const walk = (fs: ScannedFile[]) => {
    for (const f of fs) {
      if (f.kind === 'agents' && f.status.exists && !f.status.error && !/\/agents$/i.test(f.path)) out.push(f);
      if (f.children) walk(f.children);
    }
  };
  walk(files);
  return out;
}

function settingsFiles(files: ScannedFile[]): ScannedFile[] {
  return files.filter((f) => f.kind === 'settings' && f.status.exists && f.status.readable && !f.section);
}

export function countFuncs(files: ScannedFile[]): Record<FuncId, number | null> {
  const mem = memFiles(files);
  const skills = skillFiles(files);
  const agents = agentFiles(files);
  const settings = settingsFiles(files);
  const hasChild = (k: string) => settings.some((f) => (f.children ?? []).some((c) => c.section === k));
  const memCount = mem.reduce((n, f) => n + (f.sections?.length ?? 0), 0);
  return {
    context: mem.length,
    memory: mem.length ? memCount : 0,
    skills: skills.length,
    hooks: hasChild('hooks') ? null : 0,
    roles: agents.length,
    rules: hasChild('permissions') ? null : 0,
    tools: hasChild('mcpServers') ? null : 0,
    settings: settings.length,
  };
}

async function readJson(path: string): Promise<unknown> {
  const r = await window.manager!.read(path);
  return JSON.parse(r.text);
}

async function buildFuncItems(files: ScannedFile[], func: FuncId): Promise<FuncItem[]> {
  const scopeName = (s: string) => (s === 'user' ? '사용자 전역' : '프로젝트');
  if (func === 'context') {
    return memFiles(files).filter((f) => f.status.exists).map((f, i) => ({
      id: `ctx-${i}`, title: f.scope === 'user' ? '사용자 지침' : '프로젝트 지침',
      sub: `${(f.sections?.[0]?.title ?? '내용 있음').slice(0, 60)} · ${scopeName(f.scope)}`,
      scope: f.scope, kind: 'file' as const, path: f.path,
    }));
  }
  if (func === 'memory') {
    const out: FuncItem[] = [];
    for (const f of memFiles(files).filter((f) => f.status.exists && f.status.readable)) {
      for (const s of f.sections ?? []) {
        out.push({
          id: `mem-${out.length}`, title: s.title, sub: `${s.excerpt.slice(0, 80)} · ${f.path.split(/[/\\]/).pop()} (${scopeName(f.scope)})`,
          scope: f.scope, kind: 'memory' as const, path: f.path, line: s.line,
        });
      }
    }
    return out;
  }
  if (func === 'skills') {
    return skillFiles(files).map((f, i) => ({
      id: `sk-${i}`, title: f.summary?.split(' — ')[0] || f.key, sub: `${f.summary ?? f.key} · ${scopeName(f.scope)}`,
      scope: f.scope, kind: 'skill' as const, path: f.path,
    }));
  }
  if (func === 'roles') {
    return agentFiles(files).map((f, i) => ({
      id: `ro-${i}`, title: f.key, sub: `${f.summary ?? '역할'} · ${scopeName(f.scope)}`,
      scope: f.scope, kind: 'role' as const, path: f.path,
    }));
  }
  if (func === 'hooks' || func === 'rules' || func === 'tools' || func === 'settings') {
    const out: FuncItem[] = [];
    for (const f of settingsFiles(files)) {
      let obj: Record<string, unknown>;
      try { obj = (await readJson(f.path)) as Record<string, unknown>; } catch { continue; }
      const at = scopeName(f.scope);
      if (func === 'hooks' && obj.hooks && typeof obj.hooks === 'object') {
        for (const [event, rules] of Object.entries(obj.hooks as Record<string, unknown>)) {
          for (const r of Array.isArray(rules) ? rules : []) {
            const rule = r as Record<string, unknown>;
            const hooks = Array.isArray(rule.hooks) ? (rule.hooks as Record<string, unknown>[]) : [];
            for (const h of hooks) {
              out.push({
                id: `hk-${out.length}`, title: `${event} → 실행`,
                sub: `${String(rule.matcher ?? '항상')} · ${at}`,
                scope: f.scope, kind: 'hook' as const, path: f.path,
                payload: { event, matcher: rule.matcher ?? null, command: h.command ?? null, timeout: h.timeout ?? null, scope: f.scope },
              });
            }
          }
        }
      }
      if (func === 'rules' && obj.permissions && typeof obj.permissions === 'object') {
        const perms = obj.permissions as Record<string, unknown>;
        for (const mode of ['allow', 'deny', 'ask']) {
          const list = perms[mode];
          if (Array.isArray(list)) {
            for (const rule of list.slice(0, 50)) {
              out.push({
                id: `ru-${out.length}`, title: `${mode === 'allow' ? '허용' : mode === 'deny' ? '금지' : '확인 후'}: ${String(rule).slice(0, 80)}`,
                sub: at, scope: f.scope, kind: 'rule' as const, path: f.path,
                payload: { mode, rule: String(rule) },
              });
            }
          }
        }
      }
      if (func === 'tools' && obj.mcpServers && typeof obj.mcpServers === 'object') {
        for (const [name, cfg] of Object.entries(obj.mcpServers as Record<string, unknown>)) {
          const c = (cfg ?? {}) as Record<string, unknown>;
          const how = c.command ? `${String(c.command)} ${(Array.isArray(c.args) ? c.args : []).join(' ').slice(0, 60)}` : c.url ? String(c.url) : '방식 미확인';
          out.push({
            id: `to-${out.length}`, title: name, sub: `${how} · ${at} (연결 상태는 실행 시 확인)`,
            scope: f.scope, kind: 'tool' as const, path: f.path, payload: { name, how },
          });
        }
      }
      if (func === 'settings') {
        for (const k of Object.keys(obj)) {
          if (k === 'hooks' || k === 'permissions' || k === 'mcpServers') continue;
          out.push({
            id: `st-${k}`, title: k, sub: settingHelp(k),
            scope: f.scope, kind: 'setting' as const, path: f.path, section: k,
            payload: { key: k, value: obj[k] },
          });
        }
      }
    }
    return out;
  }
  return [];
}

function emptyNote(func: FuncId): string {
  switch (func) {
    case 'tools': return '연결된 외부 도구가 없습니다. MCP 설정을 추가하면 여기에 표시됩니다.';
    case 'hooks': return '자동 실행 설정이 없습니다. hooks를 추가하면 여기에 표시됩니다.';
    case 'rules': return '정해진 원칙이 없습니다. 기본값으로 동작합니다.';
    case 'memory': return '저장된 기억이 없습니다.';
    case 'skills': return '등록된 전문 기능이 없습니다.';
    case 'roles': return '등록된 역할이 없습니다.';
    case 'context': return 'AI가 읽는 정보 파일이 없습니다.';
    default: return '표시할 항목이 없습니다.';
  }
}

function FuncsScreen({ scan, scope, projectInput, onBack, onOpen }: {
  scan: ClaudeScan | null; scope: 'user' | 'project'; projectInput?: string;
  onBack: () => void; onOpen: (f: FuncId) => void;
}) {
  const files = filesOf(scan, scope, projectInput);
  const counts = countFuncs(files);
  return (
    <div className="app">
      <div className="header">
        <button className="back" data-testid="btn-back" onClick={onBack}>← 뒤로</button>
        <h1>{scope === 'user' ? '내 Home' : projectInput}</h1>
      </div>
      {FUNC_CARDS.map((c) => (
        <div key={c.id} className="card" data-testid={`func-${c.id}`} onClick={() => onOpen(c.id)}>
          <div className="title">{c.icon} {c.title} <span className="badge">{counts[c.id] === null ? '있음' : counts[c.id] === 0 ? '없음' : `${counts[c.id]}개`}</span></div>
          <div className="sub">{c.desc}</div>
        </div>
      ))}
      <div className="note">숫자는 발견된 실제 항목 수입니다. 없으면 빈 상태로 표시하고, 작동하는 것처럼 꾸미지 않습니다.</div>
    </div>
  );
}

function FuncListScreen({ scan, func, scope, projectInput, onBack, onOpenFile, onOpenItem }: {
  scan: ClaudeScan | null; func: FuncId; scope: 'user' | 'project'; projectInput?: string;
  onBack: () => void; onOpenFile: (f: ScannedFile) => void; onOpenItem: (i: FuncItem) => void;
}) {
  const [items, setItems] = useState<FuncItem[] | null>(null);
  const [msg, setMsg] = useState('');
  const files = filesOf(scan, scope, projectInput);
  const card = FUNC_CARDS.find((c) => c.id === func)!;

  useEffect(() => {
    if (!window.manager) { setMsg('앱 다리가 없습니다'); return; }
    buildFuncItems(filesOf(scan, scope, projectInput), func).then(setItems).catch((e) => setMsg(String(e).slice(0, 200)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [func, scope, projectInput, scan?.at]);

  return (
    <div className="app">
      <div className="header">
        <button className="back" data-testid="btn-back" onClick={onBack}>← 뒤로</button>
        <h1>{card.icon} {card.title}</h1>
      </div>
      <div className="note">{card.desc} · {scope === 'user' ? '사용자 전역' : '프로젝트'}</div>
      {msg && <div className="error">{msg}</div>}
      {items === null && !msg && <div className="note">읽는 중…</div>}
      {items !== null && items.length === 0 && <div className="note">{emptyNote(func)}</div>}
      {(items ?? []).map((it) => (
        <div key={it.id} className="card" data-testid={`funcitem-${it.id}`} onClick={() => onOpenItem(it)}>
          <div className="title">{it.title}</div>
          <div className="sub">{it.sub}</div>
        </div>
      ))}
      {func === 'settings' && <RawFileRow files={files} onOpenFile={onOpenFile} />}
    </div>
  );
}

function RawFileRow({ files, onOpenFile }: { files: ScannedFile[]; onOpenFile: (f: ScannedFile) => void }) {
  const raws = files.filter((f) => f.kind === 'settings' && f.status.exists && !f.section);
  if (!raws.length) return null;
  return (
    <>
      <div className="note" style={{ marginTop: 12 }}>원본 파일 (개발자용)</div>
      {raws.map((f) => (
        <div key={f.path} className="card" data-testid="funcitem-raw" onClick={() => onOpenFile(f)}>
          <div className="title">원본 파일 전체 보기</div>
          <div className="path">{f.path}</div>
        </div>
      ))}
    </>
  );
}

function ItemDetailView({ item, onBack, goFile }: { item: FuncItem; onBack: () => void; goFile: (f: ScannedFile) => void }) {
  const [extra, setExtra] = useState<string | null>(null);
  const [rawHead, setRawHead] = useState<string | null>(null);
  useEffect(() => {
    if ((item.kind === 'skill' || item.kind === 'role') && window.manager) {
      window.manager.read(item.path).then((r) => {
        setRawHead(r.text.split('\n').slice(0, 6).join('\n'));
        if (item.kind === 'skill') {
          const p = parseSkillMd(r.text);
          setExtra([p.description ? `설명: ${p.description}` : null, p.method ? `방법: ${p.method}` : null].filter(Boolean).join('\n') || null);
        } else {
          setExtra(r.text.split('\n').slice(0, 8).join('\n'));
        }
      }).catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.path]);
  const openParent = () => goFile({ key: item.path.split(/[/\\]/).pop() ?? '', path: item.path, scope: item.scope as 'user' | 'project', kind: item.kind === 'hook' || item.kind === 'rule' || item.kind === 'tool' || item.kind === 'setting' ? 'settings' : item.kind === 'skill' ? 'skills' : item.kind === 'role' ? 'agents' : 'memory', status: { exists: true, size: 0, readable: true } });
  return (
    <div className="app">
      <div className="header">
        <button className="back" data-testid="btn-back" onClick={onBack}>← 뒤로</button>
        <h1>{item.title.slice(0, 24)}</h1>
      </div>
      <div className="detail" data-testid="item-detail">
        <HookRuleToolBody item={item} extra={extra} raw={rawHead} />
        {item.kind === 'memory' && <div className="note">저장 위치: <span className="path">{item.path}{item.line ? `:${item.line}` : ''}</span></div>}
        {(item.kind === 'hook' || item.kind === 'rule' || item.kind === 'tool' || item.kind === 'setting') && (
          <button className="btn" data-testid="btn-open-parent" onClick={openParent}>원본 파일에서 보기·편집</button>
        )}
        {(item.kind === 'file' || item.kind === 'skill' || item.kind === 'role' || item.kind === 'memory') && item.path && (
          <button className="btn" data-testid="btn-open-parent" onClick={openParent}>원본 파일 보기·편집</button>
        )}
        <div className="note">파일 경로와 JSON 키는 내부 정보다. 의미와 적용 범위를 먼저 보고, 원본은 필요할 때만 연다.</div>
      </div>
    </div>
  );
}

function HookRuleToolBody({ item, extra, raw }: { item: FuncItem; extra: string | null; raw: string | null }) {
  if (item.kind === 'hook') {
    const p = (item.payload ?? {}) as Record<string, unknown>;
    return (
      <>
        <div className="row"><span>언제 실행</span><span>{String(p.event ?? '-')} {p.matcher ? `· ${String(p.matcher)}` : '· 항상'}</span></div>
        <div className="row"><span>무엇을 실행</span><span className="path">{maskSecretsInText(String(p.command ?? '-')).slice(0, 160)}</span></div>
        {p.timeout !== undefined && p.timeout !== null && <div className="row"><span>제한 시간</span><span>{String(p.timeout)}초</span></div>}
        <div className="row"><span>현재 상태</span><span>설정됨 (실행은 해당 상황에서)</span></div>
        <div className="row"><span>적용 범위</span><span>{item.scope === 'user' ? '사용자 전역' : '프로젝트'}</span></div>
        <div className="note">등록된 것만 보여줍니다. 실행 효과와 실제 동작은 실행 시점에 판단합니다.</div>
      </>
    );
  }
  if (item.kind === 'rule') {
    const p = (item.payload ?? {}) as Record<string, unknown>;
    return (
      <>
        <div className="row"><span>원칙</span><span>{String(p.rule ?? '')}</span></div>
        <div className="row"><span>종류</span><span>{p.mode === 'allow' ? '허용' : p.mode === 'deny' ? '금지' : '확인 후'}</span></div>
        <div className="row"><span>적용 범위</span><span>{item.scope === 'user' ? '사용자 전역' : '프로젝트'}</span></div>
      </>
    );
  }
  if (item.kind === 'tool') {
    const p = (item.payload ?? {}) as Record<string, unknown>;
    return (
      <>
        <div className="row"><span>도구</span><span>{String(p.name ?? '')}</span></div>
        <div className="row"><span>연결 방식</span><span className="path">{maskSecretsInText(String(p.how ?? '')).slice(0, 160)}</span></div>
        <div className="row"><span>연결 상태</span><span>설정됨 (연결 확인은 실행 시)</span></div>
      </>
    );
  }
  if (item.kind === 'setting') {
    const p = (item.payload ?? {}) as Record<string, unknown>;
    return (
      <>
        <div className="row"><span>항목</span><span>{String(p.key ?? '')}</span></div>
        <div className="row"><span>의미</span><span>{settingHelp(String(p.key ?? ''))}</span></div>
        <div className="row"><span>현재 값</span></div>
        <pre className="path" style={{ whiteSpace: 'pre-wrap' }}>{JSON.stringify(redactSecrets(p.value), null, 2).slice(0, 800)}</pre>
      </>
    );
  }
  if (item.kind === 'memory') {
    return (
      <>
        <div className="row"><span>제목</span><span>{item.title}</span></div>
        <div className="row"><span>핵심 내용</span></div>
        <pre className="path" style={{ whiteSpace: 'pre-wrap' }}>{item.sub.split(' · ')[0].slice(0, 400)}</pre>
      </>
    );
  }
  return (
    <>
      <div className="row"><span>이름</span><span>{item.title}</span></div>
      <div className="sub">{item.sub}</div>
      {(extra ?? raw) && <pre className="path" data-testid="skill-method" style={{ whiteSpace: 'pre-wrap', marginTop: 8 }}>{(extra ?? raw ?? '').slice(0, 800)}</pre>}
    </>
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
        <div className="card" data-testid="ai-claude" onClick={() => setScreen({ name: 'claude', tab: 'home' })}>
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

  if (screen.name === 'funcs') {
    return <FuncsScreen scan={scan} scope={screen.scope} projectInput={screen.projectInput} onBack={() => setScreen(screen.back)} onOpen={(func) => setScreen({ name: 'funclist', func, scope: screen.scope, projectInput: screen.projectInput, back: screen })} />;
  }

  if (screen.name === 'funclist') {
    return <FuncListScreen scan={scan} func={screen.func} scope={screen.scope} projectInput={screen.projectInput} onBack={() => setScreen(screen.back)} onOpenFile={(f) => setScreen({ name: 'detail', file: f, back: screen })} onOpenItem={(item) => setScreen({ name: 'itemdetail', item, back: screen })} />;
  }

  if (screen.name === 'itemdetail') {
    return <ItemDetailView item={screen.item} onBack={() => setScreen(screen.back)} goFile={(f) => setScreen({ name: 'detail', file: f, back: screen })} />;
  }

  const tab = screen.tab;
  const back = screen;
  const open = (f: ScannedFile) => setScreen({ name: 'detail', file: f, back });
  return (
    <div className="app">
      <div className="header">
        <button className="back" data-testid="btn-back-ai" onClick={() => setScreen({ name: 'select' })}>← AI</button>
        <h1>Claude Code</h1>
      </div>
      <div className="tabs">
        {([['home', 'Home'], ['projects', 'Projects'], ['roles', 'Agents·Roles'], ['diag', '진단']] as const).map(([k, label]) => (
          <div key={k} className={`tab${tab === k ? ' active' : ''}`} data-testid={`tab-${k}`} onClick={() => setScreen({ name: 'claude', tab: k })}>{label}</div>
        ))}
      </div>
      {error && <div className="error">{error}</div>}
      {!scan && !error && <div className="note">읽는 중…</div>}
      {scan && tab === 'home' && (
        <>
          <div className="card">
            <div className="title" data-testid="cli-status">실행 파일 {scan.cli.found ? scan.cli.version : '없음'}</div>
            <div className="path">{scan.cli.path ?? '찾지 못함'}</div>
            <div className="sub">설치 경로와 설정 경로는 다릅니다.</div>
          </div>
          <button className="btn" data-testid="btn-user-funcs" style={{ width: '100%', marginBottom: 8 }} onClick={() => setScreen({ name: 'funcs', scope: 'user', back })}>내 Home 기능 살펴보기 →</button>
          <div className="note">파일 목록이 아닌 기능별로 봅니다. 적용 여부는 다음 단계에서 판단합니다.</div>
        </>
      )}
      {scan && tab === 'projects' && (
        <>
          <input className="input" data-testid="project-input" placeholder="프로젝트 경로 입력 (예: C:\work\proj)" value={projectInput} onChange={(e) => setProjectInput(e.target.value)} />
          <button className="btn" data-testid="btn-add-project" onClick={() => { if (projectInput.trim()) setProjectPaths([...projectPaths, projectInput.trim()]); setProjectInput(''); }}>추가</button>
          {scan.projects.length === 0 && <div className="note">등록된 프로젝트가 없습니다. 위에서 경로를 추가하세요.</div>}
          {scan.projects.map((p) => (
            <div key={p.input} className="card" data-testid={`project-${p.input}`} onClick={() => setScreen({ name: 'funcs', scope: 'project', projectInput: p.input, back })}>
              <div className="title">{p.input}</div>
              <div className="sub">{!p.exists ? '경로 없음' : p.isGitWorktree ? `Git · ${p.toplevel}` : 'Git 아님'} · 눌러서 기능 보기</div>
            </div>
          ))}
        </>
      )}
      {scan && tab === 'roles' && (
        <>
          <div className="note">설정 범위에서 역할을 새로 만들지 않고, 기존 항목을 모아 보여줍니다.</div>
          {scan.files.filter((f) => f.kind === 'agents' || f.kind === 'skills').map((f) => <FileCard key={f.key} f={f} back={back} onOpen={open} />)}
        </>
      )}
      {scan && tab === 'diag' && (
        <div className="detail" data-testid="diag-pane">
          <div className="row"><span>적용 여부</span><span>모름 (존재만 확인)</span></div>
          <div className="row"><span>CLI</span><span>{scan.cli.found ? '감지됨' : '없음'}</span></div>
          <div className="note">{scan.appliedNote}</div>
          <div className="note">읽기 실패·형식 오류·권한 오류는 항목 상태에서 구분합니다. 스캔과 탐색은 모델을 호출하지 않습니다.</div>
        </div>
      )}
    </div>
  );
}
