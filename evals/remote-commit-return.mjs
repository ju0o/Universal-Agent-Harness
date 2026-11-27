// Return prior actual AI changes as commits from NEW synthetic clones. Preserve originals.
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {HostRegistry,hostCommand} from '../dist/runtime/hosts.js';
import {ProcessRunner} from '../dist/runtime/process.js';
import {environmentRoot} from '../dist/runtime/environment-cli.js';
const [priorFile,evidenceFile,sha]=process.argv.slice(2),prior=JSON.parse(readFileSync(priorFile)),base=environmentRoot(),registry=new HostRegistry(join(base,'hosts')),results=[],runner=new ProcessRunner();
async function prepare(x){
 const fs=await import('node:fs'),p=await import('node:path'),cp=await import('node:child_process'),c=await import('node:crypto');
 const old=p.join(x.base,'tests',x.runId),workspace=p.join(old,'workspace'),fixture=JSON.parse(fs.readFileSync(p.join(old,'fixture.json'))),marker=JSON.parse(fs.readFileSync(p.join(workspace,'.uah-test-workspace.json'))),source=fs.readFileSync(p.join(workspace,'app.cjs'));
 if(marker.owner!=='UAH-CLI-ENV-20261127'||c.createHash('sha256').update(source).digest('hex')!==x.codeSha256)throw Error('original ownership/hash changed');
 const env={PATH:process.env.PATH,HOME:old,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null'};
 const git=(cwd,args)=>cp.execFileSync('git',['-c','core.hooksPath=/dev/null','-c','user.name=UAH Test','-c','user.email=uah-test@invalid','-C',cwd,...args],{encoding:'utf8',env,timeout:15000});
 if(git(workspace,['status','--porcelain']).trimEnd()!==' M app.cjs'||git(workspace,['rev-parse','HEAD']).trim()!==fixture.baseline)throw Error('prior fixture changed');
 const target=p.join(x.base,'tests',x.id);fs.mkdirSync(target,{mode:0o700});
 const clone=p.join(target,'workspace');git(target,['clone','--quiet','--no-hardlinks',workspace,clone]);fs.writeFileSync(p.join(clone,'app.cjs'),source);git(clone,['add','--','app.cjs']);git(clone,['commit','--quiet','--no-gpg-sign','-m','Preserve verified remote Codex app change']);
 const commit=git(clone,['rev-parse','HEAD']).trim(),bundle=p.join(target,'result.bundle');git(clone,['bundle','create',bundle,'HEAD']);
 return {commit,baseline:fixture.baseline,bundle,originalDirtyPreserved:git(workspace,['status','--porcelain']).trimEnd()===' M app.cjs',codeSha256:x.codeSha256};
}
for(const name of ['asus','mac']){
 const host=registry.get('native-'+name+'-48982897'),hostBase=host.root.split('/releases/')[0],old=prior.hosts.find(h=>h.host===name),id='return-'+name+'-'+randomUUID();
 const payload={base:hostBase,runId:prior.runId,codeSha256:old.codeSha256,id},call=hostCommand(host,['-e',`(${prepare.toString()})(JSON.parse(process.argv[1])).then(x=>console.log(JSON.stringify(x))).catch(()=>{console.error('bounded commit return failed');process.exitCode=1;});`,JSON.stringify(payload)]);
 const r=await runner.run(call.command,call.args,{cwd:resolve('.'),timeoutMs:60000});if(r.code!==0)throw Error('remote preparation failed '+name);const remote=JSON.parse(r.stdout),local=join(base,'tests',id);mkdirSync(local,{mode:0o700});
 const bundle=join(local,'result.bundle');execFileSync('scp',['-F',host.sshConfig,host.alias+':'+remote.bundle,bundle],{timeout:30000});
 const env={PATH:process.env.PATH,HOME:local,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null'},git=(args)=>execFileSync('git',['-c','core.hooksPath=/dev/null','-c','user.name=UAH Test','-c','user.email=uah-test@invalid',...args],{encoding:'utf8',env,timeout:15000});
 const checkout=join(local,'workspace');git(['clone','--quiet',bundle,checkout]);git(['-C',checkout,'checkout','--detach',remote.baseline]);git(['-C',checkout,'cherry-pick',remote.commit]);
 const got=createHash('sha256').update(readFileSync(join(checkout,'app.cjs'))).digest('hex');if(got!==old.codeSha256)throw Error('returned file mismatch');
 execFileSync(process.execPath,['-e',"const a=require('assert/strict'),m=require(process.argv[1]);a.equal(m.sum(2,3),5);a.equal(m.sum(-4,-7),-11);",join(checkout,'app.cjs')],{timeout:5000});
 results.push({host:name,...remote,bundle:undefined,returned:true,isolatedCherryPick:true,verification:'PASS',sourceUnmodified:remote.originalDirtyPreserved,operatingMerge:false,remotePush:false});
}
const evidence={kind:'ACTUAL_REMOTE_COMMIT_RETURN_AND_ISOLATED_INTEGRATION',status:'PASS',source:sha,priorActualAI:prior.commit,priorRunId:prior.runId,newModelCalls:0,results};writeFileSync(resolve(evidenceFile),JSON.stringify(evidence,null,2));console.log(JSON.stringify(evidence));
