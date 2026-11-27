import {join,resolve} from 'node:path';
import {writeFileSync} from 'node:fs';
import {HostRegistry,hostCommand} from '../dist/runtime/hosts.js';
import {inspectHost} from '../dist/runtime/host-inspector.js';
import {ProcessRunner} from '../dist/runtime/process.js';
import {environmentRoot} from '../dist/runtime/environment-cli.js';
const [sha,out]=process.argv.slice(2),base=environmentRoot(),registry=new HostRegistry(join(base,'hosts'));
const hosts=['main','asus','mac'].map(name=>{const old=registry.get('native-'+name+'-48982897'),h={...old,id:'inspect-'+name+'-'+sha.slice(0,8),root:old.root.replace(/[a-f0-9]{40}$/,sha)};registry.add(h);return h;});
const results=await Promise.all(hosts.map(async h=>{
 const inspection=await inspectHost(h),version=await registry.inspect(h);let otherProviders=[];
 if(h.kind==='ssh')for(const profile of ['claude-personal','opencode-personal']){
  const call=hostCommand(h,[join(h.root,'dist/runtime/cli.js'),'accounts','check',profile]),r=await new ProcessRunner().run(call.command,call.args,{cwd:resolve('.'),timeoutMs:35000,maxBytes:65536});
  try{const p=JSON.parse(r.stdout);otherProviders.push({profile,authentication:p.status.authentication,source:p.status.source,quota:p.status.quota,exit:r.code,actualModelExecution:false});}catch{otherProviders.push({profile,status:'unknown',exit:r.code,rawOutputWithheld:true});}
 }
 return {...inspection,version,otherProviders};
}));
writeFileSync(resolve(out),JSON.stringify({kind:'ACTUAL_READONLY_THREE_HOST_INSPECTION',source:sha,hosts:results},null,2));console.log(JSON.stringify(results.map(h=>({host:h.host,connection:h.connection,commit:h.version.commit,jobs:h.jobs?.length,worktrees:h.worktrees?.length,locks:h.locks?.length,otherProviders:h.otherProviders}))));
