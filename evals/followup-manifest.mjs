import { readFileSync,writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
const files=execFileSync('git',['ls-files','--cached','--others','--exclude-standard'],{encoding:'utf8'}).trim().split(/\r?\n/)
  .filter(p=>/^(runtime\/|evals\/|agents\/|skills\/|rules\/|workflows\/|templates\/|memory\/|AGENTS\.md$|package(?:-lock)?\.json$|tsconfig\.json$)/.test(p));
const rows=[...new Set(files)].sort().map(path=>({path,sha256:createHash('sha256').update(readFileSync(path,'utf8').replaceAll('\r\n','\n')).digest('hex')}));
writeFileSync('docs/followup/evidence/source-manifest.json',JSON.stringify({baseline:'70bf7ccc9204336b12fc36c0e5c98b03c10e14dd',branch:'followup/runtime-recovery-20261127',scope:'final regression source; UTF-8 normalized LF, matching Git blobs; excludes report/evidence to avoid self-reference',files:rows},null,2));
console.log(`Recorded ${rows.length} source hashes; final commit must preserve these inputs.`);
