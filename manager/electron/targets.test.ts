import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { buildExecutionTargets, parseRegistryKeys, parseRegistryString, registerWslHome, readWslHomeRegistry, unregisterWslHome, validateWslHome, wslTargetId } from './targets.js';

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
