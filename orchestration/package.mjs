// Assembles the standalone orchestration runtime package from the repo build.
// Run in a full checkout AFTER `npm run build`:
//   node orchestration/package.mjs
// Output: orchestration/packaged/{runtime,native,VERSION.json} (committed).
// Single source of truth stays runtime/*.ts; this is a generated artifact.
// Regenerate whenever runtime/ changes (VERSION.json records the source SHA).

import { rmSync, mkdirSync, cpSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const orch = dirname(fileURLToPath(import.meta.url));
const repo = join(orch, '..');
for (const f of ['dist/runtime/cli.js', 'dist/native/UahJob.exe']) {
  if (!existsSync(join(repo, f))) throw new Error(`build first: missing ${f} (run npm run build)`);
}
const sha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repo, encoding: 'utf8' }).trim();
const dest = join(orch, 'packaged');
rmSync(dest, { recursive: true, force: true });
mkdirSync(join(dest, 'runtime'), { recursive: true });
mkdirSync(join(dest, 'native'), { recursive: true });
cpSync(join(repo, 'dist', 'runtime'), join(dest, 'runtime'), { recursive: true });
for (const f of ['UahJob.exe', 'UahJob.dll', 'UahJob.deps.json', 'UahJob.runtimeconfig.json']) {
  cpSync(join(repo, 'dist', 'native', f), join(dest, 'native', f));
}
writeFileSync(join(dest, 'VERSION.json'), JSON.stringify({ repoSha: sha, builtAt: new Date().toISOString(), source: 'runtime/*.ts + windows/UahJob via npm run build' }, null, 2));
console.log(JSON.stringify({ packaged: dest, repoSha: sha }));
