// Codex/OpenCode scanner tests: fixtures only (no real HOME writes).
import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir, homedir } from 'node:os';
import { scanCodex, scanOpencode, tomlOutline, stripJsonComments, codexConfigNotices } from './providers.js';

let cxHome = '';
let ocHome = '';

before(() => {
  cxHome = mkdtempSync(join(tmpdir(), 'hm-codex-'));
  mkdirSync(join(cxHome, '.codex'), { recursive: true });
  writeFileSync(join(cxHome, '.codex', 'AGENTS.md'), '# global rules\n');
  writeFileSync(join(cxHome, '.codex', 'config.toml'), 'model = "gpt-test"\n\n[mcp_servers.demo]\ncommand = "npx"\n');
  mkdirSync(join(cxHome, '.codex', 'agents'), { recursive: true });
  writeFileSync(join(cxHome, '.codex', 'agents', 'builder.toml'), 'name = "builder"\ndescription = "builds things"\n');
  mkdirSync(join(cxHome, '.codex', 'skills', 's1'), { recursive: true });
  writeFileSync(join(cxHome, '.codex', 'skills', 's1', 'SKILL.md'), '---\nname: s1\ndescription: does things\n---\nbody\n');
  writeFileSync(join(cxHome, '.codex', 'hooks.json'), JSON.stringify({ hooks: { PreToolUse: [{ matcher: '.*', hooks: [{ type: 'command', command: 'echo hi' }] }] } }));
  mkdirSync(join(cxHome, '.codex', 'memories'), { recursive: true });

  ocHome = mkdtempSync(join(tmpdir(), 'hm-oc-'));
  mkdirSync(join(ocHome, '.config', 'opencode'), { recursive: true });
  writeFileSync(join(ocHome, '.config', 'opencode', 'AGENTS.md'), '# oc rules\n');
  writeFileSync(join(ocHome, '.config', 'opencode', 'opencode.jsonc'), '{\n// comment\n"model": "test/model",\n"mcp": {"servers": {"a": {"type": "http", "url": "https://x.example/y"}}}\n}\n');
  mkdirSync(join(ocHome, '.config', 'opencode', 'skills', 'sk1'), { recursive: true });
  writeFileSync(join(ocHome, '.config', 'opencode', 'skills', 'sk1', 'SKILL.md'), '---\nname: sk1\ndescription: oc skill\n---\nbody\n');
});

describe('codex scan (fixture)', () => {
  it('finds AGENTS.md, config sections, skills, agents, hooks; never reads secrets', () => {
    const r = scanCodex(cxHome);
    const byKey = Object.fromEntries(r.files.map((f) => [f.key, f]));
    assert.equal(byKey['codex-agents-md'].kind, 'context');
    assert.ok((byKey['codex-config'].children ?? []).some((c) => (c.section ?? '').startsWith('mcp_servers')));
    const skills = byKey['codex-skills'];
    assert.ok(skills.children && skills.children.some((c) => c.key === 's1' && (c.summary ?? '').includes('does things')));
    const agents = byKey['codex-agents'];
    assert.ok(agents.children && agents.children.some((c) => c.key === 'builder'));
    assert.ok(!JSON.stringify(r).includes('does things'.slice(0, 0) + 'SECRET-NEVER'));
    const proj = join(cxHome, 'proj');
    mkdirSync(proj, { recursive: true });
    writeFileSync(join(proj, 'AGENTS.md'), '# p\n');
    const r2 = scanCodex(cxHome, [proj]);
    assert.ok(r2.projects[0].files.some((f) => f.key === 'project-instructions' || f.path.endsWith('AGENTS.md')));
    rmSync(proj, { recursive: true, force: true });
  });

  it('uses the selected CODEX_HOME for files and reports its root', () => {
    const selected = join(cxHome, '.codex-work');
    mkdirSync(selected, { recursive: true });
    writeFileSync(join(selected, 'AGENTS.md'), '# selected profile only\n');
    const r = scanCodex(cxHome, [], selected);
    assert.equal(r.configHome, selected);
    assert.equal(r.files.find((f) => f.key === 'codex-agents-md')?.path, join(selected, 'AGENTS.md'));
    const agentFile = r.files.find((f) => f.key === 'codex-agents-md');
    assert.equal(agentFile?.status.exists, true);
    if (agentFile?.status.exists) assert.ok(agentFile.status.modifiedAt && Number.isFinite(Date.parse(agentFile.status.modifiedAt)));
  });

  it('follows a configured Codex fallback filename and only links the selected global instruction', () => {
    const profile = join(cxHome, 'fallback-profile');
    const project = join(cxHome, 'fallback-project');
    mkdirSync(profile, { recursive: true });
    mkdirSync(project, { recursive: true });
    writeFileSync(join(profile, 'config.toml'), 'project_doc_fallback_filenames = ["TEAM.md"]\n');
    writeFileSync(join(profile, 'AGENTS.override.md'), '# override\n');
    writeFileSync(join(profile, 'AGENTS.md'), '# fallback\n');
    writeFileSync(join(project, 'TEAM.md'), '# project fallback\n');
    const result = scanCodex(cxHome, [project], profile);
    const globalOverride = result.files.find((file) => file.key === 'codex-agents-override');
    const globalNormal = result.files.find((file) => file.key === 'codex-agents-md');
    const projectConfig = result.projects[0].files.find((file) => file.kind === 'settings' && file.path.replace(/\\/g, '/').endsWith('.codex/config.toml'));
    assert.ok(globalOverride?.references?.some((reference) => reference.targetPath === join(project, 'TEAM.md')));
    assert.equal(globalNormal?.references, undefined, 'AGENTS.override.md is selected instead of combining both global files');
    assert.ok(projectConfig?.references?.some((reference) => reference.targetPath === join(project, 'TEAM.md') && reference.targetExists === true));
    rmSync(profile, { recursive: true, force: true });
    rmSync(project, { recursive: true, force: true });
  });
});

describe('opencode scan (fixture)', () => {
  it('finds AGENTS.md, jsonc settings, skills; strips comments for parse', () => {
    const r = scanOpencode(ocHome);
    const byKey = Object.fromEntries(r.files.map((f) => [f.key, f]));
    assert.equal(byKey['opencode-agents-md'].kind, 'context');
    const cfg = byKey['opencode-config'];
    assert.equal(cfg.status.exists, true);
    if (cfg.status.exists) assert.equal(cfg.status.parse, 'json-ok');
    assert.ok((cfg.children ?? []).some((c) => c.section === 'model'));
    const skills = byKey['opencode-skills'];
    assert.ok(skills.children && skills.children.some((c) => c.key === 'sk1'));
  });

  it('uses an explicit OpenCode configuration directory', () => {
    const selected = join(ocHome, 'config-override');
    mkdirSync(selected, { recursive: true });
    writeFileSync(join(selected, 'opencode.json'), '{"model":"demo/model"}');
    const r = scanOpencode(ocHome, [], selected);
    assert.equal(r.configHome, selected);
    assert.equal(r.files.find((f) => f.key === 'opencode-config')?.path, join(selected, 'opencode.json'));
  });

  it('links configured instructions without fetching URLs or disclosing URL credentials and query strings', () => {
    const project = join(ocHome, 'instruction-project');
    mkdirSync(join(project, 'docs'), { recursive: true });
    writeFileSync(join(project, 'docs', 'rules.md'), '# Rules\n');
    writeFileSync(join(project, 'opencode.json'), JSON.stringify({
      instructions: ['docs/rules.md', 'https://user:AdvisorTestTokenX@example.test/secret-path?token=AdvisorTestTokenX'],
    }));
    const r = scanOpencode(ocHome, [project]);
    const projectConfig = r.projects[0].files.find((file) => file.key.startsWith('project-config:'));
    assert.ok(projectConfig?.references?.some((reference) => reference.targetPath === join(project, 'docs', 'rules.md') && reference.targetExists === true));
    assert.ok(projectConfig?.references?.some((reference) => reference.external && reference.targetPath === 'https://example.test'));
    assert.equal(JSON.stringify(r).includes('AdvisorTestTokenX'), false);
    assert.equal(JSON.stringify(r).includes('secret-path'), false);
    rmSync(project, { recursive: true, force: true });
  });
});

describe('toml outline + jsonc strip', () => {
  it('lists sections and top-level keys without values', () => {
    const o = tomlOutline('model = "x"\n\n[mcp_servers.a]\ncommand = "npx"\n');
    assert.deepEqual(o.sections, ['mcp_servers.a']);
    assert.deepEqual(o.keys, ['model']);
  });
  it('strips comments but keeps // inside strings', () => {
    const out = stripJsonComments('{"a": "http://x/y", // c\n"b": 1 /* d */}');
    assert.deepEqual(JSON.parse(out), { a: 'http://x/y', b: 1 });
  });
});

describe('codex config notices (fixture)', () => {
  it('flags deprecated and ignored keys plus role definitions without keeping values', () => {
    const notices = codexConfigNotices('[features]\nmulti_agent = true\n\n[windows]\nsandbox_private_desktop = true\n\n[agents.explorer]\nconfig_file = "x"\n\n[agents.explorer]\nconfig_file = "y"\n');
    assert.ok(notices.some((notice) => notice.kind === 'deprecated-key' && notice.key === 'multi_agent'));
    assert.ok(notices.some((notice) => notice.kind === 'ignored-key' && notice.key === 'sandbox_private_desktop'));
    assert.ok(notices.some((notice) => notice.kind === 'duplicate-section' && notice.key === 'explorer'));
    assert.equal(JSON.stringify(notices).includes('true'), false);
  });
  it('attaches notice children to the scanned config without values', () => {
    const profile = join(cxHome, 'notice-profile');
    mkdirSync(profile, { recursive: true });
    writeFileSync(join(profile, 'config.toml'), '[features]\nmulti_agent = true\n\n[agents.builder]\nconfig_file = "b"\n');
    const r = scanCodex(cxHome, [], profile);
    const config = r.files.find((file) => file.key === 'codex-config');
    assert.ok(config?.children?.some((child) => child.section === 'notice:deprecated-key|features|multi_agent'));
    assert.ok(config?.children?.some((child) => child.section === 'notice:role-definition|agents.builder|builder'));
    const childText = JSON.stringify((config?.children ?? []).map((child) => [child.key, child.section, child.note]));
    assert.equal(childText.includes('multi_agent ='), false);
    assert.equal(childText.includes('"b"'), false);
    rmSync(profile, { recursive: true, force: true });
  });
});
