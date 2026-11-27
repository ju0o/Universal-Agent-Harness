import {writeFileSync} from 'node:fs';
const {accounts}=await import(process.env.UAH_RELEASE+'/dist/runtime/environment-cli.js'),{goCredential}=await import(process.env.UAH_RELEASE+'/dist/runtime/opencode-go.js');
const manager=await accounts(),profile=(await manager.list()).find(p=>p.id==='opencode-personal');
const r=await fetch('https://opencode.ai/console/api/v1/models',{headers:{Authorization:'Bearer '+goCredential(profile.home)},redirect:'error',signal:AbortSignal.timeout(15000)});
const data=await r.json(),go=data['opencode-go'];
const e={kind:'ACTUAL_OPENCODE_CONSOLE_PERMITTED_MODELS',httpStatus:r.status,goPresent:!!go,models:go?.models?Object.keys(go.models).filter(s=>/^[a-z0-9._-]+$/i.test(s)):[],modelCalls:0,accessSettingsChanged:false};
writeFileSync('/mnt/f/Universal-Agent-Harness/docs/cli-environment/evidence/opencode-permitted-models.json',JSON.stringify(e,null,2));console.log(e);
