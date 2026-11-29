import { existsSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const checks = [];
const ok = (name, pass, detail = '') => {
  checks.push({ name, pass, detail });
};

ok('bootstrap exists', existsSync(join(root, 'bootstrap.md')));
for (const p of ['providers/claude.md', 'providers/codex.md', 'providers/opencode.md']) {
  ok(`${p} exists`, existsSync(join(root, p)));
}
try {
  const index = JSON.parse(readFileSync(join(root, 'memory', '_index.json'), 'utf8'));
  ok('memory index parses', Array.isArray(index.records));
} catch (e) {
  ok('memory index parses', false, String(e));
}
const bootstrap = existsSync(join(root, 'bootstrap.md')) ? readFileSync(join(root, 'bootstrap.md'), 'utf8') : '';
ok('bootstrap under 4KB', Buffer.byteLength(bootstrap) <= 4096, `${Buffer.byteLength(bootstrap)} bytes`);

// Optional project-install check: UAH_PROJECT_DIR points at an installed project.
// Relative import + same-dir bundle + version match are required.
const projectDir = process.env.UAH_PROJECT_DIR;
if (projectDir) {
  const uah = join(projectDir, '.uah');
  for (const entry of ['AGENTS.md', 'CLAUDE.md']) {
    const file = join(projectDir, entry);
    if (!existsSync(file)) { ok(`project ${entry} present`, true, 'absent (entry not installed)'); continue; }
    const has = readFileSync(file, 'utf8').split(/\r?\n/).some((l) => l.trim() === '@.uah/bootstrap.md');
    ok(`project ${entry} references .uah bundle`, has);
  }
  for (const p of ['bootstrap.md', 'tools/search-memory.mjs', 'memory/_index.json', 'memory/README.md', 'version.json', 'install.json']) {
    ok(`project .uah/${p} present`, existsSync(join(uah, p)));
  }
  try {
    const srcVer = (readFileSync(join(root, 'bootstrap.md'), 'utf8').match(/^UAH-BOOTSTRAP-VERSION:\s*(.+)$/m) || [])[1]?.trim();
    const instVer = (readFileSync(join(uah, 'bootstrap.md'), 'utf8').match(/^UAH-BOOTSTRAP-VERSION:\s*(.+)$/m) || [])[1]?.trim();
    ok('project bundle version matches source', srcVer === instVer, `source=${srcVer} installed=${instVer}`);
  } catch (e) {
    ok('project bundle version matches source', false, String(e));
  }
}

console.log(JSON.stringify({ checks, pass: checks.every((c) => c.pass) }, null, 2));
if (!checks.every((c) => c.pass)) process.exit(1);
