import {readFileSync,writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
const files=execFileSync('git',['ls-files','--cached','--others','--exclude-standard'],{encoding:'utf8'}).trim().split(/\r?\n/)
  .filter(p=>/^(runtime\/|evals\/|agents\/|skills\/|rules\/|workflows\/|templates\/|memory\/|AGENTS\.md$|package(?:-lock)?\.json$|tsconfig\.json$)/.test(p));
const rows=[...new Set(files)].sort().map(path=>({path,sha256:createHash('sha256').update(readFileSync(path,'utf8').replaceAll('\r\n','\n')).digest('hex')}));
writeFileSync('docs/integration/evidence/source-manifest.json',JSON.stringify({baseline:'ebfaee7035c15cbf9f267a17c8abc75ea4dd7f8e',branch:'followup/live-integration-20261127',scope:'final regression source; UTF-8 LF matches Git blobs; actual earlier model/API runs retain their own timestamps/codeInputs; reports/evidence excluded to avoid self-reference',files:rows},null,2));
console.log(`Recorded ${rows.length} source hashes.`);
