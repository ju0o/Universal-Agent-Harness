import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { runManaged } from '../runtime/managed-process.js';
import { resolveExecutable } from '../runtime/providers.js';
import { isolatedEnv } from '../runtime/process.js';

const base=resolve('.qa/followup-opencode');mkdirSync(base,{recursive:true});
const run=mkdtempSync(join(base,'attempt-')),home=join(run,'home'),workspace=join(run,'workspace'),control=join(run,'control');
for(const dir of [home,workspace,control,join(home,'tmp')])mkdirSync(dir,{recursive:true});
const env={...isolatedEnv(home),XDG_STATE_HOME:join(home,'state'),TEMP:join(home,'tmp'),TMP:join(home,'tmp'),APPDATA:home,LOCALAPPDATA:home,OPENCODE_CONFIG_DIR:join(home,'config'),OPENCODE_DISABLE_PROJECT_CONFIG:'1',OPENCODE_DISABLE_AUTOUPDATE:'1',OPENCODE_PURE:'1',OPENCODE_PERMISSION:'{"*":"deny"}',OPENCODE_CONFIG_CONTENT:JSON.stringify({$schema:'https://opencode.ai/config.json',plugin:[],mcp:{},instructions:[],permission:{'*':'deny'}})};
const command=resolveExecutable('opencode');
const paths=await runManaged(command,['debug','paths','--pure'],{cwd:workspace,controlRoot:control,env,timeoutMs:20_000});
const models=await runManaged(command,['models','opencode','--pure'],{cwd:workspace,controlRoot:control,env,timeoutMs:30_000});
const evidence={at:new Date().toISOString(),scope:'actual installed CLI; fresh config/data/cache/state/temp; no auth copied',paths:{code:paths.exitCode,reason:paths.reason,allExited:paths.allExited,stdout:paths.stdout.replaceAll(run,'<isolated>')},models:{code:models.exitCode,reason:models.reason,allExited:models.allExited,stdout:models.stdout.slice(0,12000),stderr:models.stderr.slice(0,2000)},runDirectory:run};
writeFileSync(join(base,'discovery.json'),JSON.stringify(evidence,null,2));
console.log(JSON.stringify(evidence,null,2));
// No remote inference yet: a discovered model alone is not authorization/configuration validation.
