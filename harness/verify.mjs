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

console.log(JSON.stringify({ checks, pass: checks.every((c) => c.pass) }, null, 2));
if (!checks.every((c) => c.pass)) process.exit(1);
