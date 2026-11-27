// Explicit approved-test writes only, using the new WSL host-local GH profile.
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {accounts,environmentRoot} from '../dist/runtime/environment-cli.js';
import {accountBlockReason} from '../dist/runtime/accounts.js';
import {withGitHubProfile} from '../dist/runtime/profile-github.js';
import {Store} from '../dist/runtime/store.js';
import {GitHubOutbox} from '../dist/runtime/github.js';
const [configPath,output]=process.argv.slice(2);if(!configPath||!output)throw Error('approved config and evidence path required');
const config=JSON.parse(readFileSync(configPath,'utf8').replace(/^\uFEFF/,'')),repo='ju0o/uah-integration-test-20261127',project='PVT_kwHODH5ExM4Btah1';
if(config.repo!==repo||config.project!==project||config.policy.testRepositories.length!==1||config.policy.testRepositories[0]!==repo||config.policy.testProjects.length!==1||config.policy.testProjects[0]!==project)throw Error('explicit approved test scope required');
const manager=await accounts(),profile=(await manager.list()).find(p=>p.id==='github-personal'),block=profile?accountBlockReason(profile.status):'missing-profile';
if(block){writeFileSync(resolve(output),JSON.stringify({kind:'ACTUAL_WSL_GITHUB_PROFILE',status:'BLOCKED',reason:block,apiCalls:0,writes:0},null,2));process.exitCode=2;}else{
 const root=mkdtempSync(join(environmentRoot(),'tests/github-profile-')),store=new Store(join(root,'state.db'));
 try{await withGitHubProfile('github-personal',config.policy,async transport=>{
  const binding=config.bindings.a,base={kind:'card',repo,project,content:binding.content,field:binding.field},done={...base,option:binding.options.done},running={...base,option:binding.options.running};
  // Preserve the known completed test card; refuse an unexpected current state.
  if(!await transport.find('preflight',done))throw Error('test card changed since approved baseline; no writes');
  const box=new GitHubOutbox(store,config.policy,transport);let moved=false,drift=false,recovered=false,duplicate=false;
  try{
   box.enqueue('wsl-running',running);await box.flush();moved=await transport.find('read-running',running);
   box.enqueue('wsl-done',done);await box.flush();
   await transport.apply('controlled-test-drift',running);drift=await transport.find('read-drift',running);
   await box.flush();recovered=await transport.find('read-recovered',done);
   const count=store.db.prepare('SELECT count(*) n FROM outbox').get().n;box.enqueue('wsl-done',done);duplicate=store.db.prepare('SELECT count(*) n FROM outbox').get().n===count;
  }finally{if(!await transport.find('restore-check',done))await transport.apply('restore-approved-test-card',done);}
  const finalVerified=await transport.find('final-read',done);
  const evidence={kind:'ACTUAL_WSL_GITHUB_PROFILE',status:moved&&drift&&recovered&&duplicate&&finalVerified?'PASS':'FAIL',repo,project,moved,controlledDrift:drift,recovered,duplicateOutboxPrevented:duplicate,finalVerified,issueCreated:0,prCreated:0,imageUploaded:0,sourcePushed:false};
  writeFileSync(resolve(output),JSON.stringify(evidence,null,2));console.log(JSON.stringify(evidence));if(evidence.status!=='PASS')process.exitCode=1;
 });}finally{store.close();}
}
