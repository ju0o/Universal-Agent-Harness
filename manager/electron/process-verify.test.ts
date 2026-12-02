import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { resolveExecutable, verifyProcess, verifyOwnedRecord, verifyCleanupOwnership, currentHostLabel, verifyTmuxSession } from './process-verify.js';

describe('executable resolution', () => {
  it('finds a known executable and rejects a missing one', () => {
    assert.ok(resolveExecutable('node'), 'node should resolve');
    assert.equal(resolveExecutable('definitely-not-a-real-cmd-xyz-123'), null);
    assert.equal(resolveExecutable('../evil'), null);
  });
});

describe('real isolated process ownership verification', () => {
  it('verifies a live owned process, rejects wrong command and PID reuse, and detects exit', async () => {
    const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 6000)'], { detached: false, stdio: 'ignore', windowsHide: true });
    const pid = child.pid ?? 0;
    try {
      await new Promise((r) => setTimeout(r, 500));
      const ev = verifyProcess(pid);
      assert.equal(ev.verify, 'verified', JSON.stringify(ev));
      assert.equal(ev.alive, true);
      // Command hint match confirms; wrong hint does not.
      assert.equal(verifyOwnedRecord({ pid }, { commandHint: 'node' }).owned, true);
      assert.equal(verifyOwnedRecord({ pid }, { commandHint: 'claude' }).owned, false);
      // A recorded start time far in the past must be treated as PID reuse.
      const old = new Date(Date.now() - 3600_000).toISOString();
      const reuse = verifyOwnedRecord({ pid, startedAt: old }, { commandHint: 'node' });
      assert.equal(reuse.owned, false);
      assert.equal(reuse.reason, 'pid-reused-start-time');
    } finally {
      child.kill();
      await new Promise((r) => setTimeout(r, 800));
    }
    const after = verifyProcess(pid);
    assert.equal(after.alive, false);
  });

  it('returns unavailable/not-found honestly for invalid pids', () => {
    const ev = verifyProcess(-1);
    assert.equal(ev.alive, false);
    const t = verifyTmuxSession('hm-nonexistent-session-xyz', process.platform === 'win32');
    assert.ok(['running', 'not-found', 'unavailable'].includes(t));
    if (t !== 'unavailable') assert.notEqual(t, 'running');
  });
});

describe('strict cleanup ownership (host + start time + executable)', () => {
  it('requires exact host, start time, and executable; rejects 2-minute drift and PID reuse', async () => {
    const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 6000)'], { stdio: 'ignore', windowsHide: true });
    const pid = child.pid ?? 0;
    try {
      await new Promise((r) => setTimeout(r, 600));
      const ev = verifyProcess(pid);
      const host = currentHostLabel();
      const good = verifyCleanupOwnership({ pid, startedAt: ev.startTime, executable: ev.executable, host }, { currentHost: host });
      assert.equal(good.owned, true, good.reason);
      assert.equal(verifyCleanupOwnership({ pid, startedAt: ev.startTime, executable: ev.executable, host: 'other-host' }, { currentHost: host }).reason, 'host-mismatch');
      assert.equal(verifyCleanupOwnership({ pid, startedAt: ev.startTime, host }, { currentHost: host }).reason, 'executable-unverifiable');
      const twoMinOff = new Date((Date.parse(ev.startTime!.replace(/\/Date\((\d+)\)\//, '$1')) || Date.now()) - 120_000).toISOString();
      // If ev.startTime is WMI, build the shifted value properly:
      const wmi = /^\/Date\((\d+)\)\/$/.exec(ev.startTime ?? '');
      const shifted = wmi ? `/Date(${Number(wmi[1]) - 120000})/` : twoMinOff;
      assert.equal(verifyCleanupOwnership({ pid, startedAt: shifted, executable: ev.executable, host }, { currentHost: host }).reason, 'start-time-mismatch');
    } finally {
      child.kill();
      await new Promise((r) => setTimeout(r, 600));
    }
    assert.equal(verifyCleanupOwnership({ pid, startedAt: undefined, executable: undefined, host: currentHostLabel() }, { currentHost: currentHostLabel() }).owned, false);
  });
});
