import { readFileSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const get = (name, def = null) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : def;
};
const query = (get('--query', '') ?? '').toLowerCase();
const project = get('--project', null);
const verifiedOnly = args.includes('--verified-only');
const top = Number(get('--top', '5')) || 5;

const indexPath = join(root, 'memory', '_index.json');
if (!existsSync(indexPath)) {
  console.log(JSON.stringify({ query, results: [] }));
  process.exit(0);
}
const index = JSON.parse(readFileSync(indexPath, 'utf8'));
const terms = query.split(/\s+/).filter(Boolean);
const scored = [];
for (const r of index.records ?? []) {
  if (project && r.project !== project) continue;
  if (verifiedOnly && !r.verified) continue;
  const hay = `${r.path} ${r.project} ${r.role} ${(r.keywords ?? []).join(' ')}`.toLowerCase();
  let score = 0;
  for (const t of terms) if (hay.includes(t)) score += 1;
  if (!terms.length || score > 0) scored.push({ ...r, score: score + (r.verified ? 0.5 : 0) });
}
scored.sort((a, b) => b.score - a.score);
const results = scored.slice(0, top).map((r) => {
  const p = resolve(root, 'memory', r.path);
  return { ...r, exists: existsSync(p) };
});
console.log(JSON.stringify({ query, count: results.length, results }, null, 2));
