import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,existsSync,rmSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';
import {Store} from '../runtime/store.js';
import {applyCleanup} from '../runtime/cleanup-inspector.js';
function fixture(){const root=mkdtempSync(join(tmpdir(),'uah-worktree-inspect-')),repo=join(root,'repo'),tree=join(root,'tree'),file=join(root,'state.db');
 const git=(args:string[])=>execFileSync('git',['-c','core.hooksPath='+join(root,'no-hooks'),'-c','user.name=UAH Fixture','-c','user.email=test@invalid',...args],{encoding:'utf8',windowsHide:true,env:{...process.env,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:join(root,'no-config')}}).trim();
 git(['init','--quiet',repo]);writeFileSync(join(repo,'app.txt'),'baseline');git(['-C',repo,'add','app.txt']);git(['-C',repo,'commit','--quiet','--no-gpg-sign','-m','baseline']);const head=git(['-C',repo,'rev-parse','HEAD']);git(['-C',repo,'update-ref','refs/remotes/synthetic/main',head]);git(['-C',repo,'worktree','add','--quiet','--detach',tree,head]);
 const store=new Store(file);store.project('p',repo);store.add({id:'t',project:'p',issue:'mock:wt',prompt:'test'});store.acquireController('c');const t=store.claim('c')!;store.own({id:'wt',task:t.id,lease:t.lease!,kind:'worktree',identity:head,path:resolve(tree)});
 const done=()=>store.result({taskId:t.id,lease:t.lease!,role:t.role,outcome:'pass',changedFiles:[],commits:[],checks:[],failure:null,nextAction:'continue',cost:0,session:null});
 return {root,repo,tree,file,store,done,close(){store.close();rmSync(root,{recursive:true,force:true});}};}
test('worktree review flag never removes a running task workspace',()=>{const f=fixture();try{applyCleanup(f.file,['wt'],{reviewed:true,repository:f.repo});assert.equal(existsSync(f.tree),true);assert.equal(f.store.resources()[0].status,'owned');}finally{f.close();}});
test('dirty completed worktree stays recoverable and returns resource slot',()=>{const f=fixture();try{writeFileSync(join(f.tree,'app.txt'),'uncommitted change');f.done();applyCleanup(f.file,['wt'],{reviewed:true,repository:f.repo});assert.equal(readFileSync(join(f.tree,'app.txt'),'utf8'),'uncommitted change');assert.equal(f.store.resources()[0].status,'preserved');f.store.finishCleanup('t');assert.equal(f.store.task('t').state,'ready');}finally{f.close();}});
test('reviewed clean published synthetic worktree is removed and rechecked',()=>{const f=fixture();try{f.done();applyCleanup(f.file,['wt'],{reviewed:true,repository:f.repo});assert.equal(existsSync(f.tree),false);assert.equal(f.store.resources()[0].status,'released');}finally{f.close();}});
