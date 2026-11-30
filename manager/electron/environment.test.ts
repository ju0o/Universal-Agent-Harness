import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { providerConfigHome, runtimeEnvironment } from './environment.js';

describe('runtime and provider configuration roots', () => {
  it('distinguishes Windows, WSL, macOS, and Linux runtimes', () => {
    assert.equal(runtimeEnvironment({ platform: 'win32', home: 'C:\\Users\\dev' }).kind, 'windows');
    assert.equal(runtimeEnvironment({ platform: 'linux', home: '/home/dev', env: { WSL_DISTRO_NAME: 'Ubuntu-24.04' } }).label, 'WSL · Ubuntu-24.04');
    assert.equal(runtimeEnvironment({ platform: 'darwin', home: '/Users/dev' }).kind, 'macos');
    assert.equal(runtimeEnvironment({ platform: 'linux', home: '/home/dev', env: {}, kernelRelease: '6.8.0-linux' }).kind, 'linux');
  });

  it('honors official home overrides and XDG OpenCode configuration', () => {
    assert.equal(providerConfigHome('codex', { platform: 'win32', home: 'C:\\Users\\dev', env: { CODEX_HOME: 'D:\\profiles\\work' } }).path, 'D:\\profiles\\work');
    assert.equal(providerConfigHome('claude', { platform: 'linux', home: '/home/dev', env: { CLAUDE_CONFIG_DIR: '/data/claude' } }).path, '/data/claude');
    assert.equal(providerConfigHome('opencode', { platform: 'darwin', home: '/Users/dev', env: { XDG_CONFIG_HOME: '/Users/dev/.config-test' } }).path, '/Users/dev/.config-test/opencode');
    assert.equal(providerConfigHome('opencode', { platform: 'linux', home: '/home/dev', env: { OPENCODE_CONFIG_DIR: '/data/opencode' } }).path, '/data/opencode');
  });
});
