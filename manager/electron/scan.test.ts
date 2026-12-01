// Fixture + real-environment tests for the Claude scanner.
// Fixtures use temp HOME dirs. Real-env test only runs against the actual
// machine and performs zero writes and zero model calls.
import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir, homedir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { scanClaude, parseSkillMd, mdSections, parseMcpList, parseMcpJsonNames, parseRulePaths, slugifyProjectDir, matchMemoryStore } from './scan.js';

let emptyHome = '';
let fullHome = '';
let badHome = '';

before(() => {
  emptyHome = mkdtempSync(join(tmpdir(), 'hm-empty-'));
  fullHome = mkdtempSync(join(tmpdir(), 'hm-full-'));
  mkdirSync(join(fullHome, '.claude', 'agents'), { recursive: true });
  mkdirSync(join(fullHome, '.claude', 'skills'), { recursive: true });
  mkdirSync(join(fullHome, '.claude', 'projects'), { recursive: true });
  writeFileSync(join(fullHome, '.claude', 'settings.json'), JSON.stringify({ hooks: {} }));
  writeFileSync(join(fullHome, '.claude', 'CLAUDE.md'), '# memory\n');
  writeFileSync(join(fullHome, '.claude', 'agents', 'a.md'), 'x');
  writeFileSync(join(fullHome, '.claude', 'agents', 'b.md'), 'y');
  writeFileSync(join(fullHome, '.claude', '.credentials.json'), '{"fake":"secret"}');
  badHome = mkdtempSync(join(tmpdir(), 'hm-bad-'));
  mkdirSync(join(badHome, '.claude'), { recursive: true });
  writeFileSync(join(badHome, '.claude', 'settings.json'), '{not json');
  mkdirSync(join(badHome, '.claude', 'settings.local.json.d'), { recursive: true });
});

describe('fixture: empty home', () => {
  it('reports every known file missing, changes nothing', () => {
    const r = scanClaude(emptyHome);
    assert.equal(r.provider, 'claude');
    assert.equal(r.home, emptyHome);
    for (const f of r.files) assert.equal(f.status.exists, false, f.key);
    assert.equal(r.applied, 'unknown');
    assert.equal(typeof r.cli.found, 'boolean');
  });
});

describe('fixture: populated home', () => {
  it('detects settings json-ok, memory, agents count; never reads credentials', () => {
    const r = scanClaude(fullHome);
    const byKey = Object.fromEntries(r.files.map((f) => [f.key, f]));
    const settings = byKey['user-settings'].status;
    assert.equal(settings.exists, true);
    if (settings.exists) {
      assert.equal(settings.parse, 'json-ok');
      assert.ok(settings.modifiedAt && Number.isFinite(Date.parse(settings.modifiedAt)));
    }
    assert.equal(byKey['user-claude-md'].status.exists, true);
    const agents = byKey['agents-dir'].status;
    assert.equal(agents.exists, true);
    if (agents.exists) assert.equal(agents.size, 2);
    assert.equal(byKey['skills-dir'].status.exists, true);
    const cred = byKey['credentials'].status;
    assert.equal(cred.exists, true);
    if (cred.exists) {
      assert.equal(cred.readable, false);
      assert.equal(cred.error, 'auth-not-read');
      assert.equal(cred.size, 0);
    }
    assert.ok(!JSON.stringify(r).includes('fake'), 'credential content must never appear');
  });
  it('enumerates children: agent files, skill files, settings sections', () => {
    writeFileSync(join(fullHome, '.claude', 'skills', 's1.md'), 's');
    const r = scanClaude(fullHome);
    const byKey = Object.fromEntries(r.files.map((f) => [f.key, f]));
    const agentKids = byKey['agents-dir'].children ?? [];
    assert.ok(agentKids.some((c) => c.key === 'a.md' && c.kind === 'agents' && c.status.exists));
    const skillKids = byKey['skills-dir'].children ?? [];
    assert.ok(skillKids.some((c) => c.key === 's1.md' && c.kind === 'skills'));
    const secs = (byKey['user-settings'].children ?? []).map((c) => c.section);
    assert.ok(secs.includes('hooks'), `settings sections: ${secs.join(',')}`);
  });

  it('honors an explicit CLAUDE_CONFIG_DIR while keeping project paths separate', () => {
    const configDir = join(fullHome, 'claude-override');
    mkdirSync(configDir, { recursive: true });
    writeFileSync(join(configDir, 'settings.json'), JSON.stringify({ model: 'test-model' }));
    const r = scanClaude(fullHome, [], configDir);
    assert.equal(r.configHome, configDir);
    assert.equal(r.files.find((f) => f.key === 'user-settings')?.path, join(configDir, 'settings.json'));
    assert.equal(r.files.find((f) => f.key === 'user-settings')?.status.exists, true);
  });
});

describe('fixture: malformed and odd paths', () => {
  it('marks json-error; directory where file expected is not-a-file', () => {
    mkdirSync(join(badHome, '.claude', 'CLAUDE.md'));
    const r = scanClaude(badHome);
    const byKey = Object.fromEntries(r.files.map((f) => [f.key, f]));
    const settings = byKey['user-settings'].status;
    assert.equal(settings.exists, true);
    if (settings.exists) assert.equal(settings.parse, 'json-error');
    const md = byKey['user-claude-md'].status;
    assert.equal(md.exists, true);
    if (md.exists) assert.equal(md.error, 'not-a-file');
  });
  it('missing and non-git project dirs are reported distinctly', () => {
    const plain = mkdtempSync(join(tmpdir(), 'hm-plain-'));
    const r = scanClaude(emptyHome, [join(tmpdir(), 'hm-nope-xyz'), plain]);
    assert.equal(r.projects[0].exists, false);
    assert.equal(r.projects[1].exists, true);
    assert.equal(r.projects[1].isGitWorktree, false);
    assert.equal(r.projects[1].toplevel, null);
    rmSync(plain, { recursive: true, force: true });
  });
  it('real git repo is detected with toplevel', () => {
    const repo = mkdtempSync(join(tmpdir(), 'hm-git-'));
    const init = spawnSync('git', ['init', '-q', repo], { encoding: 'utf8', timeout: 15000, windowsHide: true });
    assert.equal(init.status, 0);
    const r = scanClaude(emptyHome, [repo]);
    assert.equal(r.projects[0].exists, true);
    assert.equal(r.projects[0].isGitWorktree, true);
    assert.ok(r.projects[0].toplevel, 'toplevel expected');
    rmSync(repo, { recursive: true, force: true });
  });
});

describe('real environment (read-only, no writes, no model calls)', () => {
  it('finds the Claude executable path without launching the provider CLI', () => {
    const r = scanClaude(homedir());
    assert.equal(r.cli.found, true);
    assert.ok(r.cli.path && r.cli.path.length > 0, 'executable path expected');
    assert.equal(r.cli.version, null, 'passive discovery must not invoke --version');
  });
  it('nonexistent home reports all missing without throwing', () => {
    const r = scanClaude(join(tmpdir(), 'hm-nope-xyz-123'));
    for (const f of r.files) assert.equal(f.status.exists, false, f.key);
    assert.equal(r.projects.length, 0);
  });
});

describe('project skills and agents', () => {  it('discovers project .claude/skills and agents with summaries', () => {
    const proj = mkdtempSync(join(tmpdir(), 'hm-proj-'));
    mkdirSync(join(proj, '.claude', 'skills'), { recursive: true });
    mkdirSync(join(proj, '.claude', 'agents'), { recursive: true });
    writeFileSync(join(proj, '.claude', 'skills', 'SKILL.md'), '---\nname: pskill\ndescription: 프로젝트 스킬\n---\n방법');
    writeFileSync(join(proj, '.claude', 'agents', 'worker.md'), '# 일꾼\n일한다');
    const r = scanClaude(emptyHome, [proj]);
    const pf = r.projects[0].files;
    const byKey = Object.fromEntries(pf.map((f) => [f.key, f]));
    assert.ok((byKey['project-skills'].children ?? []).some((c) => c.key === 'SKILL.md' && (c.summary ?? '').includes('프로젝트 스킬')));
    assert.ok((byKey['project-agents'].children ?? []).some((c) => c.key === 'worker.md' && (c.summary ?? '').includes('일한다')));
    rmSync(proj, { recursive: true, force: true });
  });
  it('expands skill-pack directories to their SKILL.md', () => {
    const pack = join(fullHome, '.claude', 'skills', 'my-pack');
    mkdirSync(pack, { recursive: true });
    writeFileSync(join(pack, 'SKILL.md'), '---\nname: pack\ndescription: 팩 설명\n---\n방법');
    const r = scanClaude(fullHome);
    const byKey = Object.fromEntries(r.files.map((f) => [f.key, f]));
    const kids = byKey['skills-dir'].children ?? [];
    const found = kids.find((c) => c.key === 'my-pack');
    assert.ok(found, `skill pack child missing: ${kids.map((c) => c.key).join(',')}`);
    assert.ok(found.path.endsWith('SKILL.md'));
    assert.ok((found.summary ?? '').includes('팩 설명'));
  });
});

describe('skill frontmatter and memory sections', () => {  it('parses SKILL.md name/description without executing', () => {
    const p = parseSkillMd('---\nname: review\ndescription: 코드 리뷰를 한다\n---\n\n방법 설명이다\n두 번째 줄');
    assert.equal(p.name, 'review');
    assert.equal(p.description, '코드 리뷰를 한다');
    assert.ok(p.method && p.method.includes('방법 설명이다'));
  });
  it('splits markdown into titled sections', () => {
    const secs = mdSections('# 기억\n\n첫 내용이다\n\n## 두 번째\n\n둘 내용');
    assert.equal(secs.length, 2);
    assert.equal(secs[0].title, '기억');
    assert.ok(secs[0].excerpt.includes('첫 내용이다'));
    assert.equal(secs[1].line, 5);
  });
  it('attaches sections to memory files and summaries to skills', () => {
    writeFileSync(join(fullHome, '.claude', 'CLAUDE.md'), '# 내 기억\n\n기억 내용\n');
    const r = scanClaude(fullHome);
    const byKey = Object.fromEntries(r.files.map((f) => [f.key, f]));
    const mem = byKey['user-claude-md'];
    assert.ok(mem.sections && mem.sections[0].title === '내 기억');
    const skill = (byKey['skills-dir'].children ?? []).find((c) => c.key === 's1.md');
    assert.ok(skill && skill.summary === undefined);
    writeFileSync(join(fullHome, '.claude', 'skills', 's2.md'), '---\nname: s2\ndescription: 설명이다\n---\n본문');
    const r2 = scanClaude(fullHome);
    const s2 = ((Object.fromEntries(r2.files.map((f) => [f.key, f]))['skills-dir'].children ?? []).find((c) => c.key === 's2.md'));
    assert.ok(s2 && s2.summary && s2.summary.includes('설명이다'));
  });
});

describe('official mapping: memory stores, rules, mcp', () => {
  it('slugifies without collapsing separators (matches real slugs)', () => {
    assert.equal(slugifyProjectDir('C:\\Users\\user'), 'C--Users-user');
    assert.equal(slugifyProjectDir('C:\\Users\\user\\proj'), 'C--Users-user-proj');
  });
  it('finds auto-memory stores with parsed index and matches slug', () => {
    const proj = mkdtempSync(join(tmpdir(), 'hm-mem-'));
    const slug = slugifyProjectDir(proj);
    const mem = join(fullHome, '.claude', 'projects', slug, 'memory');
    mkdirSync(mem, { recursive: true });
    writeFileSync(join(mem, 'MEMORY.md'), '# Memory Index\n\n- [배포 절차](deploy.md) 배포할 때 순서\n- [주의](notes.md) 조심\n');
    writeFileSync(join(mem, 'deploy.md'), '# 배포\n');
    writeFileSync(join(mem, 'notes.md'), '# 주의\n');
    const r = scanClaude(fullHome, [proj]);
    assert.ok(r.memory.length >= 1);
    const store = r.memory.find((s) => s.project === slug);
    assert.ok(store, `slug ${slug} not found`);
    assert.equal(store.index[0].title, '배포 절차');
    assert.ok(store.topics.includes('deploy.md') && store.topics.includes('notes.md'), `topics: ${store.topics.join(',')}`);
    assert.ok(matchMemoryStore(r.memory, proj)?.project === slug);
    assert.equal(matchMemoryStore(r.memory, join(tmpdir(), 'hm-nope-xyz')), null);
    rmSync(proj, { recursive: true, force: true });
  });
  it('parses claude mcp list into scoped servers', () => {
    const text = 'claude.ai Claude Docs: https://mcp.example.com/mcp - ✔ Connected\nplugin:xyz:thing: https://x.example.com (HTTP) - ! Needs authentication\nprojthing: npx foo - ✘ Failed to connect\n';
    const servers = parseMcpList(text);
    assert.equal(servers.length, 3);
    assert.equal(servers[0].scope, 'claude.ai');
    assert.equal(servers[0].status, 'connected');
    assert.equal(servers[1].scope, 'plugin:xyz:thing');
    assert.equal(servers[1].status, 'auth-needed');
    assert.equal(servers[2].status, 'failed');
  });
  it('extracts only names and transport from .mcp.json (values never kept)', () => {
    const servers = parseMcpJsonNames(JSON.stringify({ mcpServers: { a: { command: 'npx', env: { TOKEN: 'sekret' } }, b: { type: 'http', url: 'https://x', headers: { Authorization: 'Bearer z' } } } }));
    assert.equal(servers.length, 2);
    assert.ok(!JSON.stringify(servers).includes('sekret') && !JSON.stringify(servers).includes('Bearer'));
    assert.equal(servers[0].transport, 'stdio');
    assert.equal(servers[1].transport, 'http');
  });
  it('parses rules frontmatter paths', () => {
    assert.deepEqual(parseRulePaths('---\npaths:\n  - "src/**/*.ts"\n  - lib/**\n---\n# R'), ['src/**/*.ts', 'lib/**']);
    assert.deepEqual(parseRulePaths('---\npaths: ["a/*.ts", "b"]\n---\n'), ['a/*.ts', 'b']);
    assert.equal(parseRulePaths('# no frontmatter'), null);
  });
});
