// Guards local Portable artifacts: never silently overwrite an existing
// same-version executable. If it exists, copy it to release/backup/ with its
// recorded timestamp before electron-builder replaces it.
import { existsSync, mkdirSync, copyFileSync, statSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const name = `Harness-Manager-${pkg.version}-portable.exe`;
const current = join(root, 'release', name);
if (existsSync(current)) {
  const backupDir = join(root, 'release', 'backup');
  mkdirSync(backupDir, { recursive: true });
  const stamp = statSync(current).mtime.toISOString().replace(/[:.]/g, '-');
  const backupName = `${name}.${stamp}.exe`;
  const backup = join(backupDir, backupName);
  if (!existsSync(backup)) {
    copyFileSync(current, backup);
    console.log(`[guard-release] preserved ${name} -> backup/${backupName}`);
  } else {
    console.log(`[guard-release] backup already present for ${name}, leaving it in place`);
  }
} else {
  console.log(`[guard-release] no existing ${name}; nothing to preserve`);
}
