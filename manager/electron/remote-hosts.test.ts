import test from 'node:test';
import assert from 'node:assert/strict';
import { addRemoteHost, classifySshFailure, parseSshConfigAliases, remoteVirtualPath, validateSshAlias } from './remote-hosts.js';
import { REMOTE_WORKER_SOURCE } from './remote-worker.js';

test('SSH aliases from existing config skip wildcard patterns and de-duplicate', () => {
  assert.deepEqual(parseSshConfigAliases('Host mac asus\n  HostName example.invalid\nHost *.internal ?bad\nHost mac\n'), ['mac', 'asus']);
});

test('remote host registry accepts safe aliases and preserves state shape', () => {
  const next = addRemoteHost([], 'Mac', 'MacBook');
  assert.equal(next[0].id, 'ssh:mac');
  assert.equal(addRemoteHost(next, 'mac').length, 1);
  assert.throws(() => validateSshAlias('-oProxyCommand=bad'));
});

test('remote virtual paths are host-scoped and normalize POSIX roots', () => {
  assert.equal(remoteVirtualPath('mac', '/Users/dev/.claude/settings.json'), '\\\\hm-remote\\mac\\Users\\dev\\.claude\\settings.json');
  assert.throws(() => remoteVirtualPath('mac', '/Users/dev/../.ssh/config'));
});

test('SSH failures distinguish authentication, permission, timeout and offline', () => {
  assert.equal(classifySshFailure(255, 'Permission denied (publickey).'), 'auth-required');
  assert.equal(classifySshFailure(255, 'Permission denied'), 'permission-denied');
  assert.equal(classifySshFailure(null, '', true), 'timeout');
  assert.equal(classifySshFailure(255, 'No route to host'), 'offline');
  assert.equal(classifySshFailure(127, 'node: command not found'), 'agent-unavailable');
});

test('the bounded remote worker source remains valid JavaScript', () => {
  assert.doesNotThrow(() => new Function(REMOTE_WORKER_SOURCE));
});
