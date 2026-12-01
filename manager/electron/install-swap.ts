// Atomic, crash-safe activation of a freshly downloaded model directory.
// The previous (known-good) install is kept until the new tree is in place and
// is restored if activation fails, so a failed reinstall never loses the model.
import { existsSync, renameSync, rmSync } from 'node:fs';

export interface CommitResult { replaced: boolean }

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
  if (replaced) renameSync(root, backup);
  try {
    renameSync(tmp, root);
  } catch (e) {
    if (replaced) {
      try { renameSync(backup, root); } catch { /* best-effort restore */ }
    }
    throw e;
  }
  if (replaced) rmSync(backup, { recursive: true, force: true });
  return { replaced };
}
