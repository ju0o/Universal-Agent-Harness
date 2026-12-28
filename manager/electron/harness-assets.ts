import {existsSync, readFileSync, lstatSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';

type Status = 'OK' | 'MISSING' | 'DIFFERS' | 'WARN' | 'UNKNOWN';
export interface HarnessAssetRow { id:string; kind:string; path:string; status:Status; detail:string; source?:string; hash?:string; target?:string; }
export interface HarnessAssetsReport { root:string; generatedAt:string; rows:HarnessAssetRow[]; summary:{ok:number;missing:number;differs:number;warn:number;unknown:number}; }

function sha256(file:string){ try { return createHash('sha256').update(readFileSync(file)).digest('hex'); } catch { return undefined; } }
function exists(p:string){ try { return existsSync(p); } catch { return false; } }
function safeRead(p:string){ try { return readFileSync(p,'utf8'); } catch { return ''; } }
function row(id:string,kind:string,path:string,status:Status,detail:string,extra:Partial<HarnessAssetRow>={}):HarnessAssetRow{ return {id,kind,path,status,detail,...extra}; }
function checkPointer(id:string,path:string,expected:string):HarnessAssetRow{
  if(!exists(path)) return row(id,'instruction',path,'MISSING','file missing');
  const text=safeRead(path); const hash=sha256(path); const ok=text.includes(expected);
  return row(id,'instruction',path,ok?'OK':'WARN',ok?`points to ${expected}`:'does not reference expected canonical path', {hash});
}
function checkSame(files:{id:string;path:string;kind:string}[]):HarnessAssetRow[]{
  const present=files.map(f=>({...f, ok:exists(f.path), hash:sha256(f.path)}));
  const base=present.find(p=>p.ok&&p.hash);
  return present.map(p=>{
    if(!p.ok) return row(p.id,p.kind,p.path,'MISSING','missing');
    if(base && p.hash !== base.hash) return row(p.id,p.kind,p.path,'DIFFERS',`hash differs from ${base.id}`,{hash:p.hash,source:base.path});
    return row(p.id,p.kind,p.path,'OK',base&&p.path===base.path?'canonical/base':'matches canonical',{hash:p.hash,source:base?.path});
  });
}
function checkJunction(id:string,p:string,expectedTarget:string):HarnessAssetRow{
  if(!exists(p)) return row(id,'skill-link',p,'MISSING','missing');
  try {
    const st=lstatSync(p);
    if(st.isSymbolicLink()) return row(id,'skill-link',p,'OK','symlink/junction present',{target:expectedTarget});
    if(st.isDirectory()) return row(id,'skill-link',p,'OK','directory present (junction/copy)',{target:expectedTarget});
    return row(id,'skill-link',p,'WARN','exists but not directory/symlink');
  } catch { return row(id,'skill-link',p,'UNKNOWN','unable to stat'); }
}

export function inspectHarnessAssets(home=process.env.USERPROFILE||process.env.HOME||''):HarnessAssetsReport{
  const rows:HarnessAssetRow[]=[];
  const canonical = join(home,'AGENTS.md');
  const expectedCanonical = canonical;
  rows.push(exists(canonical)?row('agents.canonical','instruction',canonical,'OK','canonical user instructions',{hash:sha256(canonical)}):row('agents.canonical','instruction',canonical,'MISSING','missing'));
  rows.push(checkPointer('agents.codex', join(home,'.codex','AGENTS.md'), expectedCanonical));
  rows.push(checkPointer('agents.claude', join(home,'.claude','CLAUDE.md'), expectedCanonical));
  rows.push(checkPointer('agents.opencode', join(home,'.config','opencode','AGENTS.md'), expectedCanonical));
  rows.push(exists(join(home,'.codex','config.toml'))?row('codex.config','config',join(home,'.codex','config.toml'),'OK','present (secrets not read)'):row('codex.config','config',join(home,'.codex','config.toml'),'MISSING','missing'));
  rows.push(exists(join(home,'.claude','settings.json'))?row('claude.settings','config',join(home,'.claude','settings.json'),'OK','present'):row('claude.settings','config',join(home,'.claude','settings.json'),'MISSING','missing'));
  const pd = join(home,'.agents','standards','project-delivery','PROJECT-DELIVERY.md');
  rows.push(exists(pd)?row('project-delivery.canonical','standard',pd,'OK','canonical procedure',{hash:sha256(pd)}):row('project-delivery.canonical','standard',pd,'MISSING','missing'));
  rows.push(...checkSame([
    {id:'project-delivery.skill.agents',kind:'skill',path:join(home,'.agents','skills','project-delivery-standard','SKILL.md')},
    {id:'project-delivery.skill.codex',kind:'skill',path:join(home,'.codex','skills','project-delivery-standard','SKILL.md')},
    {id:'project-delivery.skill.claude',kind:'skill',path:join(home,'.claude','skills','project-delivery-standard','SKILL.md')},
  ]));
  const ctx = join(home,'.agents','standards','context-sharing');
  for (const [id,rel] of [['context.spec','SPEC.md'],['context.taskspace','TASK-SPACE.md'],['context.readme','README.md'],['context.tool.taskspace','tools/task-space.mjs'],['context.tool.store','tools/context-store.mjs']] as const){
    const p=join(ctx,rel); rows.push(exists(p)?row(id,'context-sharing',p,'OK','present',{hash:sha256(p)}):row(id,'context-sharing',p,'MISSING','missing'));
  }
  const storeRoot = process.env.UAH_CONTEXT_STORE || join(home,'.uah','context-store');
  rows.push(exists(storeRoot)?row('context.store.root','context-store',storeRoot,'OK','local store root exists'):row('context.store.root','context-store',storeRoot,'WARN','not initialized yet (normal before first use)'));
  rows.push(exists(join(storeRoot,'context-store.sqlite'))?row('context.store.sqlite','context-store',join(storeRoot,'context-store.sqlite'),'OK','sqlite canonical store exists'):row('context.store.sqlite','context-store',join(storeRoot,'context-store.sqlite'),'WARN','sqlite not created yet (normal before first use)'));
  for (const skill of ['task-space','code-literacy']){
    rows.push(exists(join(home,'.agents','skills',skill,'SKILL.md'))?row(`skill.${skill}.source`,'skill',join(home,'.agents','skills',skill,'SKILL.md'),'OK','source skill present',{hash:sha256(join(home,'.agents','skills',skill,'SKILL.md'))}):row(`skill.${skill}.source`,'skill',join(home,'.agents','skills',skill,'SKILL.md'),'MISSING','missing'));
    rows.push(checkJunction(`skill.${skill}.codex`, join(home,'.codex','skills',skill), join(home,'.agents','skills',skill)));
    rows.push(checkJunction(`skill.${skill}.claude`, join(home,'.claude','skills',skill), join(home,'.agents','skills',skill)));
    rows.push(checkJunction(`skill.${skill}.opencode`, join(home,'.config','opencode','skills',skill), join(home,'.agents','skills',skill)));
  }
  const hclh = join(home,'.agents','skills','code-literacy','tools','hclh-tools.mjs');
  rows.push(exists(hclh)?row('code-literacy.hclh','tool',hclh,'OK','present',{hash:sha256(hclh)}):row('code-literacy.hclh','tool',hclh,'MISSING','missing'));
  const wsCandidates = [join(home,'Development','Tools','ws','ws.cmd'), 'F:/Development/Tools/ws/ws.cmd', '/mnt/f/Development/Tools/ws/ws.cmd'];
  const regCandidates = [join(home,'Development','Registry','projects.json'), 'F:/Development/Registry/projects.json', '/mnt/f/Development/Registry/projects.json'];
  const wsPath = wsCandidates.find(exists);
  const regPath = regCandidates.find(exists);
  rows.push(wsPath ? row('ws','workspace',wsPath,'OK','present') : row('ws','workspace',wsCandidates[0],'WARN','optional tool not found (normal if not using ws)'));
  rows.push(regPath ? row('registry','workspace',regPath,'OK','present') : row('registry','workspace',regCandidates[0],'WARN','optional registry not found (normal if not using this layout)'));
  return {root:home, generatedAt:new Date().toISOString(), rows, summary:{
    ok:rows.filter(r=>r.status==='OK').length,
    missing:rows.filter(r=>r.status==='MISSING').length,
    differs:rows.filter(r=>r.status==='DIFFERS').length,
    warn:rows.filter(r=>r.status==='WARN').length,
    unknown:rows.filter(r=>r.status==='UNKNOWN').length,
  }};
}
