// Post-commit read-only attestation, packaged separately from the exact source archive.
import {join,resolve} from 'node:path';
import {writeFileSync} from 'node:fs';
const release=process.env.UAH_RELEASE,[sha,output]=process.argv.slice(2);
if(!release||!/^[a-f0-9]{40}$/.test(sha)||!output)throw Error('UAH_RELEASE, SHA and output required');
const {HostRegistry,hostCommand}=await import(release+'/dist/runtime/hosts.js');
const {environmentRoot}=await import(release+'/dist/runtime/environment-cli.js');
const {ProcessRunner}=await import(release+'/dist/runtime/process.js');
const registry=new HostRegistry(join(environmentRoot(),'hosts')),runner=new ProcessRunner(),hosts=[];
for(const name of ['main','asus','mac']){
 const old=registry.get('final-'+name+'-cd8b1cbe'),host={...old,root:old.root.replace(/[a-f0-9]{40}$/,sha)};
 const code="const fs=require('fs'),cp=require('child_process'),p=require('path'),root=process.argv[1];const s=cp.execFileSync('git',['-C',root,'rev-parse','HEAD'],{encoding:'utf8'}).trim();const wrapper=fs.readFileSync(p.join(require('os').homedir(),'.local/share/uah/bin/harness'),'utf8');console.log(JSON.stringify({sourceCommit:s,buildPresent:fs.existsSync(p.join(root,'dist/runtime/cli.js'))&&wrapper.includes(root)}));";
 const call=hostCommand(host,['-e',code,host.root]),r=await runner.run(call.command,call.args,{cwd:release,timeoutMs:20000,maxBytes:8192});
 if(r.code!==0||r.timedOut)throw Error('installation probe failed '+name);
 const result=JSON.parse(r.stdout);if(result.sourceCommit!==sha||result.buildPresent!==true)throw Error('release/wrapper mismatch '+name);
 hosts.push({host:name,sourceCommit:sha,reachable:true,buildPresent:true});
}
const evidence={sourceCommit:sha,checkedAt:new Date().toISOString(),hosts};
writeFileSync(resolve(output),JSON.stringify(evidence,null,2));console.log(JSON.stringify(evidence));
