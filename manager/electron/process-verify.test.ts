import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { resolveExecutable, verifyProcess, verifyOwnedRecord, verifyTmuxSession } from './process-verify.js';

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
