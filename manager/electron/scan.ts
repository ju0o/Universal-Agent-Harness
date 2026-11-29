// Claude Code environment scanner. Read-only: never writes, never runs models,
// never executes hooks, never reads credential files (existence only).
// Official basis: installed CLI (claude --version) + on-disk layout;
// https://code.claude.com/docs/en/settings, .../claude-directory, .../memory
// are the doc references — where docs are unclear, status stays "unknown".
import { existsSync, statSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

export type FileStatus =
  | { exists: false }
  | { exists: true; size: number; readable: boolean; parse?: 'json-ok' | 'json-error' | 'not-json'; error?: string };

export interface ScannedFile {
  key: string;
  path: string;
  scope: 'install' | 'user' | 'project';
  kind: 'settings' | 'memory' | 'agents' | 'skills' | 'hooks-config' | 'mcp-config' | 'auth' | 'config-sensitive' | 'dir' | 'other';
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

export interface ClaudeScan {
  provider: 'claude';
  at: string;
  home: string;
  cli: { found: boolean; path: string | null; version: string | null; error?: string };
  files: ScannedFile[];
  projects: ProjectScan[];
  /** Existence is reported; whether the running AI actually applies a file is #30 scope. */
  applied: 'unknown';
  appliedNote: string;
}

function probeCli(): ClaudeScan['cli'] {
  try {
    const cmd = process.platform === 'win32' ? 'where.exe' : 'which';
    const found = spawnSync(cmd, ['claude'], { encoding: 'utf8', timeout: 10000, windowsHide: true });
    const first = (found.stdout ?? '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean)[0] ?? null;
    if (found.status !== 0 || !first) return { found: false, path: null, version: null };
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
  let text: string | null = null;
  try {
    text = readFileSync(path, 'utf8');
  } catch (e) {
    return { exists: true, size: st.size, readable: false, error: 'permission-denied' };
  }
  if (!opts.parseJson) return { exists: true, size: st.size, readable: true };
  try {
    JSON.parse(text);
    return { exists: true, size: st.size, readable: true, parse: 'json-ok' };
  } catch {
    return { exists: true, size: st.size, readable: true, parse: 'json-error' };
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

/** SKILL.md frontmatter (name/description) + first body lines. Never executes. */
import { parseSkillMd, mdSections } from '../src/ui-utils.js';
export { parseSkillMd, mdSections };

function readTextCapped(path: string, max = 65536): string | null {
  try {
    const st = statSync(path);
    if (!st.isFile() || st.size > max) return null;
    return readFileSync(path, 'utf8');
  } catch {
    return null;
  }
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

export function scanClaude(homeDir: string, projectDirs: string[] = []): ClaudeScan {
  const home = resolve(homeDir);
  const claudeDir = join(home, '.claude');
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
  add('user-claude-md', join(claudeDir, 'CLAUDE.md'), 'user', 'memory', statFile(join(claudeDir, 'CLAUDE.md')), '공식 사용자 메모리 진입점.');
  attachMemorySections(files[files.length - 1]);
  add('credentials', join(claudeDir, '.credentials.json'), 'user', 'auth', existsSync(join(claudeDir, '.credentials.json')) ? { exists: true, size: 0, readable: false, error: 'auth-not-read' } : { exists: false }, '존재 여부만 확인. 내용은 읽지 않는다.');
  add('main-config', join(home, '.claude.json'), 'user', 'config-sensitive', existsSync(join(home, '.claude.json')) ? { exists: true, size: 0, readable: false, error: 'sensitive-not-read' } : { exists: false }, '존재 여부만 확인. 내용은 읽지 않는다.');
  const listChildren = (dir: string, kind: ScannedFile['kind'], scope: ScannedFile['scope'], entries: string[] | null): ScannedFile[] | undefined => {
    if (!entries) return undefined;
    return entries.slice(0, 100).map((name) => {
      const p = join(dir, name);
      const st = statFile(p);
      let summary: string | undefined;
      if (st.exists === true && st.readable && kind === 'skills' && name.toLowerCase().endsWith('.md')) {
        const t = readTextCapped(p);
        if (t) {
          const parsed = parseSkillMd(t);
          if (parsed.description || parsed.name) summary = [parsed.name, parsed.description].filter(Boolean).join(' — ');
        }
      }
      if (st.exists === true && st.readable && kind === 'agents') {
        const t = readTextCapped(p);
        if (t) {
          const first = t.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))[0];
          if (first) summary = first.slice(0, 200);
        }
      }
      return { key: name, path: p, scope, kind, status: st, note: '발견된 실제 항목.', ...(summary ? { summary } : {}) };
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
    pf.push({ key: 'project-claude-md', path: join(dir, 'CLAUDE.md'), scope: 'project', kind: 'memory', status: statFile(join(dir, 'CLAUDE.md')), note: '공식 프로젝트 메모리 진입점.' });
    attachMemorySections(pf[pf.length - 1]);
    pf.push({ key: 'project-claude-dir', path: join(dir, '.claude', 'CLAUDE.md'), scope: 'project', kind: 'memory', status: statFile(join(dir, '.claude', 'CLAUDE.md')), note: '공식 프로젝트 디렉터리 진입점.' });
    attachMemorySections(pf[pf.length - 1]);
    pf.push({ key: 'project-settings', path: join(dir, '.claude', 'settings.json'), scope: 'project', kind: 'settings', status: statFile(join(dir, '.claude', 'settings.json'), { parseJson: true }), note: '공식 프로젝트 설정.' });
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
    const projSkills = listDir(join(dir, '.claude', 'skills'));
    pf.push({ key: 'project-skills', path: join(dir, '.claude', 'skills'), scope: 'project', kind: 'skills', status: projSkills ? { exists: true, size: projSkills.length, readable: true } : { exists: false }, note: projSkills ? `${projSkills.length}개 항목` : '없으면 빈 상태.' });
    if (projSkills) pf[pf.length - 1].children = expandSkills(join(dir, '.claude', 'skills'), 'project', projSkills);
    const projAgents = listDir(join(dir, '.claude', 'agents'));
    pf.push({ key: 'project-agents', path: join(dir, '.claude', 'agents'), scope: 'project', kind: 'agents', status: projAgents ? { exists: true, size: projAgents.length, readable: true } : { exists: false }, note: projAgents ? `${projAgents.length}개 항목` : '없으면 빈 상태.' });
    if (projAgents) pf[pf.length - 1].children = listChildren(join(dir, '.claude', 'agents'), 'agents', 'project', projAgents);
    return { input, exists: true, ...g, files: pf };
  });

  return {
    provider: 'claude',
    at: new Date().toISOString(),
    home,
    cli: probeCli(),
    files,
    projects,
    applied: 'unknown',
    appliedNote: '파일 존재와 실제 AI 적용은 구분한다. 적용 범위·충돌 판단은 HM-03(#30) 범위.',
  };
}
