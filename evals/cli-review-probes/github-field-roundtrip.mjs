import {readFileSync,writeFileSync} from 'node:fs';
const {withGitHubProfile}=await import(process.env.UAH_RELEASE+'/dist/runtime/profile-github.js');
const config=JSON.parse(readFileSync('/mnt/f/Universal-Agent-Harness/.qa/github-live/config.json','utf8').replace(/^\uFEFF/,'')),prior=JSON.parse(readFileSync('/mnt/f/Universal-Agent-Harness/docs/cli-environment/evidence/github-fields-reread.json'));
if(config.repo!=='ju0o/uah-integration-test-20261127'||config.project!=='PVT_kwHODH5ExM4Btah1')throw Error('unapproved scope');
const field=prior.fields.find(f=>f.name==='실행 환경'&&f.dataType==='TEXT'),value=prior.items.find(i=>i.issue===1).values.find(v=>v.field?.id===field?.id)?.text;
if(!field||typeof value!=='string')throw Error('original test field not known');
await withGitHubProfile('github-personal',config.policy,async transport=>{
 const original={kind:'field',repo:config.repo,project:config.project,content:config.bindings.a.content,field:field.id,value:{text:value}},changed={...original,value:{text:'MainPC WSL · Codex (격리 검증)'}};
 if(!await transport.find('field-preflight',original))throw Error('test field changed; no write');
 let observed=false;
 try{await transport.apply('wsl-field-roundtrip',changed);observed=await transport.find('field-reread',changed);}finally{await transport.apply('wsl-field-restore',original);}
 const restored=await transport.find('field-restored',original),e={kind:'ACTUAL_WSL_CUSTOM_FIELD_ROUNDTRIP',at:new Date().toISOString(),field:'실행 환경',issue:1,updatedAndReread:observed,restored,status:observed&&restored?'PASS':'FAIL',newFieldsCreated:0};
 writeFileSync('/mnt/f/Universal-Agent-Harness/docs/cli-environment/evidence/github-field-roundtrip.json',JSON.stringify(e,null,2));console.log(e);
});
