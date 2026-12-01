// Codex + OpenCode scanners. Same output shape as Claude (shared UI/policy).
// Only actually-supported items are reported; unverified areas are honest
// empty states. Never reads credentials; secrets are masked or dropped.
import { existsSync, statSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve, dirname, isAbsolute, relative } from 'node:path';
import { spawnSync } from 'node:child_process';
import { currentEnvironment } from './environment.js';
import { parseSkillMd, parseAgentFrontmatter, maskSecretsInText, stripJsonComments } from '../src/ui-utils.js';
import { listCodexMcp, listCodexPlugins } from './codex-management.js';
import { getOpenCodeSetting, listOpenCodePlugins } from './opencode-management.js';
import type { ScannedFile, FileStatus, ProjectScan, MemoryStore, McpServer, PluginInfo, ClaudeScan, ScanOptions } from './scan.js';

export type ProviderScan = ClaudeScan;

function codexFallbackNames(text: string): string[] | undefined {
  const match = text.match(/^\s*project_doc_fallback_filenames\s*=\s*\[([\s\S]*?)\]/m);
  if (!match) return undefined;
  return [...match[1].matchAll(/(?:"((?:\\.|[^"\\])*)"|'([^']*)')/g)]
    .map((item) => (item[1] ?? item[2] ?? '').replace(/\\([\\"'])/g, '$1'))
    .filter((name) => !!name && !/[\\/]/.test(name) && !['.', '..'].includes(name)).slice(0, 20);
}

function instructionReferences(raw: string, configDir: string, home: string, workspaces: string[], sourcePrefix: string) {
  const instructions = getOpenCodeSetting(raw, ['instructions']);
  if (!Array.isArray(instructions)) return [];
  const references: NonNullable<ScannedFile['references']> = [];
  const roots = workspaces.length ? workspaces.map((workspace) => {
    const selected = resolve(workspace);
    return { selected, root: gitInfo(selected).toplevel ?? selected };
  }) : [{ selected: resolve(configDir), root: resolve(configDir) }];
  const directoryChain = (selected: string, root: string) => {
    const entries: string[] = [];
    let current = selected;
    for (;;) {
      entries.push(current);
      if (current.toLowerCase() === root.toLowerCase()) break;
      const parent = dirname(current);
      if (parent === current) break;
      current = parent;
    }
    return entries;
  };
  const chains = roots.map(({ selected, root }) => directoryChain(selected, root));
  const insideKnownRoot = (candidate: string) => [home, ...roots.map((item) => item.root), ...roots.map((item) => item.selected)].some((base) => {
    const rel = relative(resolve(base), resolve(candidate));
    return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
  });
  instructions.slice(0, 100).forEach((entry, index) => {
    if (references.length >= 200) return;
    if (typeof entry !== 'string' || !entry.trim()) return;
    const value = entry.trim();
    const source = `${sourcePrefix}.instructions[${index}]`;
    if (/^https?:\/\//i.test(value)) {
      try { references.push({ targetPath: new URL(value).origin, source: `${source} (external URL; path and query hidden)`, external: true }); }
      catch { references.push({ targetPath: '(invalid external URL; not opened)', source, external: true }); }
      return;
    }
    if (/[?*[{]/.test(value)) {
      // Glob expansion is deliberately not performed: a configured pattern is
      // shown as conditional until a bounded project-local matcher exists.
      const targetPath = value.startsWith('~/') ? join(home, value.slice(2)) : isAbsolute(value) ? value : join(workspaces[0] ?? configDir, value);
      references.push({ targetPath: /^\\\\|^\/\//.test(targetPath) ? '(UNC network path; not checked)' : targetPath, source, optional: true });
      return;
    }
    if (value.startsWith('~/')) {
      const targetPath = resolve(home, value.slice(2));
      references.push({ targetPath, source, targetExists: existsSync(targetPath) });
      return;
    }
    if (isAbsolute(value) || /^[A-Za-z]:[\\/]/.test(value)) {
      const targetPath = resolve(value);
      if (/^\\\\|^\/\//.test(value)) references.push({ targetPath: '(UNC network path; not checked)', source, optional: true });
      else references.push({ targetPath, source, ...(insideKnownRoot(targetPath) ? { targetExists: existsSync(targetPath) } : { optional: true }) });
      return;
    }
    const candidates: string[] = [];
    for (const chain of chains) for (const dir of chain) candidates.push(resolve(dir, value));
    const found = candidates.find((candidate) => existsSync(candidate));
    const targetPath = found ?? candidates[0] ?? resolve(configDir, value);
    references.push({ targetPath, source, targetExists: !!found });
  });
  return references;
}

function probe(native: string, versionArgs: string[], extraPath?: string, includeVersion = false): { found: boolean; path: string | null; version: string | null; error?: string } {
  try {
    const cmd = process.platform === 'win32' ? 'where.exe' : 'which';
    const found = spawnSync(cmd, [native], { encoding: 'utf8', timeout: 10000, windowsHide: true });
    // Passive inventory reports command shims too; it never launches them.
    let first = (found.stdout ?? '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean)[0] ?? null;
    if (!first && extraPath && existsSync(extraPath)) first = extraPath;
    const run = (c: string, a: string[]) => spawnSync(c, a, { encoding: 'utf8', timeout: 15000, windowsHide: true });
    if (found.status !== 0 || !first) return { found: false, path: null, version: null };
    if (!includeVersion) return { found: true, path: first, version: null, error: '실행 파일 경로만 확인했습니다. 버전 확인은 명시적 Advisor 사전 점검에서만 실행합니다.' };
    let ver = run(first, versionArgs);
    if (ver.status !== 0 && process.platform === 'win32') ver = run('cmd.exe', ['/d', '/s', '/c', `${native} ${versionArgs.join(' ')}`]);
    return { found: true, path: first, version: ver.status === 0 ? (ver.stdout ?? '').trim().split(/\r?\n/)[0].slice(0, 80) : null };
  } catch {
    return { found: false, path: null, version: null };
  }
}

function statFile(path: string, parseJson = false): FileStatus {
  let st;
  try { st = statSync(path); } catch { return { exists: false }; }
  if (!st.isFile()) return { exists: true, size: 0, readable: false, error: 'not-a-file' };
  const modifiedAt = st.mtime.toISOString();
  let text: string;
  try { text = readFileSync(path, 'utf8'); } catch { return { exists: true, size: st.size, readable: false, modifiedAt, error: 'permission-denied' }; }
  if (parseJson) {
    try { JSON.parse(text); return { exists: true, size: st.size, readable: true, modifiedAt, parse: 'json-ok' }; }
    catch { return { exists: true, size: st.size, readable: true, modifiedAt, parse: 'json-error' }; }
  }
  return { exists: true, size: st.size, readable: true, modifiedAt };
}

function listDir(path: string): string[] | null {
  try {
    const st = statSync(path);
    if (!st.isDirectory()) return null;
    return readdirSync(path);
  } catch { return null; }
}

function gitInfo(dir: string): { isGitWorktree: boolean; toplevel: string | null; worktrees: string[] } {
  const run = (args: string[]) => {
    try {
      const r = spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8', timeout: 10000, windowsHide: true });
      return r.status === 0 ? r.stdout.trim() : null;
    } catch { return null; }
  };
  const toplevel = run(['rev-parse', '--show-toplevel']);
  const wt = run(['worktree', 'list', '--porcelain']);
  return { isGitWorktree: toplevel !== null, toplevel, worktrees: wt ? wt.split('\n').filter((l) => l.startsWith('worktree ')).map((l) => l.slice(9)) : [] };
}

/** Minimal TOML outline for display: [sections] and top-level keys. No values kept. */
export function tomlOutline(text: string): { sections: string[]; keys: string[] } {
  const sections: string[] = [];
  const keys: string[] = [];
  let inSection: string | null = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const sec = line.match(/^\[([^\]]+)\]/);
    if (sec) { inSection = sec[1]; if (!sections.includes(inSection)) sections.push(inSection); continue; }
    const kv = line.match(/^([A-Za-z_][\w.-]*)\s*=/);
    if (kv && !inSection) keys.push(kv[1]);
  }
  return { sections: sections.slice(0, 50), keys: keys.slice(0, 50) };
}

export interface CodexConfigNotice {
  kind: 'deprecated-key' | 'ignored-key' | 'duplicate-section' | 'role-definition';
  section: string;
  key: string;
  detail: string;
}

/**
 * Static Codex config notices without keeping values.
 * Flags only keys Codex itself warns about (deprecated [features].multi_agent,
 * ignored [windows].sandbox_private_desktop) and repeated [agents.<name>]
 * sections inside one file. Cross-layer merges Codex performs at runtime are
 * reported by the Inspector only as candidates.
 */
export function codexConfigNotices(text: string): CodexConfigNotice[] {
  const notices: CodexConfigNotice[] = [];
  const seenSections = new Map<string, number>();
  let inSection = '';
  let hasFeaturesMultiAgent = false;
  let hasWindowsSandboxPrivateDesktop = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const sec = line.match(/^\[([^\]]+)\]/);
    if (sec) {
      inSection = sec[1].trim();
      seenSections.set(inSection, (seenSections.get(inSection) ?? 0) + 1);
      continue;
    }
    const kv = line.match(/^([A-Za-z_][\w.-]*)\s*=/);
    if (!kv) continue;
    const key = kv[1];
    if (inSection.toLowerCase() === 'features' && key === 'multi_agent') hasFeaturesMultiAgent = true;
    if (inSection.toLowerCase() === 'windows' && key === 'sandbox_private_desktop') hasWindowsSandboxPrivateDesktop = true;
  }
  if (hasFeaturesMultiAgent) notices.push({ kind: 'deprecated-key', section: 'features', key: 'multi_agent', detail: 'Codex 실행 로그가 [features].multi_agent를 deprecated로 보고합니다. V1 대체 동작을 계속 제어할 수 있어 삭제하지 않습니다.' });
  if (hasWindowsSandboxPrivateDesktop) notices.push({ kind: 'ignored-key', section: 'windows', key: 'sandbox_private_desktop', detail: 'Codex 실행 로그가 windows.sandbox_private_desktop을 무시한다고 보고합니다. 원인을 단정하지 않고 설정을 수정하지 않습니다.' });
  for (const [section, count] of seenSections) {
    const agent = section.match(/^agents\.(.+)$/i);
    if (!agent) continue;
    if (count > 1) notices.push({ kind: 'duplicate-section', section, key: agent[1], detail: `동일 파일 안에 [${section}] 섹션이 ${count}회 나타납니다. Codex가 동일 계층 중복 정의로 보고하는지와 대조하세요.` });
    else notices.push({ kind: 'role-definition', section, key: agent[1], detail: `역할 정의 [${section}]이 설정 구조에 있습니다. 동일 이름의 agents 파일 및 Codex 로그의 중복 정의 경고와 대조하세요.` });
  }
  return notices.slice(0, 20);
}

export { stripJsonComments } from '../src/ui-utils.js';

function skillChildren(dir: string, scope: 'user' | 'project'): ScannedFile[] | undefined {
  const entries = listDir(dir);
  if (!entries) return undefined;
  const out: ScannedFile[] = [];
  for (const name of entries.slice(0, 100)) {
    const p = join(dir, name);
    const st = statFile(p);
    if (st.exists && !st.readable && st.error === 'not-a-file') {
      const inner = join(p, 'SKILL.md');
      const ist = statFile(inner);
      if (ist.exists && ist.readable) {
        let summary: string | undefined;
        try {
          const parsed = parseSkillMd(readFileSync(inner, 'utf8'));
          if (parsed.description || parsed.name) summary = [parsed.name, parsed.description].filter(Boolean).join(' — ');
        } catch { /* keep without summary */ }
        out.push({ key: name, path: inner, scope, kind: 'skills', status: ist, note: '발견된 실제 항목.', ...(summary ? { summary } : {}) });
        continue;
      }
    }
    if (st.exists && st.readable && name.toLowerCase().endsWith('.md')) {
      let summary: string | undefined;
      try {
        const parsed = parseSkillMd(readFileSync(p, 'utf8'));
        if (parsed.description || parsed.name) summary = [parsed.name, parsed.description].filter(Boolean).join(' — ');
      } catch { /* keep without summary */ }
      out.push({ key: name, path: p, scope, kind: 'skills', status: st, note: '발견된 실제 항목.', ...(summary ? { summary } : {}) });
    }
  }
  return out.length ? out : undefined;
}

function agentTomlChildren(dir: string, scope: 'user' | 'project'): ScannedFile[] | undefined {
  const entries = listDir(dir);
  if (!entries) return undefined;
  const out: ScannedFile[] = [];
  for (const name of entries.slice(0, 100).filter((e) => e.toLowerCase().endsWith('.toml'))) {
    const p = join(dir, name);
    const st = statFile(p);
    if (!(st.exists && st.readable)) continue;
    let agent: ScannedFile['agent'];
    try {
      const fm = parseAgentFrontmatter(readFileSync(p, 'utf8'));
      if (fm.name || fm.description) {
        agent = {
          ...(fm.name ? { name: fm.name } : {}),
          ...(fm.description ? { description: String(fm.description).slice(0, 300) } : {}),
          ...(fm.model ? { model: String(fm.model).slice(0, 80) } : {}),
        };
      }
    } catch { /* keep without agent */ }
    out.push({
      key: name.replace(/\.toml$/i, ''), path: p, scope, kind: 'agents', status: st,
      note: agent?.description ? String(agent.description).slice(0, 200) : '발견된 실제 항목.',
      ...(agent ? { agent } : {}),
    });
  }
  return out.length ? out : undefined;
}

function markdownAgentChildren(dir: string, scope: 'user' | 'project'): ScannedFile[] | undefined {
  const entries = listDir(dir);
  if (!entries) return undefined;
  const out: ScannedFile[] = [];
  for (const name of entries.slice(0, 100).filter((entry) => entry.toLowerCase().endsWith('.md'))) {
    const path = join(dir, name);
    const status = statFile(path);
    if (!status.exists || !status.readable) continue;
    try {
      const raw = readFileSync(path, 'utf8');
      const fm = parseAgentFrontmatter(raw);
      const description = typeof fm.description === 'string' ? fm.description.slice(0, 240) : '';
      out.push({ key: name.replace(/\.md$/i, ''), path, scope, kind: 'agents', status,
        note: description || 'OpenCode 사용자 정의 Agent 파일.',
        agent: { name: name.replace(/\.md$/i, ''), ...(description ? { description } : {}), ...(fm.model ? { model: String(fm.model).slice(0, 80) } : {}) },
      });
    } catch { /* unreadable role files remain omitted */ }
  }
  return out.length ? out : undefined;
}

function codexRuleFiles(dir: string, scope: 'user' | 'project'): ScannedFile[] | undefined {
  const entries = listDir(dir);
  if (!entries) return undefined;
  return entries.filter((name) => name.toLowerCase().endsWith('.rules')).slice(0, 100).map((name) => {
    const path = join(dir, name);
    return { key: name, path, scope, kind: 'rules', status: statFile(path), note: 'Codex 실험적 명령 prefix 규칙 (.rules). 실제 적용은 Codex에서 확인해야 합니다.' };
  });
}

export function scanCodex(homeDir: string, projectDirs: string[] = [], configHomeDir?: string, options: ScanOptions = {}): ProviderScan {
  const home = resolve(homeDir);
  const cx = resolve(configHomeDir ?? join(home, '.codex'));
  const files: ScannedFile[] = [];
  const add = (key: string, path: string, scope: 'user', kind: ScannedFile['kind'], status: FileStatus, note?: string) =>
    files.push({ key, path, scope, kind, status, ...(note ? { note } : {}) });
  add('codex-agents-md', join(cx, 'AGENTS.md'), 'user', 'context', statFile(join(cx, 'AGENTS.md')), '공식 전역 지침 (AGENTS.override.md가 있으면 그쪽이 우선).');
  add('codex-agents-override', join(cx, 'AGENTS.override.md'), 'user', 'context', statFile(join(cx, 'AGENTS.override.md')), '일시적 전역 재정의.');
  const cfgPath = join(cx, 'config.toml');
  const cfgSt = statFile(cfgPath);
  add('codex-config', cfgPath, 'user', 'settings', cfgSt, '공식 설정 (TOML). 값 표시는 마스킹, 편집은 원본으로.');
  let userConfigText = '';
  if (cfgSt.exists && cfgSt.readable) {
    try {
      userConfigText = readFileSync(cfgPath, 'utf8');
      const { sections, keys } = tomlOutline(userConfigText);
      const notices = codexConfigNotices(userConfigText);
      files[files.length - 1].children = [...sections.map((s) => ({ key: `toml:[${s}]`, path: cfgPath, scope: 'user' as const, kind: 'settings' as const, status: { exists: true, size: 0, readable: true } as FileStatus, note: '섹션. 값은 원본에서 확인 (비밀값 마스킹).', section: s })), ...keys.slice(0, 30).map((k) => ({ key: `toml:${k}`, path: cfgPath, scope: 'user' as const, kind: 'settings' as const, status: { exists: true, size: 0, readable: true } as FileStatus, note: '최상위 키. 값은 원본에서 확인.', section: k })), ...notices.map((notice) => ({ key: `toml:notice:${notice.section}.${notice.key}`, path: cfgPath, scope: 'user' as const, kind: 'settings' as const, status: { exists: true, size: 0, readable: true } as FileStatus, note: notice.detail, section: `notice:${notice.kind}|${notice.section}|${notice.key}` }))];
    } catch { /* keep parent only */ }
  }
  const hooksPath = join(cx, 'hooks.json');
  const hooksSt = statFile(hooksPath, true);
  add('codex-hooks', hooksPath, 'user', 'settings', hooksSt, '공식 hooks 설정 (이벤트 기반).');
  if (hooksSt.exists === true && hooksSt.readable && hooksSt.parse === 'json-ok') {
    try {
      const obj = JSON.parse(readFileSync(hooksPath, 'utf8')) as { hooks?: Record<string, unknown> };
      const hk = (obj.hooks ?? obj) as Record<string, unknown>;
      if (hk && typeof hk === 'object') {
        files[files.length - 1].children = Object.keys(hk).slice(0, 30).map((k) => ({ key: `hooks:${k}`, path: hooksPath, scope: 'user' as const, kind: 'settings' as const, status: { exists: true, size: 0, readable: true } as FileStatus, note: '훅 이벤트. 값은 원본에서 확인.', section: k }));
      }
    } catch { /* keep parent only */ }
  }
  const skills = listDir(join(cx, 'skills'));
  add('codex-skills', join(cx, 'skills'), 'user', 'skills', skills ? { exists: true, size: skills.length, readable: true } : { exists: false }, skills ? `${skills.length}개 항목` : '없으면 빈 상태.');
  if (skills) files[files.length - 1].children = skillChildren(join(cx, 'skills'), 'user');
  const agents = listDir(join(cx, 'agents'));
  add('codex-agents', join(cx, 'agents'), 'user', 'agents', agents ? { exists: true, size: agents.length, readable: true } : { exists: false }, agents ? `${agents.length}개 항목` : '없으면 빈 상태.');
  if (agents) files[files.length - 1].children = agentTomlChildren(join(cx, 'agents'), 'user');
  const mem = listDir(join(cx, 'memories'));
  add('codex-memories', join(cx, 'memories'), 'user', 'dir', mem ? { exists: true, size: mem.length, readable: true } : { exists: false }, mem ? 'SQLite 형식 저장소 — 내용 표시는 미지원, 존재만 확인.' : '없으면 빈 상태.');
  const userRules = codexRuleFiles(join(cx, 'rules'), 'user');
  add('codex-rules', join(cx, 'rules'), 'user', 'rules', userRules ? { exists: true, size: userRules.length, readable: true } : { exists: false }, 'Codex .rules 명령 정책. 실험적 형식이며 실제 판단 결과는 실행하지 않고 조회합니다.');
  if (userRules) files[files.length - 1].children = userRules;

  const projects = projectDirs.map((input) => {
    const dir = resolve(input);
    if (!existsSync(dir)) return { input, exists: false, isGitWorktree: false, toplevel: null, worktrees: [], files: [] };
    const g = gitInfo(dir);
    const root = g.toplevel ?? dir;
    const rel = resolve(dir).slice(root.length).split(/[/\\]/).filter(Boolean);
    const chain: { dir: string; seg: string[] }[] = [{ dir: root, seg: [] }];
    let cur = root;
    for (const seg of rel) { cur = join(cur, seg); chain.push({ dir: cur, seg: [...chain[chain.length - 1].seg, seg] }); }
    const pf: ScannedFile[] = [];
      const rootConfigPath = join(root, '.codex', 'config.toml');
      const rootConfigStatus = statFile(rootConfigPath);
      const rootConfigText = rootConfigStatus.exists && rootConfigStatus.readable ? readFileSync(rootConfigPath, 'utf8') : '';
      const fallbackNames = codexFallbackNames(rootConfigText) ?? codexFallbackNames(userConfigText) ?? [];
      const candidateNames = [...new Set(['AGENTS.override.md', 'AGENTS.md', ...fallbackNames])];
      const selectedInstructions: ScannedFile[] = [];
    for (const { dir: d } of chain) {
        for (const cand of candidateNames) {
        const st = statFile(join(d, cand));
        if (st.exists) {
            const instruction = { key: `codex-instructions:${d === root ? 'root' : d.slice(root.length + 1)}:${cand}`, path: join(d, cand), scope: 'project' as const, kind: 'context' as const, status: st, note: '공식 프로젝트 지침 체인 (루트→현재 디렉터리 순서).' };
            pf.push(instruction);
            selectedInstructions.push(instruction);
          break;
        }
      }
      const codexDir = join(d, '.codex');
      const configPath = join(codexDir, 'config.toml');
      pf.push({ key: `codex-project-config:${d}`, path: configPath, scope: 'project', kind: 'settings', status: statFile(configPath), note: '신뢰된 프로젝트에서 적용되는 Codex TOML 설정.' });
      if (d === root) {
        pf[pf.length - 1].references = selectedInstructions.map((instruction) => ({ targetPath: instruction.path, source: 'Codex project instruction discovery: root to selected directory', targetExists: true }));
        if (fallbackNames.length) {
          const refs = chain.flatMap(({ dir: chainDir }) => fallbackNames.map((name) => ({
            targetPath: join(chainDir, name), source: 'project_doc_fallback_filenames', targetExists: existsSync(join(chainDir, name)), optional: true,
          })));
          pf[pf.length - 1].references!.push(...refs);
        }
      }
      const projectConfigStatus = pf[pf.length - 1].status;
      if (projectConfigStatus.exists === true && projectConfigStatus.readable !== false) {
        try {
          const projectText = readFileSync(configPath, 'utf8');
          const outline = tomlOutline(projectText);
          const notices = codexConfigNotices(projectText);
          pf[pf.length - 1].children = [...outline.sections.map((section) => ({ key: `toml:[${section}]`, path: configPath, scope: 'project' as const, kind: 'settings' as const, status: { exists: true, size: 0, readable: true } as FileStatus, note: '프로젝트 TOML 섹션.', section })), ...outline.keys.slice(0, 30).map((key) => ({ key: `toml:${key}`, path: configPath, scope: 'project' as const, kind: 'settings' as const, status: { exists: true, size: 0, readable: true } as FileStatus, note: '프로젝트 TOML 최상위 설정.', section: key })), ...notices.map((notice) => ({ key: `toml:notice:${notice.section}.${notice.key}`, path: configPath, scope: 'project' as const, kind: 'settings' as const, status: { exists: true, size: 0, readable: true } as FileStatus, note: notice.detail, section: `notice:${notice.kind}|${notice.section}|${notice.key}` }))];
        } catch { /* raw project TOML remains visible */ }
      }
      const hooksPath = join(codexDir, 'hooks.json');
      pf.push({ key: `codex-project-hooks:${d}`, path: hooksPath, scope: 'project', kind: 'settings', status: statFile(hooksPath, true), note: 'Codex 프로젝트 Hook 설정. 신뢰된 프로젝트에서만 로드됩니다.' });
      const projectSkills = listDir(join(codexDir, 'skills'));
      pf.push({ key: `codex-project-skills:${d}`, path: join(codexDir, 'skills'), scope: 'project', kind: 'skills', status: projectSkills ? { exists: true, readable: true, size: projectSkills.length } : { exists: false }, note: projectSkills ? `${projectSkills.length}개 항목` : '없으면 빈 상태.' });
      if (projectSkills) pf[pf.length - 1].children = skillChildren(join(codexDir, 'skills'), 'project');
      const projectAgents = listDir(join(codexDir, 'agents'));
      pf.push({ key: `codex-project-agents:${d}`, path: join(codexDir, 'agents'), scope: 'project', kind: 'agents', status: projectAgents ? { exists: true, readable: true, size: projectAgents.length } : { exists: false }, note: projectAgents ? `${projectAgents.length}개 역할 파일` : '없으면 빈 상태.' });
      if (projectAgents) pf[pf.length - 1].children = agentTomlChildren(join(codexDir, 'agents'), 'project');
      const projectRules = codexRuleFiles(join(codexDir, 'rules'), 'project');
      pf.push({ key: `codex-project-rules:${d}`, path: join(codexDir, 'rules'), scope: 'project', kind: 'rules', status: projectRules ? { exists: true, size: projectRules.length, readable: true } : { exists: false }, note: 'Codex 프로젝트 .rules 명령 정책. 실제 적용은 Codex에서 확인해야 합니다.', ...(projectRules ? { children: projectRules } : {}) });
    }
    return { input, exists: true, ...g, files: pf };
  });

  // Codex combines the account-level instructions with the project chain.
  // Keep that relationship explicit while leaving runtime application unknown.
  const globalOverride = files.find((file) => file.key === 'codex-agents-override' && file.status.exists);
  const globalRegular = files.find((file) => file.key === 'codex-agents-md' && file.status.exists);
  const selectedGlobalInstruction = globalOverride ?? globalRegular;
  if (selectedGlobalInstruction) selectedGlobalInstruction.references = projects.flatMap((project) => project.files.filter((file) => file.kind === 'context' && file.status.exists).map((file) => ({ targetPath: file.path, source: 'Codex account instruction followed by project root-to-current instruction chain', targetExists: true })));

  // Passive discovery must never invoke `codex mcp list`: that command may
  // probe configured transports. Configured servers are discovered from local
  // config files below; connection state is deliberately left unknown.
  let mcp: McpServer[] = [];
  let plugins: PluginInfo[] = [];
  if (cfgSt.exists && cfgSt.readable) {
    const configText = readFileSync(cfgPath, 'utf8');
    mcp = listCodexMcp(configText).map((server) => ({
      name: server.name, scope: '사용자 전역', transport: server.transport,
      endpoint: maskSecretsInText(server.endpoint ?? '(서버 주소 비공개)'),
      status: 'unknown', source: 'config-file',
    }));
    plugins = listCodexPlugins(configText).map((plugin) => ({ name: plugin.pluginId, source: plugin.enabled === false ? 'config-disabled' : plugin.enabled === true ? 'config-enabled' : 'config-default', scope: 'user' as const }));
  }
  for (const project of projects) {
    const cfg = project.files.find((file) => file.kind === 'settings' && file.path.replace(/\\/g, '/').endsWith('.codex/config.toml'));
    if (!cfg?.status.exists || cfg.status.readable === false) continue;
    try {
      const content = readFileSync(cfg.path, 'utf8');
      plugins.push(...listCodexPlugins(content).map((plugin) => ({ name: plugin.pluginId, source: plugin.enabled === false ? 'config-disabled' : plugin.enabled === true ? 'config-enabled' : 'config-default', scope: 'project' as const })));
    } catch { /* inaccessible project config remains listed without plugin values */ }
  }
  return {
    provider: 'codex', at: new Date().toISOString(), home, configHome: cx, runtime: options.runtime ?? currentEnvironment(home),
    cli: options.cli ?? (options.queryCli === false ? { found: null, path: null, version: null, error: 'CLI 확인은 실행하지 않았습니다.' } : probe('codex', ['--version'], undefined, options.queryCli === true)),
    files, projects, memory: [], mcp, mcpNote: 'MCP 연결 확인은 실행하지 않았습니다. 설정 파일에서 발견한 항목만 표시합니다.', plugins,
    applied: 'unknown', appliedNote: '파일 존재와 실제 AI 적용은 구분한다. 적용 범위·충돌 판단은 HM-03(#30) 범위.',
  };
}

function scanCodexMcp(configHome: string): McpServer[] {
  try {
    const r = spawnSync(process.platform === 'win32' ? 'where.exe' : 'which', ['codex'], { encoding: 'utf8', timeout: 10000, windowsHide: true });
    const exe = (r.stdout ?? '').split(/\r?\n/).map((s) => s.trim()).filter((s) => process.platform !== 'win32' || /\.exe$/i.test(s))[0];
    if (!exe || r.status !== 0) return [];
    const out = spawnSync(exe, ['mcp', 'list', '--json'], { encoding: 'utf8', timeout: 30000, windowsHide: true, env: { ...process.env, CODEX_HOME: configHome } });
    if (out.status !== 0) return [];
    const arr = JSON.parse(out.stdout) as unknown;
    if (!Array.isArray(arr)) return [];
    return arr.slice(0, 100).map((s) => {
      const o = s as Record<string, unknown>;
      const t = (o.transport ?? {}) as Record<string, unknown>;
      const authRaw = [o.auth, o.auth_status].find((v) => typeof v === 'string') as string | undefined;
    const st = authRaw && /not[\s_]*logged[\s_]*in|needs?\s*auth/i.test(authRaw) ? 'auth-needed' : o.enabled === false ? 'disabled' : o.enabled === true ? 'connected' : 'unknown';
      return {
        name: String(o.name ?? 'unknown').slice(0, 80), scope: 'codex',
        transport: String(t.type ?? (typeof t.command === 'string' ? 'stdio' : 'unknown')).slice(0, 30),
        endpoint: maskSecretsInText(typeof t.url === 'string' ? t.url : typeof t.command === 'string' ? `${t.command} ${(Array.isArray(t.args) ? t.args : []).join(' ').slice(0, 80)}` : ''),
        status: st as McpServer['status'], source: 'cli' as const,
      };
    });
  } catch { return []; }
}

export function scanOpencode(homeDir: string, projectDirs: string[] = [], configHomeDir?: string, options: ScanOptions = {}): ProviderScan {
  const home = resolve(homeDir);
  const oc = resolve(configHomeDir ?? join(home, '.config', 'opencode'));
  const files: ScannedFile[] = [];
  const add = (key: string, path: string, scope: 'user', kind: ScannedFile['kind'], status: FileStatus, note?: string) =>
    files.push({ key, path, scope, kind, status, ...(note ? { note } : {}) });
  const globalAgentsPath = join(oc, 'AGENTS.md');
  const globalAgentsExists = existsSync(globalAgentsPath);
  const globalInstructionPath = globalAgentsExists ? globalAgentsPath : join(home, '.claude', 'CLAUDE.md');
  add('opencode-agents-md', globalInstructionPath, 'user', 'context', statFile(globalInstructionPath), globalAgentsExists ? 'OpenCode 전역 AGENTS.md.' : 'OpenCode 공식 CLAUDE.md 대체 지침 위치.');
  const cfgNames = ['opencode.jsonc', 'opencode.json'];
  let cfgPath = '';
  for (const n of cfgNames) if (existsSync(join(oc, n))) { cfgPath = join(oc, n); break; }
  if (cfgPath) {
    const raw = readFileSync(cfgPath, 'utf8');
    let parsed: Record<string, unknown> | null = null;
    try { parsed = JSON.parse(stripJsonComments(raw)) as Record<string, unknown>; } catch { /* keep unparsed */ }
    add('opencode-config', cfgPath, 'user', 'settings', parsed ? { exists: true, size: raw.length, readable: true, parse: 'json-ok' } : { exists: true, size: raw.length, readable: true, parse: 'json-error' }, '공식 전역 설정 (JSONC 가능).');
    if (parsed) {
      files[files.length - 1].children = Object.keys(parsed).slice(0, 50).map((k) => ({ key: `jsonc:${k}`, path: cfgPath, scope: 'user' as const, kind: 'settings' as const, status: { exists: true, size: 0, readable: true } as FileStatus, note: '설정 섹션 값은 상세에서 확인 (원본 편집, 주석 보존).', section: k }));
      files[files.length - 1].references = instructionReferences(raw, dirname(cfgPath), home, projectDirs.map((project) => resolve(project)), 'OpenCode global config');
    }
  } else {
    add('opencode-config', join(oc, 'opencode.json'), 'user', 'settings', { exists: false }, '없으면 빈 상태.');
  }
  const skills = listDir(join(oc, 'skills'));
  add('opencode-skills', join(oc, 'skills'), 'user', 'skills', skills ? { exists: true, size: skills.length, readable: true } : { exists: false }, skills ? `${skills.length}개 항목` : '없으면 빈 상태.');
  if (skills) files[files.length - 1].children = skillChildren(join(oc, 'skills'), 'user');
  const agents = listDir(join(oc, 'agents'));
  add('opencode-agents', join(oc, 'agents'), 'user', 'agents', agents ? { exists: true, size: agents.length, readable: true } : { exists: false }, agents ? `${agents.length}개 Markdown Agent` : '없으면 빈 상태.');
  if (agents) files[files.length - 1].children = markdownAgentChildren(join(oc, 'agents'), 'user');

  const plugins: PluginInfo[] = [];
  const projects = projectDirs.map((input) => {
    const dir = resolve(input);
    if (!existsSync(dir)) return { input, exists: false, isGitWorktree: false, toplevel: null, worktrees: [], files: [] };
    const g = gitInfo(dir);
    const root = g.toplevel ?? dir;
    const pf: ScannedFile[] = [];
    const chain: string[] = [root];
    const pathBelowRoot = relative(root, dir);
    if (pathBelowRoot && !pathBelowRoot.startsWith('..')) {
      let current = root;
      for (const segment of pathBelowRoot.split(/[\\/]/).filter(Boolean)) { current = join(current, segment); chain.push(current); }
    }
    for (const instructionDir of chain) {
      const agents = join(instructionDir, 'AGENTS.md');
      const claude = join(instructionDir, 'CLAUDE.md');
      const instructionPath = existsSync(agents) ? agents : claude;
      const status = statFile(instructionPath);
      if (status.exists) pf.push({ key: `project-instructions:${relative(root, instructionDir) || 'root'}:${instructionPath.endsWith('AGENTS.md') ? 'AGENTS' : 'CLAUDE'}`, path: instructionPath, scope: 'project', kind: 'context', status, note: instructionPath.endsWith('AGENTS.md') ? 'OpenCode 프로젝트 지침; 상위→현재 디렉터리로 결합.' : '같은 디렉터리에 AGENTS.md가 없을 때 쓰는 CLAUDE.md 대체 지침.' });
    }
    for (const cfg of [join(dir, 'opencode.json'), join(dir, 'opencode.jsonc'), join(dir, '.opencode', 'opencode.json'), join(dir, '.opencode', 'opencode.jsonc')]) {
      if (!existsSync(cfg)) continue;
      let parsed: Record<string, unknown> | null = null;
      try { parsed = JSON.parse(stripJsonComments(readFileSync(cfg, 'utf8'))) as Record<string, unknown>; } catch { /* keep unparsed */ }
      pf.push({ key: `project-config:${cfg.slice(dir.length + 1)}`, path: cfg, scope: 'project', kind: 'settings', status: parsed ? { exists: true, size: 0, readable: true, parse: 'json-ok' } : { exists: true, size: 0, readable: true, parse: 'json-error' }, note: '공식 프로젝트 설정.' });
      if (parsed) {
        pf[pf.length - 1].children = Object.keys(parsed).slice(0, 50).map((k) => ({ key: `jsonc:${k}`, path: cfg, scope: 'project' as const, kind: 'settings' as const, status: { exists: true, size: 0, readable: true } as FileStatus, note: '설정 섹션 값은 상세에서 확인.', section: k }));
        pf[pf.length - 1].references = instructionReferences(readFileSync(cfg, 'utf8'), dirname(cfg), home, [dir], `OpenCode project config ${cfg.slice(dir.length + 1)}`);
        plugins.push(...listOpenCodePlugins(readFileSync(cfg, 'utf8')).map((plugin) => ({ name: plugin.id, source: plugin.disabled ? 'config-disabled' : 'config-enabled', scope: 'project' as const })));
      }
    }
    const projectAgents = listDir(join(dir, '.opencode', 'agents'));
    pf.push({ key: 'project-opencode-agents', path: join(dir, '.opencode', 'agents'), scope: 'project', kind: 'agents', status: projectAgents ? { exists: true, size: projectAgents.length, readable: true } : { exists: false }, note: projectAgents ? `${projectAgents.length}개 Markdown Agent` : '없으면 빈 상태.' });
    if (projectAgents) pf[pf.length - 1].children = markdownAgentChildren(join(dir, '.opencode', 'agents'), 'project');
    const pSkills = listDir(join(dir, '.opencode', 'skills'));
    if (pSkills) {
      pf.push({ key: 'project-skills', path: join(dir, '.opencode', 'skills'), scope: 'project', kind: 'skills', status: { exists: true, size: pSkills.length, readable: true }, note: `${pSkills.length}개 항목` });
      pf[pf.length - 1].children = skillChildren(join(dir, '.opencode', 'skills'), 'project');
    }
    return { input, exists: true, ...g, files: pf };
  });

  // `opencode mcp list` may initialize configured remote/local transports;
  // scans stay filesystem-only and never call it.
  const mcp: McpServer[] = [];
  if (cfgPath) {
    try {
      const raw = readFileSync(cfgPath, 'utf8');
      const servers = getOpenCodeSetting(raw, ['mcp', 'servers']);
      if (servers && typeof servers === 'object' && !Array.isArray(servers)) {
        for (const [name, value] of Object.entries(servers as Record<string, unknown>).slice(0, 100)) {
          const config = value && typeof value === 'object' ? value as Record<string, unknown> : {};
          const transport = config.type === 'local' ? 'local' : config.type === 'remote' ? 'remote' : 'unknown';
          mcp.push({ name, scope: '사용자 전역', transport, endpoint: maskSecretsInText(typeof config.url === 'string' ? config.url : '(명령은 고급 설정에 보관)'), status: 'unknown', source: 'config-file' });
        }
      }
      plugins.push(...listOpenCodePlugins(raw).slice(0, 100).map((plugin) => ({ name: plugin.id, source: plugin.disabled ? 'config-disabled' : 'config-enabled', scope: 'user' as const })));
    } catch { /* malformed config stays available through the raw editor */ }
  }
  for (const d of [join(oc, 'plugins')]) {
    const entries = listDir(d);
    if (entries) for (const e of entries.slice(0, 100)) if (!plugins.some((p) => p.name === e)) plugins.push({ name: e, source: 'local', scope: 'user' });
  }
  return {
    provider: 'opencode', at: new Date().toISOString(), home, configHome: oc, runtime: options.runtime ?? currentEnvironment(home),
    cli: options.cli ?? (options.queryCli === false ? { found: null, path: null, version: null, error: 'CLI 확인은 실행하지 않았습니다.' } : probe('opencode', ['--version'], undefined, options.queryCli === true)),
    files, projects, memory: [], mcp, mcpNote: 'MCP 연결 확인은 실행하지 않았습니다. 설정 파일에서 발견한 항목만 표시합니다.', plugins,
    applied: 'unknown', appliedNote: '파일 존재와 실제 AI 적용은 구분한다. 적용 범위·충돌 판단은 HM-03(#30) 범위.',
  };
}

function scanOpencodeMcp(configHome: string): McpServer[] {
  const out: McpServer[] = [];
  try {
    const exe = 'opencode';
    const r = spawnSync(process.platform === 'win32' ? 'cmd.exe' : exe, process.platform === 'win32' ? ['/d', '/s', '/c', 'opencode mcp list'] : ['mcp', 'list'], { encoding: 'utf8', timeout: 30000, windowsHide: true, env: { ...process.env, OPENCODE_CONFIG_DIR: configHome } });
    const text = (r.stdout ?? '').replace(/\x1b\[[0-9;]*m/g, '');
    if (/no mcp servers configured/i.test(text)) return out;
    for (const line of text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
      if (/^mcp servers$/i.test(line) || /add servers with/i.test(line)) continue;
      const parts = line.split(/\s{2,}|\t+/).map((s) => s.trim()).filter(Boolean);
      if (!parts.length) continue;
      const name = parts[0].slice(0, 80);
      const rest = parts.slice(1).join(' ');
      const url = (rest.match(/https?:\/\/\S+/) ?? [])[0] ?? '';
      const status = /connect/i.test(rest) && !/fail|error|not /i.test(rest) ? 'connected'
        : /auth|login/i.test(rest) ? 'auth-needed'
        : /fail|error/i.test(rest) ? 'failed' : 'unknown';
      out.push({ name, scope: 'opencode', transport: url ? 'http' : 'unknown', endpoint: maskSecretsInText(url), status: status as McpServer['status'], source: 'cli' });
    }
    } catch { /* no servers or CLI unavailable */ }
  return out.slice(0, 100);
}
