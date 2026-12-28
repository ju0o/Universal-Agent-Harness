// Pure UI helpers (DOM-free). Tested here; the renderer re-exports them.
export interface FileStatusLike {
  exists: boolean;
  size?: number;
  readable?: boolean;
  parse?: string;
  error?: string;
}

export function statusText(s: FileStatusLike): string {
  if (!s.exists) return s.error === 'permission-denied' ? '확인 불가 · 권한 부족' : s.error === 'snapshot-limit' ? '확인 불가 · 읽기 제한' : '없음';
  if (s.error === 'snapshot-limit' || s.error === 'too-large') return '있음 · 읽기 제한';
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

/** Strip // and block comments outside strings (JSONC support files). */
export function stripJsonComments(text: string): string {
  let out = '';
  let i = 0;
  let inStr = false;
  let strCh = '';
  while (i < text.length) {
    const c = text[i];
    const n = text[i + 1];
    if (inStr) {
      out += c;
      if (c === '\\') { out += n ?? ''; i += 2; continue; }
      if (c === strCh) inStr = false;
      i++;
      continue;
    }
    if (c === '"' || c === "'") { inStr = true; strCh = c; out += c; i++; continue; }
    if (c === '/' && n === '/') { while (i < text.length && text[i] !== '\n') i++; continue; }
    if (c === '/' && n === '*') {
      i += 2;
      while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i++;
      i += 2;
      continue;
    }
    out += c;
    i++;
  }
  return out;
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

/** Toggle the official no-auto-invocation frontmatter field supported by Claude Code and OpenCode. */
export function setSkillInvocationDisabled(text: string, disabled: boolean): string | null {
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!match) return null;
  const lines = match[1].split(/\r?\n/);
  const index = lines.findIndex((line) => /^\s*disable-model-invocation\s*:/i.test(line));
  if (index >= 0) lines[index] = `disable-model-invocation: ${disabled ? 'true' : 'false'}`;
  else lines.push(`disable-model-invocation: ${disabled ? 'true' : 'false'}`);
  return `---\n${lines.join('\n')}\n---${text.slice(match[0].length)}`;
}

export interface ClaudeCommandHook {
  event: string;
  matcher: string;
  command: string;
  timeout?: number;
  source?: { event: string; ruleIndex: number; hookIndex: number };
}

export interface ClaudeMcpServerInput {
  name: string;
  transport: 'stdio' | 'http' | 'sse';
  command?: string;
  args?: string[];
  url?: string;
}

export interface OpenCodeMcpServerInput {
  name: string;
  transport: 'local' | 'remote';
  command?: string[];
  url?: string;
  disabled?: boolean;
}

/** Update one OpenCode mcp.servers entry in strict JSON, preserving unrelated config. */
export function updateOpenCodeMcp(text: string, input: OpenCodeMcpServerInput | null, sourceName?: string): string {
  const root = JSON.parse(text || '{}') as Record<string, unknown>;
  const mcp = root.mcp && typeof root.mcp === 'object' && !Array.isArray(root.mcp) ? { ...(root.mcp as Record<string, unknown>) } : {};
  const current = mcp.servers && typeof mcp.servers === 'object' && !Array.isArray(mcp.servers) ? { ...(mcp.servers as Record<string, unknown>) } : {};
  const source = sourceName && current[sourceName] && typeof current[sourceName] === 'object' ? current[sourceName] as Record<string, unknown> : null;
  if (input && input.name !== sourceName && Object.hasOwn(current, input.name)) throw new Error('mcp-name-exists');
  if (sourceName) delete current[sourceName];
  if (input) {
    if (!/^[a-z0-9][a-z0-9._-]{0,63}$/i.test(input.name)) throw new Error('mcp-name-invalid');
    const oldTransport = source?.type === 'local' ? 'local' : source?.type === 'remote' ? 'remote' : '';
    const previous = input.name === sourceName && oldTransport === input.transport
      ? source ?? {}
      : current[input.name] && typeof current[input.name] === 'object' ? current[input.name] as Record<string, unknown> : {};
    const next: Record<string, unknown> = { ...previous, type: input.transport, disabled: input.disabled === true };
    if (input.transport === 'local') {
      if (!input.command?.length || input.command.some((part) => typeof part !== 'string' || !part.trim())) throw new Error('mcp-command-required');
      delete next.url; delete next.headers; delete next.oauth;
      next.command = input.command;
    } else {
      if (!input.url || !/^https?:\/\//i.test(input.url.trim())) throw new Error('mcp-http-url-required');
      delete next.command; delete next.environment; delete next.cwd;
      next.url = input.url.trim();
    }
    current[input.name] = next;
  }
  if (Object.keys(current).length) mcp.servers = current; else delete mcp.servers;
  if (Object.keys(mcp).length) root.mcp = mcp; else delete root.mcp;
  return JSON.stringify(root, null, 2) + '\n';
}

/** Serialize the required fields for an official Codex custom agent TOML file. */
export function codexAgentToml(name: string, description: string, developerInstructions: string): string {
  const cleanName = name.trim();
  const cleanDescription = description.trim();
  const cleanInstructions = developerInstructions.trim();
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(cleanName)) throw new Error('agent-name-invalid');
  if (!cleanDescription) throw new Error('agent-description-required');
  if (!cleanInstructions) throw new Error('agent-instructions-required');
  return `name = ${JSON.stringify(cleanName)}\ndescription = ${JSON.stringify(cleanDescription)}\ndeveloper_instructions = ${JSON.stringify(cleanInstructions)}\n`;
}

/** Update one project .mcp.json server while preserving every other server and top-level key. */
export function updateClaudeProjectMcp(text: string, input: ClaudeMcpServerInput | null, sourceName?: string): string {
  const root = JSON.parse(text) as Record<string, unknown>;
  const servers = root.mcpServers && typeof root.mcpServers === 'object' && !Array.isArray(root.mcpServers)
    ? { ...(root.mcpServers as Record<string, unknown>) } : {};
  const sourceConfig = sourceName && servers[sourceName] && typeof servers[sourceName] === 'object' ? servers[sourceName] as Record<string, unknown> : null;
  if (input && input.name !== sourceName && Object.hasOwn(servers, input.name)) throw new Error('mcp-name-exists');
  if (sourceName) delete servers[sourceName];
  if (input) {
    if (!/^[a-z0-9][a-z0-9._-]{0,63}$/i.test(input.name)) throw new Error('mcp-name-invalid');
    const oldTransport = sourceConfig ? (typeof sourceConfig.command === 'string' ? 'stdio' : String(sourceConfig.type ?? 'http')) : '';
    const previous = input.name === sourceName && oldTransport === input.transport
      ? sourceConfig ?? {}
      : servers[input.name] && typeof servers[input.name] === 'object' ? servers[input.name] as Record<string, unknown> : {};
    const next = { ...previous };
    if (input.transport === 'stdio') {
      delete next.type; delete next.url; delete next.headers;
      if (!input.command?.trim()) throw new Error('mcp-command-required');
      next.command = input.command.trim();
      if (input.args) next.args = input.args;
    } else {
      delete next.command; delete next.args; delete next.env;
      if (!input.url || !/^https?:\/\//i.test(input.url)) throw new Error('mcp-http-url-required');
      next.type = input.transport;
      next.url = input.url.trim();
    }
    servers[input.name] = next;
  }
  if (Object.keys(servers).length) root.mcpServers = servers;
  else delete root.mcpServers;
  return JSON.stringify(root, null, 2) + '\n';
}

/** Add/update/remove one Claude command hook while leaving other settings and hooks intact. */
export function updateClaudeCommandHook(text: string, value: ClaudeCommandHook | null, source?: ClaudeCommandHook['source']): string {
  const root = JSON.parse(text) as Record<string, unknown>;
  const hooks = root.hooks && typeof root.hooks === 'object' && !Array.isArray(root.hooks)
    ? { ...(root.hooks as Record<string, unknown>) }
    : {};
  const ref = source ?? value?.source;
  if (ref) {
    const rules = Array.isArray(hooks[ref.event]) ? [...hooks[ref.event] as unknown[]] : [];
    const rule = rules[ref.ruleIndex];
    if (rule && typeof rule === 'object') {
      const group = { ...(rule as Record<string, unknown>) };
      const commands = Array.isArray(group.hooks) ? [...group.hooks as unknown[]] : [];
      commands.splice(ref.hookIndex, 1);
      if (commands.length) { group.hooks = commands; rules[ref.ruleIndex] = group; }
      else rules.splice(ref.ruleIndex, 1);
    }
    if (rules.length) hooks[ref.event] = rules; else delete hooks[ref.event];
  }
  if (value) {
    const rules = Array.isArray(hooks[value.event]) ? [...hooks[value.event] as unknown[]] : [];
    const groupIndex = rules.findIndex((rule) => rule && typeof rule === 'object'
      && String((rule as Record<string, unknown>).matcher ?? '') === value.matcher);
    const command = { type: 'command', command: value.command, ...(value.timeout ? { timeout: value.timeout } : {}) };
    if (groupIndex >= 0) {
      const group = { ...(rules[groupIndex] as Record<string, unknown>) };
      group.hooks = [...(Array.isArray(group.hooks) ? group.hooks : []), command];
      rules[groupIndex] = group;
    } else rules.push({ ...(value.matcher ? { matcher: value.matcher } : {}), hooks: [command] });
    hooks[value.event] = rules;
  }
  if (Object.keys(hooks).length) root.hooks = hooks;
  else delete root.hooks;
  return JSON.stringify(root, null, 2) + '\n';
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

export const FUNC_CARDS: { id: FuncId; title: string; desc: string }[] = [
  { id: 'context', title: '지침·맥락', desc: '에이전트가 따르는 지침과 배경 정보' },
  { id: 'memory', title: '기억·작업 지식', desc: '대화와 작업에서 남는 기억' },
  { id: 'skills', title: '스킬', desc: '반복 작업을 위한 전문 기능' },
  { id: 'hooks', title: '자동 실행 규칙', desc: '특정 상황에 자동으로 실행되는 규칙' },
  { id: 'roles', title: '에이전트 역할', desc: '역할별 동작 방식과 담당 범위' },
  { id: 'rules', title: '작업 규칙', desc: '허용/제한 등 지켜야 할 규칙' },
  { id: 'tools', title: '연결된 도구', desc: 'MCP 같은 외부 도구 연결' },
  { id: 'settings', title: '환경 설정', desc: '모델·권한·기본 동작 설정' },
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

export interface ScopeLayer {
  scope: 'managed' | 'user' | 'project' | 'local';
  exists: boolean;
  jsonOk: boolean;
  values: Record<string, unknown> | null;
}

export interface ScopeRow {
  key: string;
  perLayer: { scope: string; present: boolean; value?: unknown }[];
  effective: unknown;
  effectiveFrom: string;
  conflict: boolean;
  note: string;
}

const PRECEDENCE: ScopeLayer['scope'][] = ['managed', 'local', 'project', 'user'];
const WHOLE_VALUE_KEYS = new Set(['fallbackModel', 'modelPicker', 'availableModels', 'modelSettings']);

/**
 * Official precedence (managed > local > project > user; command line and
 * env are out of file scope and noted separately). Lists under permissions.*
 * merge; whole-value keys take the highest present value.
 */
export function analyzeSettings(layers: ScopeLayer[]): ScopeRow[] {
  const keys = new Set<string>();
  for (const l of layers) if (l.values) for (const k of Object.keys(l.values)) keys.add(k);
  const rows: ScopeRow[] = [];
  for (const key of [...keys].sort()) {
    if (key === 'permissions') {
      const perms = (layers.map((l) => l.values?.permissions).filter(Boolean) as Record<string, unknown>[]);
      for (const mode of ['allow', 'deny', 'ask']) {
        const merged: unknown[] = [];
        const sources: string[] = [];
        for (const l of layers) {
          const arr = (l.values?.permissions as Record<string, unknown> | undefined)?.[mode];
          if (Array.isArray(arr) && arr.length) { merged.push(...arr); sources.push(l.scope); }
        }
        rows.push({
          key: `permissions.${mode}`, perLayer: layers.map((l) => ({ scope: l.scope, present: Array.isArray((l.values?.permissions as Record<string, unknown> | undefined)?.[mode]) && ((l.values!.permissions as Record<string, unknown>)[mode] as unknown[]).length > 0 })),
          effective: merged, effectiveFrom: sources.length ? `병합(${sources.join('+')})` : '없음', conflict: false,
          note: mode === 'allow' ? '프로젝트 allow는 신뢰 후 적용, deny/ask는 즉시 적용' : mode === 'deny' ? 'deny는 즉시 적용' : 'ask는 즉시 적용',
        });
      }
      const dmLayers = layers.filter((l) => (l.values?.permissions as Record<string, unknown> | undefined)?.defaultMode !== undefined);
      if (dmLayers.length) {
        const uniq = [...new Set(dmLayers.map((l) => JSON.stringify((l.values!.permissions as Record<string, unknown>).defaultMode)))];
        const winner = [...PRECEDENCE].map((s) => dmLayers.find((l) => l.scope === s)).find(Boolean)!;
        rows.push({
          key: 'permissions.defaultMode',
          perLayer: layers.map((l) => ({ scope: l.scope, present: (l.values?.permissions as Record<string, unknown> | undefined)?.defaultMode !== undefined, ...(((l.values?.permissions as Record<string, unknown> | undefined)?.defaultMode !== undefined) ? { value: (l.values!.permissions as Record<string, unknown>).defaultMode } : {}) })),
          effective: (winner.values!.permissions as Record<string, unknown>).defaultMode,
          effectiveFrom: winner.scope,
          conflict: uniq.length > 1,
          note: 'auto/bypass는 user·managed에서만 적용',
        });
      }
      continue;
    }
    const present = layers.filter((l) => l.values && key in l.values);
    const vals = present.map((l) => JSON.stringify((l.values as Record<string, unknown>)[key]));
    const conflict = new Set(vals).size > 1 && !WHOLE_VALUE_KEYS.has(key);
    const winner = [...PRECEDENCE].map((s) => present.find((l) => l.scope === s)).find(Boolean);
    rows.push({
      key,
      perLayer: layers.map((l) => ({ scope: l.scope, present: !!(l.values && key in l.values), ...(l.values && key in l.values ? { value: l.values[key] } : {}) })),
      effective: winner ? (winner.values as Record<string, unknown>)[key] : undefined,
      effectiveFrom: winner ? winner.scope : '없음',
      conflict,
        note: conflict ? '값이 다름 — 상위 스코프가 적용됨' : key === 'permissions.defaultMode' || key === 'defaultMode' ? 'auto/bypass는 user·managed에서만' : WHOLE_VALUE_KEYS.has(key) ? '통째로 적용 (병합 안 됨)' : '',
    });
  }
  return rows;
}
/** Project dir → memory slug. Each ':'/'\'/'/' becomes one '-', no collapsing. */
export function slugifyProjectDir(dir: string): string {
  return dir.replace(/[:\\/]/g, '-').replace(/^-+/, '');
}

export interface MemoryStoreLike {
  project: string;
  dir: string;
  index: { title: string; file: string; line: number }[];
  topics: string[];
}

export function matchMemoryStore<T extends MemoryStoreLike>(stores: T[], projectDir: string): T | null {
  const slug = slugifyProjectDir(projectDir);
  const norm = (s: string) => s.replace(/\\/g, '/');
  return stores.find((s) => s.project === slug) ?? stores.find((s) => norm(s.project) === norm(slug)) ?? null;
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
