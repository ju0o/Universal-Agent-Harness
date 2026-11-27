import { readFileSync, realpathSync } from 'node:fs';
import { resolve, relative, isAbsolute } from 'node:path';
import { createHash } from 'node:crypto';
import { invariant, type Role } from './types.js';

export function within(root: string, path: string): string {
  const base=realpathSync(root), target=realpathSync(resolve(base,path)), rel=relative(base,target);
  invariant(rel!=='' && rel!=='..' && !rel.startsWith('..'+(process.platform==='win32'?'\\':'/')) && !isAbsolute(rel), 'path escapes owned root');
  return target;
}
export interface ContextItem { scope:'global'|'project'|'role'|'task'|'session'; path:string; project?:string; task?:string; role?:Role }
export function context(root:string, items:ContextItem[], project:string, task:string, maxBytes=16_384, role?:Role) {
  const selected=items.filter(i=>(!i.project||i.project===project)&&(!i.task||i.task===task)&&(!i.role||i.role===role));
  const chunks=selected.map(i=>{
    invariant((i.scope!=='project'||i.project) && (i.scope!=='role'||i.role) && (!['task','session'].includes(i.scope)||i.task), 'unscoped context');
    const text=readFileSync(within(root,i.path),'utf8'); return `[${i.scope}:${i.path}]\n${text}`;
  });
  const text=chunks.join('\n\n'); invariant(Buffer.byteLength(text)<=maxBytes,'context budget exceeded');
  return {text,files:selected.map(i=>i.path),sha256:createHash('sha256').update(text).digest('hex')};
}
export function verifiedMemory(record:{claim:string;scope:string;evidence:string[];verified:boolean}) {
  invariant(record.verified===true && record.scope && record.claim && record.evidence.length>0,'unverified memory cannot be promoted'); return record;
}
