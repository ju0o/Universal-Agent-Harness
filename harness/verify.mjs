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

// Optional installed-home check: UAH_TARGET_HOME points at a HOME-style dir.
// Every @-import line must reference an existing bootstrap; stale paths fail.
const targetHome = process.env.UAH_TARGET_HOME;
if (targetHome) {
  const sep = process.platform === 'win32' ? '\\' : '/';
  const entries = [
    `.claude${sep}CLAUDE.md`,
    `.codex${sep}AGENTS.md`,
    `.config${sep}opencode${sep}AGENTS.md`,
  ];
  for (const entry of entries) {
    const file = join(targetHome, entry);
    if (!existsSync(file)) { ok(`installed ${entry} present`, true, 'absent (not installed here)'); continue; }
    const lines = readFileSync(file, 'utf8').split(/\r?\n/).filter((l) => l.startsWith('@'));
    const stale = lines.filter((l) => !existsSync(l.slice(1).trim()));
    ok(`installed ${entry} imports resolve`, stale.length === 0, stale.length ? `stale: ${stale.join(', ')}` : `${lines.length} import(s)`);
  }
}

console.log(JSON.stringify({ checks, pass: checks.every((c) => c.pass) }, null, 2));
if (!checks.every((c) => c.pass)) process.exit(1);
