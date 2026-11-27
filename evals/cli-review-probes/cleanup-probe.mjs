import {join} from 'node:path';
import {writeFileSync,readFileSync,existsSync} from 'node:fs';
const release=process.env.UAH_RELEASE,sha=release.split('/').at(-1),out='/mnt/f/Universal-Agent-Harness/docs/cli-environment/evidence';
const {HostRegistry,hostCommand}=await import(release+'/dist/runtime/hosts.js');
const {environmentRoot}=await import(release+'/dist/runtime/environment-cli.js');
const {ProcessRunner}=await import(release+'/dist/runtime/process.js');
const {Store}=await import(release+'/dist/runtime/store.js');
const registry=new HostRegistry(join(environmentRoot(),'hosts')),runner=new ProcessRunner();
const code=`const fs=require('fs'),p=require('path'),os=require('os'),cp=require('child_process');
const base=p.join(os.homedir(),'.local/share/uah'),tests=p.join(base,'tests'),owned=[];
for(const entry of fs.readdirSync(tests,{withFileTypes:true})){if(!entry.isDirectory()||entry.isSymbolicLink())continue;const workspace=p.join(tests,entry.name,'workspace'),marker=p.join(workspace,'.uah-test-workspace.json');if(fs.existsSync(marker)){try{if(JSON.parse(fs.readFileSync(marker)).owner==='UAH-CLI-ENV-20261127')owned.push(workspace);}catch{}}}
const active=[];let scan='';
if(process.platform==='linux'){scan='readable /proc cwd';for(const pid of fs.readdirSync('/proc').filter(x=>/^\\d+$/.test(x))){try{const cwd=fs.readlinkSync('/proc/'+pid+'/cwd');if(owned.some(root=>cwd===root||cwd.startsWith(root+'/')))active.push(Number(pid));}catch{}}}
else{scan='lsof cwd accessible to current user';const r=cp.spawnSync('/usr/sbin/lsof',['-a','-d','cwd','-Fpn'],{encoding:'utf8',timeout:20000,maxBuffer:2097152});if(![0,1].includes(r.status))throw Error('cwd scan failed');let pid;for(const line of r.stdout.split('\\n')){if(line[0]==='p')pid=Number(line.slice(1));if(line[0]==='n'&&owned.some(root=>line.slice(1)===root||line.slice(1).startsWith(root+'/')))active.push(pid);}}
const git=owned.map(root=>{const r=cp.spawnSync('git',['-C',root,'status','--porcelain'],{encoding:'utf8'}),w=cp.spawnSync('git',['-C',root,'worktree','list','--porcelain'],{encoding:'utf8'});return {fixture:p.basename(p.dirname(root)),git:r.status===0,dirty:r.status===0&&r.stdout.length>0,worktrees:r.status===0?(w.stdout.match(/^worktree /gm)||[]).length:null};});
const locks=p.join(base,'account-locks');console.log(JSON.stringify({at:new Date().toISOString(),platform:process.platform,ownedSyntheticWorkspaces:owned.length,activeWorkspaceCwdPids:active,scan,limitations:'Current-user cwd visibility, combined with receipt proofs; not a whole-host process census',accountLocks:fs.existsSync(locks)?fs.readdirSync(locks).filter(n=>n.endsWith('.lock')).length:0,git,filesDeleted:0}));`;
const probes=[];
for(const name of ['main','asus','mac']){const host=registry.get('final-'+name+'-'+sha.slice(0,8)),call=hostCommand(host,['-e',code]),r=await runner.run(call.command,call.args,{cwd:release,timeoutMs:30000,maxBytes:1048576});if(r.code!==0||r.timedOut)throw Error('cleanup probe failed '+name);probes.push({host:name,...JSON.parse(r.stdout)});}
const dbNames=['codex-relay-beOgQd/control/state.db','claude-relay-YqGUVT/control/state.db','human-jAJmQE/control/state.db','native-three-3ebf3c62-b36c-49ea-9f34-4d5bbf9a63f4-controller/controller.db','native-three-6ac521e0-d150-441f-ac5e-6b5b0c760acf-controller/controller.db'];
for(const file of ['opencode-go-resume.json','opencode-go-disabled-fixture.json','opencode-go-text-fixture.json']){
 const request=JSON.parse(readFileSync('/mnt/f/Universal-Agent-Harness/.qa/cli-environment/'+file));
 const expected=join(environmentRoot(),'tests')+'/';
 if(!request.fixture.startsWith(expected)||!/^opencode-go-[A-Za-z0-9]+$/.test(request.fixture.slice(expected.length)))throw Error('unexpected owned fixture');
 dbNames.push(request.fixture.slice(expected.length)+'/control/state.db');
}
const controllers=[];
for(const name of dbNames){const file=join(environmentRoot(),'tests',name);if(!existsSync(file))throw Error('owned DB missing');const s=new Store(file);controllers.push({fixture:name.split('/')[0],ownedResources:s.resources().filter(r=>r.status==='owned').length,states:s.tasks().map(t=>t.state),decisionsPending:s.decisions().length});s.close();}
const evidence={at:new Date().toISOString(),source:sha,status:probes.every(p=>p.activeWorkspaceCwdPids.length===0&&p.accountLocks===0)&&controllers.every(c=>c.ownedResources===0)?'PASS_WITH_PRESERVED_REVIEW_FILES':'UNRESOLVED',probes,controllers,workers:[{dispatch:'ctx_9639fbe00f50',state:'released',processAction:'closed_agent_terminal'},{dispatch:'ctx_a90d9f62acbb',state:'released',processAction:'closed_agent_terminal'}],worktrees:'Two Orca review worktrees and immutable releases intentionally retained; no unmerged work removed',blockedCache:'cleanup-preserved.json'};
writeFileSync(join(out,'cleanup-final.json'),JSON.stringify(evidence,null,2));console.log({status:evidence.status,hosts:probes.map(p=>({host:p.host,active:p.activeWorkspaceCwdPids.length,locks:p.accountLocks})),controllers:controllers.length});
