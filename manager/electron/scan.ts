// Claude Code environment scanner. Read-only: never writes, never runs models,
// never executes hooks, never reads credential files (existence only).
// Official basis: installed CLI (claude --version) + on-disk layout;
// https://code.claude.com/docs/en/settings, .../claude-directory, .../memory
// are the doc references — where docs are unclear, status stays "unknown".
import { existsSync, statSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve, win32 } from 'node:path';
import { spawnSync } from 'node:child_process';
import { currentEnvironment } from './environment.js';
import type { RuntimeEnvironment } from './environment.js';

export type FileStatus =
  | { exists: false }
  | { exists: true; size: number; readable: boolean; modifiedAt?: string; parse?: 'json-ok' | 'json-error' | 'not-json'; error?: string };

export type ScannedKind = 'settings' | 'memory' | 'agents' | 'skills' | 'hooks-config' | 'mcp-config' | 'auth' | 'config-sensitive' | 'dir' | 'other' | 'context' | 'rules' | 'tools';

export interface ScannedFile {
  key: string;
  path: string;
  scope: 'install' | 'user' | 'project';
  kind: ScannedKind;
  status: FileStatus;
  note?: string;
  /** Sub-items actually discovered (skill/agent files, settings top-level sections). */
  children?: ScannedFile[];
  /** For settings-section children: top-level key inside the parent JSON file. */
  section?: string;
  /** Short human-readable summary (skill description, agent first line). Never secrets. */
  summary?: string;
  /** Memory sections parsed from markdown headings (title + excerpt + line). */
  sections?: { title: string; excerpt: string; line: number }[];
  /** Rule scope from frontmatter paths (rules files). */
  rulePaths?: string[];
  /** Parsed agent frontmatter (roles detail). */
  agent?: { name?: string; description?: string; tools?: string; model?: string };
  /** Parsed skill frontmatter extras. */
  skill?: { name?: string; description?: string; method?: string; model?: string; tools?: string };
  /** Static provider-documented references; remote targets are never fetched. */
  references?: Array<{ targetPath: string; source: string; optional?: boolean; external?: boolean; targetExists?: boolean }>;
}

export interface ProjectScan {
  input: string;
  exists: boolean;
  isGitWorktree: boolean;
  toplevel: string | null;
  worktrees: string[];
  files: ScannedFile[];
  error?: string;
}

export interface MemoryEntry {
  title: string;
  file: string;
  line: number;
}

export interface MemoryStore {
  /** Project slug directory name, e.g. C--Users-user-----Idle */
  project: string;
  dir: string;
  /** Parsed MEMORY.md index lines (title + topic file). */
  index: MemoryEntry[];
  /** Topic markdown files present. */
  topics: string[];
}

export interface McpServer {
  name: string;
  scope: string;
  transport: string;
  endpoint: string;
  status: 'connected' | 'auth-needed' | 'pending' | 'failed' | 'unknown';
  source: 'cli' | 'project-file' | 'config-file';
}

export interface PluginInfo {
  name: string;
  source: string;
  scope?: 'managed' | 'install' | 'user' | 'account' | 'project' | 'unknown';
}

export interface ClaudeScan {
  provider: 'claude' | 'codex' | 'opencode';
  at: string;
  home: string;
  configHome: string;
  runtime: ReturnType<typeof currentEnvironment>;
  cli: { found: boolean | null; path: string | null; version: string | null; error?: string };
  files: ScannedFile[];
  projects: ProjectScan[];
  /** Auto-memory stores found under ~/.claude/projects/<slug>/memory/. */
  memory: MemoryStore[];
  /** MCP servers from `claude mcp list` (official, CLI-redacted) + project .mcp.json names. */
  mcp: McpServer[];
  mcpNote?: string;
  /** Installed plugin names (names only, never file contents). */
  plugins: PluginInfo[];
  /** Existence is reported; whether the running AI applies a file is #30 scope. */
  applied: 'unknown';
  appliedNote: string;
}

export interface ScanOptions {
  runtime?: RuntimeEnvironment;
  cli?: ClaudeScan['cli'];
  queryCli?: boolean;
  queryMcp?: boolean;
}

function probeCli(includeVersion = false): ClaudeScan['cli'] {
  try {
    const cmd = process.platform === 'win32' ? 'where.exe' : 'which';
    const found = spawnSync(cmd, ['claude'], { encoding: 'utf8', timeout: 10000, windowsHide: true });
    const discovered = (found.stdout ?? '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean)[0] ?? null;
    // GUI-launched Windows processes can inherit a stale PATH even while the
    // user's installed Claude executable remains at its documented user path.
    const fallback = process.platform === 'win32' ? win32.join(currentEnvironment().home, '.local', 'bin', 'claude.exe') : null;
    const first = discovered ?? (fallback && existsSync(fallback) ? fallback : null);
    if (!first) return { found: false, path: null, version: null, error: found.error ? String(found.error).slice(0, 160) : undefined };
    if (!includeVersion) return { found: true, path: first, version: null, error: '실행 파일 경로만 확인했습니다. 버전 확인은 사용자가 명시적으로 요청할 때만 실행합니다.' };
    const ver = spawnSync(first, ['--version'], { encoding: 'utf8', timeout: 15000, windowsHide: true });
    const version = ver.status === 0 ? (ver.stdout ?? '').trim().slice(0, 80) : null;
    return { found: true, path: first, version, ...(ver.status === 0 ? {} : { error: 'version probe failed' }) };
  } catch (e) {
    return { found: false, path: null, version: null, error: String(e).slice(0, 200) };
  }
}

function statFile(path: string, opts: { parseJson?: boolean } = {}): FileStatus {
  let st;
  try {
    st = statSync(path);
  } catch {
    return { exists: false };
  }
  if (!st.isFile()) return { exists: true, size: 0, readable: false, error: 'not-a-file' };
  const modifiedAt = st.mtime.toISOString();
  let text: string | null = null;
  try {
    text = readFileSync(path, 'utf8');
  } catch (e) {
    return { exists: true, size: st.size, readable: false, modifiedAt, error: 'permission-denied' };
  }
  if (!opts.parseJson) return { exists: true, size: st.size, readable: true, modifiedAt };
  try {
    JSON.parse(text);
    return { exists: true, size: st.size, readable: true, modifiedAt, parse: 'json-ok' };
  } catch {
    return { exists: true, size: st.size, readable: true, modifiedAt, parse: 'json-error' };
  }
}

function listDir(path: string): string[] | null {
  try {
    const st = statSync(path);
    if (!st.isDirectory()) return null;
    return readdirSync(path);
  } catch {
    return null;
  }
}

import { parseSkillMd, mdSections, parseAgentFrontmatter, slugifyProjectDir, matchMemoryStore } from '../src/ui-utils.js';
export { parseSkillMd, mdSections, parseAgentFrontmatter, slugifyProjectDir, matchMemoryStore };

function readTextCapped(path: string, max = 65536): string | null {
  try {
    const st = statSync(path);
    if (!st.isFile() || st.size > max) return null;
    return readFileSync(path, 'utf8');
  } catch {
    return null;
  }
}

/** Parse MEMORY.md index lines: `- [title](topic.md) ...`. */
export function parseMemoryIndex(text: string): MemoryEntry[] {
  const out: MemoryEntry[] = [];
  text.split(/\r?\n/).forEach((line, i) => {
    const m = line.match(/-\s*\[([^\]]+)\]\(([^)]+)\)/);
    if (m) out.push({ title: m[1].trim().slice(0, 160), file: m[2].trim(), line: i + 1 });
  });
  return out.slice(0, 100);
}

function scanMemoryStores(claudeDir: string): MemoryStore[] {
  const out: MemoryStore[] = [];
  const projects = listDir(join(claudeDir, 'projects'));
  if (!projects) return out;
  for (const slug of projects.slice(0, 200)) {
    const memDir = join(claudeDir, 'projects', slug, 'memory');
    if (!existsSync(join(memDir, 'MEMORY.md'))) continue;
    const indexText = readTextCapped(join(memDir, 'MEMORY.md'), 65536) ?? '';
    const topics = (listDir(memDir) ?? []).filter((f) => f.toLowerCase().endsWith('.md') && f !== 'MEMORY.md').slice(0, 100);
    out.push({ project: slug, dir: memDir, index: parseMemoryIndex(indexText), topics });
  }
  return out;
}

/** Parse `claude mcp list` text output (CLI already redacts secrets). */
export function parseMcpList(text: string): McpServer[] {
  const out: McpServer[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || /^(Checking|Usage:|Options:|Commands:)/i.test(line)) continue;
    const dash = line.lastIndexOf(' - ');
    if (dash < 0) continue;
    const statusRaw = line.slice(dash + 3).trim();
    const head = line.slice(0, dash).trim();
    // head is "<scope> <name>: <endpoint>" or "<name>: <endpoint>"
    const ci = head.indexOf(': ');
    if (ci < 0) continue;
    const left = head.slice(0, ci).trim();
    const endpoint = head.slice(ci + 2).trim();
    if (!left || !endpoint) continue;
    let scope = 'user';
    let name = left;
    const cl = left.match(/^claude\.ai\s+(.+)$/);
    const pl = left.match(/^(plugin:\S+)$/);
    if (cl) { scope = 'claude.ai'; name = cl[1]; }
    else if (pl) { scope = pl[1]; name = pl[1].split(':').pop() ?? pl[1]; }
    const s = statusRaw.toLowerCase();
    const status = /connect|✔|✓/.test(statusRaw) && !/fail|✘|✗|not |couldn/i.test(statusRaw) ? 'connected'
      : /auth|sign/i.test(s) ? 'auth-needed'
      : /pending|approv/i.test(s) ? 'pending'
      : /fail|✘|✗|error|disconnect/i.test(s) ? 'failed' : 'unknown';
    const transport = /\(http\)/i.test(endpoint) || /^https?:/i.test(endpoint) ? 'http'
      : /^wss?:/i.test(endpoint) ? 'ws' : 'stdio';
    out.push({ name, scope, transport, endpoint: endpoint.slice(0, 200), status, source: 'cli' });
  }
  return out;
}

function scanMcpServers(configHome: string): McpServer[] {
  try {
    const r = spawnSync(process.platform === 'win32' ? 'where.exe' : 'which', ['claude'], { encoding: 'utf8', timeout: 10000, windowsHide: true });
    const exe = (r.stdout ?? '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean)[0];
    if (!exe || r.status !== 0) return [];
    const list = spawnSync(exe, ['mcp', 'list'], { encoding: 'utf8', timeout: 30000, windowsHide: true, env: { ...process.env, CLAUDE_CONFIG_DIR: configHome } });
    if (list.status !== 0) return [];
    return parseMcpList(list.stdout ?? '');
  } catch {
    return [];
  }
}

/** Names + transport shape only from a project .mcp.json. Values are never kept. */
export function parseMcpJsonNames(text: string): { name: string; transport: string }[] {
  try {
    const obj = JSON.parse(text) as { mcpServers?: Record<string, unknown> };
    const servers = obj?.mcpServers;
    if (!servers || typeof servers !== 'object') return [];
    return Object.entries(servers).slice(0, 50).map(([name, cfg]) => {
      const c = (cfg ?? {}) as Record<string, unknown>;
      const transport = typeof c.type === 'string' ? c.type : typeof c.command === 'string' ? 'stdio' : typeof c.url === 'string' ? 'http?' : 'unknown';
      return { name: String(name).slice(0, 80), transport };
    });
  } catch {
    return [];
  }
}

function listMdRecursive(dir: string, cap = 50): string[] {
  const out: string[] = [];
  const walk = (d: string) => {
    if (out.length >= cap) return;
    let entries: string[];
    try { entries = readdirSync(d); } catch { return; }
    for (const e of entries) {
      if (out.length >= cap) return;
      const p = join(d, e);
      try {
        const st = statSync(p);
        if (st.isDirectory()) walk(p);
        else if (e.toLowerCase().endsWith('.md')) out.push(p);
      } catch { /* skip */ }
    }
  };
  walk(dir);
  return out;
}

/** Extract frontmatter `paths` (string list) from a rules file. */
export function parseRulePaths(text: string): string[] | null {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return null;
  const body = m[1];
  const list: string[] = [];
  const lines = body.split(/\r?\n/);
  let inList = false;
  for (const line of lines) {
    const kv = line.match(/^\s*paths\s*:\s*(.*)$/);
    if (kv) {
      const rest = kv[1].trim();
      if (rest.startsWith('[')) {
        for (const part of rest.replace(/^\[|\]$/g, '').split(',')) {
          const v = part.trim().replace(/^['"]|['"]$/g, '');
          if (v) list.push(v);
        }
        return list;
      }
      if (rest) { list.push(rest.replace(/^['"]|['"]$/g, '')); return list; }
      inList = true;
      continue;
    }
    if (inList) {
      const item = line.match(/^\s*-\s*(.+)$/);
      if (item) list.push(item[1].trim().replace(/^['"]|['"]$/g, ''));
      else if (line.trim() && !/^\s/.test(line)) break;
    }
  }
  return inList ? list : null;
}

/** Settings layers for scope analysis (HM-03). Managed path is best-effort. */
export interface SettingsLayer {
  scope: 'managed' | 'user' | 'project' | 'local';
  path: string;
  exists: boolean;
  jsonOk: boolean;
}

export function scanSettingsLayers(homeDir: string, projectDir?: string, configHomeDir?: string, managedConfigPath?: string): SettingsLayer[] {
  const claudeDir = resolve(configHomeDir ?? join(resolve(homeDir), '.claude'));
  const check = (p: string): { exists: boolean; jsonOk: boolean } => {
    const st = statFile(p, { parseJson: true });
    return { exists: st.exists, jsonOk: st.exists === true && st.parse === 'json-ok' };
  };
  const out: SettingsLayer[] = [];
  if (managedConfigPath) {
    const c = check(managedConfigPath);
    out.push({ scope: 'managed', path: managedConfigPath, exists: c.exists, jsonOk: c.jsonOk });
  } else if (process.platform === 'win32') {
    const cands = ['C:\\Program Files\\ClaudeCode\\managed-settings.json', 'C:\\ProgramData\\ClaudeCode\\managed-settings.json'];
    const found = cands.find((p) => existsSync(p));
    if (found) { const c = check(found); out.push({ scope: 'managed', path: found, exists: c.exists, jsonOk: c.jsonOk }); }
    else out.push({ scope: 'managed', path: cands[0], exists: false, jsonOk: false });
  } else {
    const p = '/etc/claude-code/managed-settings.json';
    const c = check(p);
    out.push({ scope: 'managed', path: p, exists: c.exists, jsonOk: c.jsonOk });
  }
  const userPath = join(claudeDir, 'settings.json');
  const uc = check(userPath);
  out.push({ scope: 'user', path: userPath, exists: uc.exists, jsonOk: uc.jsonOk });
  if (projectDir) {
    const projPath = join(resolve(projectDir), '.claude', 'settings.json');
    const pc = check(projPath);
    out.push({ scope: 'project', path: projPath, exists: pc.exists, jsonOk: pc.jsonOk });
    const localPath = join(resolve(projectDir), '.claude', 'settings.local.json');
    const lc = check(localPath);
    out.push({ scope: 'local', path: localPath, exists: lc.exists, jsonOk: lc.jsonOk });
  }
  return out;
}

function gitInfo(dir: string): { isGitWorktree: boolean; toplevel: string | null; worktrees: string[] } {  const run = (args: string[]) => {
    try {
      const r = spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8', timeout: 10000, windowsHide: true });
      return r.status === 0 ? r.stdout.trim() : null;
    } catch {
      return null;
    }
  };
  const toplevel = run(['rev-parse', '--show-toplevel']);
  const wt = run(['worktree', 'list', '--porcelain']);
  const worktrees = wt ? wt.split('\n').filter((l) => l.startsWith('worktree ')).map((l) => l.slice(9)) : [];
  return { isGitWorktree: toplevel !== null, toplevel, worktrees };
}

export function scanClaude(homeDir: string, projectDirs: string[] = [], configHomeDir?: string, options: ScanOptions = {}): ClaudeScan {
  const home = resolve(homeDir);
  const claudeDir = resolve(configHomeDir ?? join(home, '.claude'));
  const files: ScannedFile[] = [];
  const add = (key: string, path: string, scope: ScannedFile['scope'], kind: ScannedFile['kind'], status: FileStatus, note?: string) =>
    files.push({ key, path, scope, kind, status, ...(note ? { note } : {}) });

  const attachMemorySections = (entry: ScannedFile): void => {
    if (entry.status.exists !== true || !entry.status.readable) return;
    const t = readTextCapped(entry.path);
    if (t) entry.sections = mdSections(t);
  };

  // User-level known files. Credentials/config-sensitive: existence only.
  // Settings, agents, skills are explored down to actually supported items.
  const settingsPath = join(claudeDir, 'settings.json');
  const settingsStatus = statFile(settingsPath, { parseJson: true });
  add('user-settings', settingsPath, 'user', 'settings', settingsStatus, '공식 사용자 설정. JSON 파싱 상태만 확인.');
  if (settingsStatus.exists === true && settingsStatus.readable && settingsStatus.parse === 'json-ok') {
    try {
      const obj = JSON.parse(readFileSync(settingsPath, 'utf8'));
      if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
        files[files.length - 1].children = Object.keys(obj).slice(0, 50).map((k) => ({
          key: `settings:${k}`, path: settingsPath, scope: 'user', kind: 'settings',
          status: { exists: true, size: 0, readable: true } as FileStatus,
          note: '설정 섹션 값은 상세에서 확인합니다 (비밀값 마스킹).', section: k,
        }));
      }
    } catch { /* keep parent status only */ }
  }
  add('user-claude-md', join(claudeDir, 'CLAUDE.md'), 'user', 'context', statFile(join(claudeDir, 'CLAUDE.md')), '사용자 지침 파일. 발견 여부이며 세션 적용은 별도 확인이 필요.');
  attachMemorySections(files[files.length - 1]);
  add('user-claude-local', join(claudeDir, 'CLAUDE.local.md'), 'user', 'context', statFile(join(claudeDir, 'CLAUDE.local.md')), '개인 전용 지침 (커밋 대상 아님).');
  const managedPath = process.platform === 'win32' ? 'C:\\Program Files\\ClaudeCode\\CLAUDE.md'
    : process.platform === 'darwin' ? '/Library/Application Support/ClaudeCode/CLAUDE.md' : '/etc/claude-code/CLAUDE.md';
  add('managed-claude-md', managedPath, 'install', 'context', statFile(managedPath), '조직 관리 지침 (이 머신에 없으면 빈 상태).');
  const userRules = listMdRecursive(join(claudeDir, 'rules'));
  add('user-rules', join(claudeDir, 'rules'), 'user', 'rules', userRules.length ? { exists: true, size: userRules.length, readable: true } : { exists: false }, userRules.length ? `${userRules.length}개 규칙 파일` : '없으면 빈 상태.');
  if (userRules.length) {
    files[files.length - 1].children = userRules.map((p) => {
      const t = readTextCapped(p);
      const paths = t ? parseRulePaths(t) : null;
      return {
        key: p.split(/[/\\]/).pop() ?? p, path: p, scope: 'user' as const, kind: 'rules' as const,
        status: statFile(p), note: paths && paths.length ? `범위: ${paths.slice(0, 3).join(', ')}` : '항상 적용',
        ...(paths ? { rulePaths: paths } : {}),
      };
    });
  }
  add('credentials', join(claudeDir, '.credentials.json'), 'user', 'auth', existsSync(join(claudeDir, '.credentials.json')) ? { exists: true, size: 0, readable: false, error: 'auth-not-read' } : { exists: false }, '존재 여부만 확인. 내용은 읽지 않는다.');
  add('main-config', join(home, '.claude.json'), 'user', 'config-sensitive', existsSync(join(home, '.claude.json')) ? { exists: true, size: 0, readable: false, error: 'sensitive-not-read' } : { exists: false }, '존재 여부만 확인. 내용은 읽지 않는다.');
  const listChildren = (dir: string, kind: ScannedFile['kind'], scope: ScannedFile['scope'], entries: string[] | null): ScannedFile[] | undefined => {
    if (!entries) return undefined;
    return entries.slice(0, 100).map((name) => {
      const p = join(dir, name);
      const st = statFile(p);
      let summary: string | undefined;
      let skill: ScannedFile['skill'];
      let agent: ScannedFile['agent'];
      if (st.exists === true && st.readable && kind === 'skills' && name.toLowerCase().endsWith('.md')) {
        const t = readTextCapped(p);
        if (t) {
          const parsed = parseSkillMd(t);
          if (parsed.description || parsed.name) summary = [parsed.name, parsed.description].filter(Boolean).join(' — ');
          if (parsed.model || parsed.tools || parsed.method || parsed.description || parsed.name) {
            skill = { ...(parsed.name ? { name: parsed.name } : {}), ...(parsed.description ? { description: parsed.description } : {}), ...(parsed.method ? { method: parsed.method } : {}), ...(parsed.model ? { model: parsed.model } : {}), ...(parsed.tools ? { tools: parsed.tools } : {}) };
          }
        }
      }
      if (st.exists === true && st.readable && kind === 'agents') {
        const t = readTextCapped(p);
        if (t) {
          const fm = parseAgentFrontmatter(t);
          if (fm.description || fm.name) {
            summary = [fm.name, fm.description].filter(Boolean).join(' — ');
            agent = { ...(fm.name ? { name: fm.name } : {}), ...(fm.description ? { description: fm.description } : {}), ...(fm.tools ? { tools: fm.tools } : {}), ...(fm.model ? { model: fm.model } : {}) };
          } else {
            const first = t.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))[0];
            if (first) summary = first.slice(0, 200);
          }
        }
      }
      return { key: name, path: p, scope, kind, status: st, note: '발견된 실제 항목.', ...(summary ? { summary } : {}), ...(skill ? { skill } : {}), ...(agent ? { agent } : {}) };
    });
  };
  const expandSkills = (dir: string, scope: ScannedFile['scope'], entries: string[] | null): ScannedFile[] | undefined => {
    const kids = listChildren(dir, 'skills', scope, entries);
    if (!kids) return undefined;
    const out: ScannedFile[] = [];
    for (const k of kids) {
      if (k.status.exists === true && !k.status.readable && k.status.error === 'not-a-file') {
        // Skill packs are directories; the contract is SKILL.md inside.
        const inner = join(k.path, 'SKILL.md');
        const st = statFile(inner);
        if (st.exists === true && st.readable) {
          const t = readTextCapped(inner);
          const parsed = t ? parseSkillMd(t) : {};
          out.push({
            key: k.key, path: inner, scope, kind: 'skills', status: st,
            note: '발견된 실제 항목.',
            ...(parsed.description || parsed.name ? { summary: [parsed.name, parsed.description].filter(Boolean).join(' — ') } : {}),
            ...((parsed.model || parsed.tools || parsed.method) ? { skill: { ...(parsed.name ? { name: parsed.name } : {}), ...(parsed.description ? { description: parsed.description } : {}), ...(parsed.method ? { method: parsed.method } : {}), ...(parsed.model ? { model: parsed.model } : {}), ...(parsed.tools ? { tools: parsed.tools } : {}) } } : {}),
          });
          continue;
        }
      }
      out.push(k);
    }
    return out;
  };
  const agents = listDir(join(claudeDir, 'agents'));
  add('agents-dir', join(claudeDir, 'agents'), 'user', 'agents', agents ? { exists: true, size: agents.length, readable: true } : { exists: false }, agents ? `${agents.length}개 항목` : '없으면 빈 상태.');
  if (agents) files[files.length - 1].children = listChildren(join(claudeDir, 'agents'), 'agents', 'user', agents);
  const skills = listDir(join(claudeDir, 'skills'));
  add('skills-dir', join(claudeDir, 'skills'), 'user', 'skills', skills ? { exists: true, size: skills.length, readable: true } : { exists: false }, skills ? `${skills.length}개 항목` : '없으면 빈 상태.');
  if (skills) files[files.length - 1].children = expandSkills(join(claudeDir, 'skills'), 'user', skills);
  const projectsDir = listDir(join(claudeDir, 'projects'));
  add('projects-dir', join(claudeDir, 'projects'), 'user', 'dir', projectsDir ? { exists: true, size: projectsDir.length, readable: true } : { exists: false }, projectsDir ? `${projectsDir.length}개 항목` : '없으면 빈 상태.');

  const projects: ProjectScan[] = projectDirs.map((input) => {
    const dir = resolve(input);
    if (!existsSync(dir)) return { input, exists: false, isGitWorktree: false, toplevel: null, worktrees: [], files: [] };
    const g = gitInfo(dir);
    const pf: ScannedFile[] = [];
    pf.push({ key: 'project-claude-md', path: join(dir, 'CLAUDE.md'), scope: 'project', kind: 'context', status: statFile(join(dir, 'CLAUDE.md')), note: '공식 프로젝트 지침 파일. 작업 디렉터리와 상위 경로에서 발견 여부를 확인.' });
    attachMemorySections(pf[pf.length - 1]);
    pf.push({ key: 'project-claude-dir', path: join(dir, '.claude', 'CLAUDE.md'), scope: 'project', kind: 'context', status: statFile(join(dir, '.claude', 'CLAUDE.md')), note: '공식 프로젝트 디렉터리 지침.' });
    attachMemorySections(pf[pf.length - 1]);
    pf.push({ key: 'project-claude-local', path: join(dir, 'CLAUDE.local.md'), scope: 'project', kind: 'context', status: statFile(join(dir, 'CLAUDE.local.md')), note: '개인 전용 지침 (커밋 대상 아님).' });
    pf.push({ key: 'project-agents-md', path: join(dir, 'AGENTS.md'), scope: 'project', kind: 'context', status: statFile(join(dir, 'AGENTS.md')), note: '공유 AGENTS.md 지침. Claude Code는 작업 디렉터리와 상위 경로에 CLAUDE.md가 없을 때 이 파일을 읽을 수 있다.' });
    pf.push({ key: 'project-settings', path: join(dir, '.claude', 'settings.json'), scope: 'project', kind: 'settings', status: statFile(join(dir, '.claude', 'settings.json'), { parseJson: true }), note: '공식 프로젝트 설정 (공유).' });
    {
      const st = pf[pf.length - 1].status;
      if (st.exists === true && st.readable && st.parse === 'json-ok') {
        try {
          const obj = JSON.parse(readFileSync(join(dir, '.claude', 'settings.json'), 'utf8'));
          if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
            pf[pf.length - 1].children = Object.keys(obj).slice(0, 50).map((k) => ({
              key: `settings:${k}`, path: join(dir, '.claude', 'settings.json'), scope: 'project', kind: 'settings',
              status: { exists: true, size: 0, readable: true } as FileStatus,
              note: '설정 섹션 값은 상세에서 확인합니다 (비밀값 마스킹).', section: k,
            }));
          }
        } catch { /* keep parent status only */ }
      }
    }
    pf.push({ key: 'project-settings-local', path: join(dir, '.claude', 'settings.local.json'), scope: 'project', kind: 'settings', status: statFile(join(dir, '.claude', 'settings.local.json'), { parseJson: true }), note: '개인 전용 프로젝트 설정 (커밋 대상 아님).' });
    const projRules = listMdRecursive(join(dir, '.claude', 'rules'));
    pf.push({ key: 'project-rules', path: join(dir, '.claude', 'rules'), scope: 'project', kind: 'rules', status: projRules.length ? { exists: true, size: projRules.length, readable: true } : { exists: false }, note: projRules.length ? `${projRules.length}개 규칙 파일` : '없으면 빈 상태.' });
    if (projRules.length) {
      pf[pf.length - 1].children = projRules.map((p) => {
        const t = readTextCapped(p);
        const paths = t ? parseRulePaths(t) : null;
        return {
          key: p.split(/[/\\]/).pop() ?? p, path: p, scope: 'project' as const, kind: 'rules' as const,
          status: statFile(p), note: paths && paths.length ? `범위: ${paths.slice(0, 3).join(', ')}` : '항상 적용',
          ...(paths ? { rulePaths: paths } : {}),
        };
      });
    }
    const projSkills = listDir(join(dir, '.claude', 'skills'));
    pf.push({ key: 'project-skills', path: join(dir, '.claude', 'skills'), scope: 'project', kind: 'skills', status: projSkills ? { exists: true, size: projSkills.length, readable: true } : { exists: false }, note: projSkills ? `${projSkills.length}개 항목` : '없으면 빈 상태.' });
    if (projSkills) pf[pf.length - 1].children = expandSkills(join(dir, '.claude', 'skills'), 'project', projSkills);
    const projMcpPath = join(dir, '.mcp.json');
    const projMcpText = readTextCapped(projMcpPath, 65536);
    const projMcpNames = projMcpText ? parseMcpJsonNames(projMcpText) : [];
    pf.push({ key: 'project-mcp', path: projMcpPath, scope: 'project', kind: 'tools', status: projMcpText ? { exists: true, size: projMcpText.length, readable: true } : { exists: false }, note: projMcpText ? `${projMcpNames.length}개 서버 정의 (승인 후 적용, 이름만 확인)` : '없으면 빈 상태.' });
    const projAgents = listDir(join(dir, '.claude', 'agents'));
    pf.push({ key: 'project-agents', path: join(dir, '.claude', 'agents'), scope: 'project', kind: 'agents', status: projAgents ? { exists: true, size: projAgents.length, readable: true } : { exists: false }, note: projAgents ? `${projAgents.length}개 항목` : '없으면 빈 상태.' });
    if (projAgents) pf[pf.length - 1].children = listChildren(join(dir, '.claude', 'agents'), 'agents', 'project', projAgents);
    return { input, exists: true, ...g, files: pf };
  });

  const memory = scanMemoryStores(claudeDir);
  // Memory topic files as editable children (MEMORY.md index first).
  const memoryFiles: ScannedFile[] = [];
  for (const store of memory) {
    const idx: ScannedFile = {
      key: `memory:${store.project}`, path: join(store.dir, 'MEMORY.md'), scope: 'user', kind: 'memory',
      status: statFile(join(store.dir, 'MEMORY.md')),
      note: `자동 기억 인덱스 (${store.index.length}개 항목). Claude가 쓴 학습 내용.`,
      children: store.topics.slice(0, 100).map((t) => ({
        key: t, path: join(store.dir, t), scope: 'user', kind: 'memory',
        status: statFile(join(store.dir, t)), note: '자동 기억 주제 파일.',
      })),
    };
    memoryFiles.push(idx);
  }
  files.push(...memoryFiles);
  // Do not run `claude mcp list` during passive discovery: it can contact
  // configured transports. The CLI can be queried explicitly in a future
  // user action; ordinary scans only inspect local config files.
  const mcp: McpServer[] = [];
  const seenMcp = new Set(mcp.map((s) => `${s.scope}/${s.name}`));
  for (const p of projects) {
    if (!p.exists) continue;
    const mcpFile = p.files.find((f) => f.key === 'project-mcp');
    if (mcpFile && mcpFile.status.exists) {
      const t = readTextCapped(mcpFile.path, 65536);
      for (const s of t ? parseMcpJsonNames(t) : []) {
        if (![...seenMcp].some((k) => k.endsWith(`/${s.name}`))) {
          seenMcp.add(`project-file/${s.name}`);
          mcp.push({ name: s.name, scope: `프로젝트 파일 (${p.input})`, transport: s.transport, endpoint: '(원본 파일 참조)', status: 'unknown', source: 'project-file' });
        }
      }
    }
  }
  const plugins: PluginInfo[] = [];
  try {
    const installed = JSON.parse(readFileSync(join(claudeDir, 'plugins', 'installed_plugins.json'), 'utf8')) as { plugins?: Record<string, unknown> };
    for (const name of Object.keys(installed?.plugins ?? {}).slice(0, 100)) plugins.push({ name, source: 'installed' });
  } catch { /* optional */ }

  return {
    provider: 'claude',
    at: new Date().toISOString(),
    home,
    configHome: claudeDir,
    runtime: options.runtime ?? currentEnvironment(home),
    cli: options.cli ?? (options.queryCli === false ? { found: null, path: null, version: null, error: 'CLI 확인은 실행하지 않았습니다.' } : probeCli(options.queryCli === true)),
    files,
    projects,
    memory,
    mcp,
    mcpNote: 'MCP 연결 확인은 실행하지 않았습니다. 설정 파일에서 발견한 항목만 표시합니다.',
    plugins,
    applied: 'unknown',
    appliedNote: '파일 존재와 실제 AI 적용은 구분한다. 적용 범위·충돌 판단은 HM-03(#30) 범위.',
  };
}
