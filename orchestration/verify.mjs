import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const checks = [];
const ok = (name, pass, detail = '') => checks.push({ name, pass, detail });
ok('SKILL.md exists', existsSync(join(root, 'SKILL.md')));
ok('relay exists', existsSync(join(root, 'relay', 'run.mjs')));
ok('README exists', existsSync(join(root, 'README.md')));
console.log(JSON.stringify({ checks, pass: checks.every((c) => c.pass) }, null, 2));
if (!checks.every((c) => c.pass)) process.exit(1);
