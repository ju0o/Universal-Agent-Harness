import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { buildExecutionTargets, parseRegistryKeys, parseRegistryString, parseWslWindowsWrappers, registerWslHome, readWslHomeRegistry, unregisterWslHome, validateWslHome, wslTargetId } from './targets.js';

const root = mkdtempSync(join(tmpdir(), 'hm-wsl-target-'));
after(() => rmSync(root, { recursive: true, force: true }));

describe('Windows and WSL execution targets', () => {
  it('parses only the current user Lxss distro keys and values', () => {
    const keys = parseRegistryKeys('HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Lxss\\{abc-123}\r\nHKEY_LOCAL_MACHINE\\Software\\Other\\{def}');
    assert.equal(keys.length, 1);
    assert.equal(parseRegistryString('    DistributionName    REG_SZ    UAH-Ubuntu-24.04\r\n', 'DistributionName'), 'UAH-Ubuntu-24.04');
  });

  it('keeps Windows and WSL homes distinct in target identity and runtime path', () => {
    const records = [{ distribution: 'UAH-Ubuntu-24.04', homePath: '\\\\wsl$\\UAH-Ubuntu-24.04\\home\\uah', linuxHome: '/home/uah' }];
    const targets = buildExecutionTargets('C:\\Users\\user', records);
    assert.equal(targets[0].id, 'windows-native');
    assert.equal(targets[1].kind, 'wsl');
    assert.equal(targets[1].runtimeHome, '/home/uah');
    assert.equal(targets[1].homePath, records[0].homePath);
  });

  it('parses literal WSL Windows CLI wrappers and independent Codex homes without running shell code', () => {
    const wrappers = parseWslWindowsWrappers([
      '__uah_codex_exe="/mnt/c/Users/user/AppData/Local/Programs/OpenAI/Codex/bin/codex.exe"',
      'codex1() { __uah_run_codex /mnt/c/Users/user/.codex "$@"; }',
      'codex2() { __uah_run_codex /mnt/c/Users/user/.codex-apple "$@"; }',
      'codex3() { __uah_run_codex /mnt/c/Users/user/.codex-team "$@"; }',
      'claudew() { /mnt/c/Users/user/.local/bin/claude.exe "$@"; }',
      'opencodew() { /mnt/c/Users/user/AppData/Roaming/npm/node_modules/opencode-ai/bin/opencode.exe "$@"; }',
    ].join('\n'));
    assert.equal(wrappers.codex?.executable, 'C:\\Users\\user\\AppData\\Local\\Programs\\OpenAI\\Codex\\bin\\codex.exe');
    assert.deepEqual(wrappers.codex?.profiles.map((p) => p.alias), ['codex1', 'codex2', 'codex3']);
    assert.equal(wrappers.codex?.profiles[1].home, 'C:\\Users\\user\\.codex-apple');
    assert.equal(wrappers.claude?.alias, 'claudew');
    assert.equal(wrappers.opencode?.executable, 'C:\\Users\\user\\AppData\\Roaming\\npm\\node_modules\\opencode-ai\\bin\\opencode.exe');
    assert.deepEqual(parseWslWindowsWrappers('codex1() { touch /tmp/not-run; }'), {});
  });

  it('adds a distinct WSL-to-Windows target only when wrapper definitions are present', () => {
    const home = join(root, 'wrapper-home');
    mkdirSync(home, { recursive: true });
    writeFileSync(join(home, '.bash_aliases'), 'claudew() { /mnt/c/Users/user/.local/bin/claude.exe "$@"; }');
    const targets = buildExecutionTargets('C:\\Users\\user', [{ distribution: 'Distro', homePath: home, linuxHome: '/home/user' }]);
    assert.deepEqual(targets.map((target) => target.kind), ['windows', 'wsl', 'wsl-windows-wrapper']);
    assert.equal(targets[2].homePath, 'C:\\Users\\user');
    assert.equal(targets[2].runtimeHome, '/home/user');
    assert.equal(targets[2].wrappers?.claude?.executable, 'C:\\Users\\user\\.local\\bin\\claude.exe');
  });

  it('accepts a user home inside the selected distro and rejects unrelated UNC paths', () => {
    const dir = join(root, 'home', 'uah');
    mkdirSync(dir, { recursive: true });
    const valid = validateWslHome('UAH-Ubuntu-24.04', '\\\\wsl$\\UAH-Ubuntu-24.04\\home\\uah', () => true);
    assert.equal(valid.linuxHome, '/home/uah');
    assert.throws(() => validateWslHome('UAH-Ubuntu-24.04', '\\\\wsl$\\Other\\home\\uah', () => true), /outside-distro/);
    assert.throws(() => validateWslHome('UAH-Ubuntu-24.04', '\\\\wsl$\\UAH-Ubuntu-24.04\\home', () => true), /user-home/);
    assert.throws(() => validateWslHome('UAH-Ubuntu-24.04', '\\\\wsl$\\UAH-Ubuntu-24.04\\home\\absent', () => false), /not-directory/);
    rmSync(dir, { recursive: true, force: true });
  });

  it('registers and removes only app-local WSL path metadata', () => {
    const homePath = '\\\\wsl$\\UAH-Ubuntu-24.04\\home\\uah';
    const registry = join(root, 'app-data', 'wsl-targets.json');
    const records = registerWslHome(registry, 'UAH-Ubuntu-24.04', homePath, () => true);
    assert.equal(readWslHomeRegistry(registry)[0].homePath, homePath);
    const removed = unregisterWslHome(registry, wslTargetId(records[0]));
    assert.equal(removed.length, 0);
    assert.deepEqual(readWslHomeRegistry(registry), []);
  });
});
