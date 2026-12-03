// Atomic, crash-safe activation of a freshly downloaded model directory.
// The previous (known-good) install is kept until the new tree is in place and
// is restored if activation fails, so a failed reinstall never loses the model.
import { existsSync, renameSync, rmSync } from 'node:fs';

export interface CommitResult { replaced: boolean }

function sleep(ms: number): void {
  const buffer = new Int32Array(new SharedArrayBuffer(4));
  Atomics.wait(buffer, 0, 0, ms);
}

/** Windows can report EPERM/EACCES briefly after an ONNX session is disposed.
 * Retry the rename for a bounded window instead of failing a verified install. */
function renameRetry(from: string, to: string, attempts = 24): void {
  let last: unknown;
  for (let i = 0; i < attempts; i++) {
    try { renameSync(from, to); return; }
    catch (e) {
      last = e;
      const code = (e as NodeJS.ErrnoException).code;
      if (!code || !['EPERM', 'EACCES', 'EBUSY'].includes(code)) throw e;
      sleep(250);
    }
  }
  throw last;
}

/**
 * Move `tmp` into `root`. If `root` already exists it is renamed aside first
 * and only deleted after `tmp` becomes `root`. If activation throws, the old
 * `root` is restored. Downloading and self-testing happen BEFORE this call, so
 * their failures never touch the existing install.
 */
export function commitInstall(tmp: string, root: string): CommitResult {
  const backup = `${root}.bak`;
  rmSync(backup, { recursive: true, force: true });
  const replaced = existsSync(root);
  if (replaced) renameRetry(root, backup);
  try {
    renameRetry(tmp, root);
  } catch (e) {
    if (replaced) {
      try { renameRetry(backup, root); } catch { /* best-effort restore */ }
    }
    throw e;
  }
  if (replaced) rmSync(backup, { recursive: true, force: true });
  return { replaced };
}
