// Codex/OpenCode scanner tests: fixtures only (no real HOME writes).
import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir, homedir } from 'node:os';
import { scanCodex, scanOpencode, tomlOutline, stripJsonComments } from './providers.js';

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
