import {readFileSync,writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
const paths=execFileSync('git',['ls-files','--cached','--others','--exclude-standard'],{encoding:'utf8',windowsHide:true}).trim().split(/\r?\n/)
 .filter(p=>/^(runtime\/|evals\/|agents\/|skills\/|rules\/|workflows\/|templates\/|memory\/|AGENTS\.md$|package(?:-lock)?\.json$|tsconfig\.json$)/.test(p));
const files=[...new Set(paths)].sort().map(path=>({path,sha256:createHash('sha256').update(readFileSync(path,'utf8').replaceAll('\r\n','\n')).digest('hex')}));
writeFileSync('docs/stabilization/evidence/source-manifest.json',JSON.stringify({baseline:'1a20b7180889b1348471e35ee1cf1deb5e521f88',branch:'followup/stabilization-20261127',scope:'final source, UTF-8 normalized LF matches Git blobs; earlier live executions retain their actual timestamps; see REPORT for execution/source correspondence',files},null,2));
console.log('Recorded '+files.length+' source hashes');
