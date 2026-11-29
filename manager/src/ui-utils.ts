// Pure UI helpers (DOM-free). Tested here; the renderer re-exports them.
export interface FileStatusLike {
  exists: boolean;
  size?: number;
  readable?: boolean;
  parse?: string;
  error?: string;
}

export function statusText(s: FileStatusLike): string {
  if (!s.exists) return '없음';
  if (s.readable === false) return s.error === 'auth-not-read' || s.error === 'sensitive-not-read' ? '있음 · 읽지 않음' : '있음 · 읽기 불가';
  if (s.parse === 'json-error') return '있음 · 형식 오류';
  if (s.parse === 'json-ok') return '있음 · 정상';
  return '있음';
}

export interface DiffLine { type: 'same' | 'add' | 'del'; text: string }

/** Ordered line diff: common prefix/suffix trimmed, middle shown as del+add. */
export function lineDiff(before: string, after: string): DiffLine[] {
  const b = before.split('\n');
  const a = after.split('\n');
  if (b.length > 2000 || a.length > 2000) {
    return [{ type: 'same', text: `(큰 파일: 변경 전 ${b.length}줄 → 변경 후 ${a.length}줄, 미리보기 생략)` }];
  }
  let p = 0;
  while (p < b.length && p < a.length && b[p] === a[p]) p++;
  let s = 0;
  while (s < b.length - p && s < a.length - p && b[b.length - 1 - s] === a[a.length - 1 - s]) s++;
  const out: DiffLine[] = [];
  if (p > 0) out.push({ type: 'same', text: `… 앞 ${p}줄 동일` });
  const del = b.slice(p, b.length - s);
  const add = a.slice(p, a.length - s);
  const shown = 200;
  del.slice(0, shown).forEach((text) => out.push({ type: 'del', text }));
  add.slice(0, shown).forEach((text) => out.push({ type: 'add', text }));
  if (del.length > shown || add.length > shown) out.push({ type: 'same', text: `… 삭제 ${del.length}줄 · 추가 ${add.length}줄 중 일부만 표시` });
  if (s > 0) out.push({ type: 'same', text: `… 뒤 ${s}줄 동일` });
  if (out.length === 0) out.push({ type: 'same', text: '(변경 없음)' });
  return out;
}

const SECRET_KEY = /(^|[_-])(token|secret|password|passwd|api[_-]?key|auth[_-]?token|bearer|credential|private[_-]?key|oauth[_-]?token|session[_-]?key|access[_-]?key)([_-]|$)/i;

/** Recursively masks secret-looking values for DISPLAY. Storage round-trips the original. */
export function redactSecrets(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactSecrets);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = SECRET_KEY.test(k) ? '***' : redactSecrets(v);
    return out;
  }
  return value;
}

/** Masks token-like fragments inside free text (hook commands etc.). */
export function maskSecretsInText(s: string): string {
  return String(s)
    .replace(/[A-Za-z0-9-_]{20,}/g, (m) => (/^(sk-|ghp_|xox[bpas]-|ya29\.|glpat-|TOKEN)/i.test(m) || /token|secret|key|bearer|password/i.test(m) ? m.slice(0, 4) + '***' : m))
    .replace(/((?:token|secret|password|passwd|api[_-]?key|bearer)[\s"':=]+)([^\s"',}]+)/gi, '$1***');
}

/** Generic YAML-ish frontmatter reader for agent/skill files. Never executes anything. */
export function parseAgentFrontmatter(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return out;
  for (const line of m[1].split(/\r?\n/)) {
    const kv = line.match(/^([A-Za-z][A-Za-z0-9_-]*)\s*:\s*(.+)$/);
    if (kv) out[kv[1]] = kv[2].trim().slice(0, 300);
  }
  return out;
}

/** SKILL.md frontmatter (name/description) + first body lines. Never executes. */
export function parseSkillMd(text: string): { name?: string; description?: string; method?: string; model?: string; tools?: string; whenToUse?: string } {
  const out: { name?: string; description?: string; method?: string; model?: string; tools?: string; whenToUse?: string } = {};
  const fm = parseAgentFrontmatter(text);
  // YAML folded/literal block scalars (">-", ">", "|", "|-") continue on indented lines.
  const fold = (v: string | undefined, body: string[]): string | undefined => {
    if (!v) return undefined;
    if (/^[>|][-+]?$/.test(v)) {
      const joined = body.filter((l) => /^\s/.test(l)).join(' ').trim();
      return joined ? joined.slice(0, 300) : undefined;
    }
    return v;
  };
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  const rest = (m ? text.slice(m[0].length) : text).split('\n');
  if (fm.name) out.name = fm.name;
  if (fm.description) out.description = fold(fm.description, rest) ?? fm.description;
  if (fm.model) out.model = fm.model;
  if (fm.tools) out.tools = fm.tools;
  if (fm.when_to_use) out.whenToUse = fold(fm.when_to_use, rest) ?? fm.when_to_use;
  const body = rest.map((l) => l.trim()).filter((l) => l && !l.startsWith('#') && !l.startsWith('>'));
  if (body.length) out.method = body.slice(0, 3).join(' ').slice(0, 300);
  return out;
}

/** Split markdown into heading sections (title + excerpt). For memory browsing. */
export function mdSections(text: string, cap = 20): { title: string; excerpt: string; line: number }[] {
  const lines = text.split(/\r?\n/);
  const out: { title: string; excerpt: string; line: number }[] = [];
  let cur: { title: string; start: number } | null = null;
  const push = (end: number) => {
    if (!cur) return;
    const body = lines.slice(cur.start + 1, end).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
    out.push({ title: cur.title, excerpt: body.slice(0, 3).join(' ').slice(0, 300), line: cur.start + 1 });
  };
  lines.forEach((l, i) => {
    const h = l.match(/^#{1,3}\s+(.+)$/);
    if (h) {
      if (cur) push(i);
      if (out.length >= cap) { cur = null; return; }
      cur = { title: h[1].trim().slice(0, 160), start: i };
    }
  });
  if (cur) push(lines.length);
  if (!out.length) {
    const body = lines.map((l) => l.trim()).filter(Boolean);
    if (body.length) out.push({ title: '(제목 없음)', excerpt: body.slice(0, 3).join(' ').slice(0, 300), line: 1 });
  }
  return out;
}

export type FuncId = 'context' | 'memory' | 'skills' | 'hooks' | 'roles' | 'rules' | 'tools' | 'settings';

export interface FuncItem {
  id: string;
  title: string;
  sub: string;
  scope: string;
  /** kind for icons/routing */
  kind: 'file' | 'section' | 'hook' | 'rule' | 'tool' | 'setting' | 'memory' | 'skill' | 'role';
  /** source file for detail/edit */
  path: string;
  /** settings section key, when kind is section-ish */
  section?: string;
  /** memory section line, when kind is memory */
  line?: number;
  payload?: unknown;
}

export interface FuncCard {
  id: FuncId;
  icon: string;
  title: string;
  desc: string;
  /** null = 섹션은 있으나 항목 수는 목록에서 확인 */
  count: number | null;
  emptyNote: string;
}

export const FUNC_CARDS: { id: FuncId; icon: string; title: string; desc: string }[] = [
  { id: 'context', icon: '📚', title: 'Context', desc: 'AI가 알고 있는 정보' },
  { id: 'memory', icon: '🧠', title: 'Memory', desc: '기억과 경험' },
  { id: 'skills', icon: '🛠️', title: 'Skills', desc: '전문 업무 능력' },
  { id: 'hooks', icon: '⚡', title: 'Hooks', desc: '자동으로 하는 일' },
  { id: 'roles', icon: '🎭', title: 'Roles', desc: '역할별 업무 방식' },
  { id: 'rules', icon: '📏', title: 'Rules', desc: '지켜야 하는 원칙' },
  { id: 'tools', icon: '🔌', title: 'Tools', desc: '연결된 외부 도구' },
  { id: 'settings', icon: '⚙️', title: 'Settings', desc: '기본 환경 설정' },
];

export const SETTING_HELP: Record<string, string> = {
  model: 'AI 모델 — 어떤 AI가 일하는지 정합니다.',
  permissions: '도구 권한 — AI가 쓸 수 있는 도구와 금지된 일을 정합니다.',
  hooks: '자동 실행 — 특정 상황에서 AI가 자동으로 실행하는 명령입니다.',
  mcpServers: '외부 도구 연결 — AI가 쓸 수 있는 외부 프로그램 목록입니다.',
  statusLine: '상태 표시줄 — 화면 아래에 보이는 한 줄 정보입니다.',
  enabledPlugins: '켜진 플러그인 — 추가로 켠 기능 모음입니다.',
  spinnerTips: '대기 문구 — AI가 일하는 동안 보이는 안내 문구입니다.',
  autoUpdates: '자동 업데이트 — 새 버전 확인 방식입니다.',
  verbose: '자세한 출력 — 실행 과정을 얼마나 자세히 보여줄지 정합니다.',
  theme: '화면 테마 — 밝게/어둡게 보이기 설정입니다.',
};

export function settingHelp(key: string): string {
  return SETTING_HELP[key] ?? '고급 설정 — 바꾸기 전에 원본 보기로 확인하세요.';
}

/** Merge helpers for item-level settings editing (unknown fields preserved). */
export function setJsonKey(text: string, key: string, value: unknown): string {
  const obj = JSON.parse(text) as Record<string, unknown>;
  obj[key] = value;
  return JSON.stringify(obj, null, 2) + '\n';
}

export function addPermissionRule(text: string, mode: 'allow' | 'deny' | 'ask', rule: string): string {
  const obj = JSON.parse(text) as Record<string, unknown>;
  const perms = (obj.permissions && typeof obj.permissions === 'object' ? obj.permissions : {}) as Record<string, unknown>;
  const list = Array.isArray(perms[mode]) ? [...(perms[mode] as unknown[])] : [];
  if (!list.includes(rule)) list.push(rule);
  obj.permissions = { ...perms, [mode]: list };
  return JSON.stringify(obj, null, 2) + '\n';
}

export function removePermissionRule(text: string, mode: 'allow' | 'deny' | 'ask', rule: string): string {
  const obj = JSON.parse(text) as Record<string, unknown>;
  const perms = (obj.permissions && typeof obj.permissions === 'object' ? obj.permissions : {}) as Record<string, unknown>;
  const list = Array.isArray(perms[mode]) ? (perms[mode] as unknown[]).filter((r) => r !== rule) : [];
  obj.permissions = { ...perms, [mode]: list };
  return JSON.stringify(obj, null, 2) + '\n';
}
