import {join} from 'node:path';
import {writeFileSync} from 'node:fs';
const release=process.env.UAH_RELEASE,{accounts,withAccountLock,environmentRoot}=await import(release+'/dist/runtime/environment-cli.js'),{runAuthProcess}=await import(release+'/dist/runtime/auth-process.js'),{goCredential}=await import(release+'/dist/runtime/opencode-go.js');
const manager=await accounts();
await withAccountLock('opencode-personal',async()=>{
 await manager.setModel('opencode-personal','opencode-go/mimo-v2.6-flash');
 const profile=await manager.check('opencode-personal',async plan=>{const r=await runAuthProcess(plan.command,plan.args,{cwd:plan.cwd,env:plan.env,proofRoot:join(environmentRoot(),'auth-proofs'),timeoutMs:plan.timeoutMs,maxBytes:plan.maxOutputBytes});return {exitCode:r.exitCode,stdout:r.stdout,stderr:r.stderr};});
 if(profile.status.authentication!=='authenticated'||profile.status.quota!=='available')throw Error('Go live authentication/allowance unavailable');
 const plan=await manager.authPlan('opencode-personal','check');
 const r=await runAuthProcess('opencode',['models','opencode-go'],{cwd:plan.cwd,env:{...plan.env,OPENCODE_API_KEY:goCredential(profile.home),OPENCODE_CONFIG_CONTENT:JSON.stringify({enabled_providers:['opencode-go'],plugin:[],mcp:{}})},proofRoot:join(environmentRoot(),'auth-proofs'),timeoutMs:20000,maxBytes:65536});
 const models=r.stdout.split(/\r?\n/).filter(x=>/^opencode-go\/[a-z0-9._-]+$/i.test(x));
 const evidence={at:new Date().toISOString(),kind:'ACTUAL_GO_PROFILE_AUTH_AND_NATIVE_CATALOG',source:release.split('/').at(-1),authentication:profile.status.authentication,quota:profile.status.quota,model:profile.model,catalogExit:r.exitCode,modelInCatalog:models.includes(profile.model),models,allExited:r.allExited,modelCalls:0,credentialCopied:false};
 writeFileSync('/mnt/f/Universal-Agent-Harness/docs/cli-environment/evidence/opencode-go-ready.json',JSON.stringify(evidence,null,2));console.log(evidence);if(!evidence.modelInCatalog)process.exitCode=1;
});
