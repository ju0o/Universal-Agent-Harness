import { existsSync, lstatSync, realpathSync, rmSync, readFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { Store } from './store.js';
import { within } from './context.js';
import { invariant, type Resource } from './types.js';

export function ownedTemp(store:Store,task:string,root:string) {
  const t=store.task(task);invariant(t.lease&&t.state==='running','task is not running');
  const path=mkdtempSync(join(realpathSync(root),'uah-')),identity=randomUUID();
  writeFileSync(join(path,'.uah-owner'),identity,{flag:'wx'});
  const resource:Resource={id:randomUUID(),task,lease:t.lease,kind:'temp',path,identity,status:'owned'};
  store.own(resource);return resource;
}

function requireOwnership(store:Store,r:Resource) {
  const recorded=store.resources(r.task).find(x=>x.id===r.id);
  invariant(recorded && recorded.status==='owned' && ['task','lease','kind','path','identity'].every(key=>recorded[key as keyof Resource]===r[key as keyof Resource]),'resource ownership mismatch');
  invariant(store.task(r.task).lease===r.lease,'resource lease no longer current');
}

export function cleanupFile(store:Store,r:Resource,ownedRoot:string) {
  requireOwnership(store,r);
  invariant(r.kind==='temp'&&r.status==='owned','not an owned temporary resource');
  if(!existsSync(r.path)) {store.releaseResource(r.id,r.identity,'released');return;}
  const path=within(ownedRoot,r.path);
  invariant(!lstatSync(r.path).isSymbolicLink() && realpathSync(r.path)===path,'symlink cleanup refused');
  invariant(readFileSync(join(path,'.uah-owner'),'utf8')===r.identity,'identity mismatch');
  rmSync(path,{recursive:true}); store.releaseResource(r.id,r.identity,'released');
}
export function cleanupWorktree(store:Store,r:Resource,repository:string,reviewed:boolean) {
  requireOwnership(store,r);
  invariant(r.kind==='worktree'&&r.status==='owned','not an owned worktree');
  invariant(reviewed,'review evidence required');
  const run=(args:string[])=>execFileSync('git',args,{cwd:repository,encoding:'utf8',windowsHide:true}).trim();
  invariant(realpathSync(r.path)===resolve(r.path),'canonical worktree path required');
  const head=execFileSync('git',['-C',r.path,'rev-parse','HEAD'],{encoding:'utf8',windowsHide:true}).trim();
  invariant(head===r.identity,'worktree commit changed');
  const status=execFileSync('git',['-C',r.path,'status','--porcelain=v1','--untracked-files=all','--ignored'],{encoding:'utf8',windowsHide:true}).trim();
  const unpublished=execFileSync('git',['-C',r.path,'rev-list','HEAD','--not','--remotes'],{encoding:'utf8',windowsHide:true}).trim();
  if(status||unpublished) {store.releaseResource(r.id,r.identity,'preserved');store.event(r.task,'worktree_preserved',{path:r.path,reason:status?'dirty/ignored files':'unpublished commits'});return 'preserved';}
  const inventory=run(['worktree','list','--porcelain']);
  invariant(inventory.split('\n').some(x=>x===`worktree ${r.path.replaceAll('\\','/')}`),'worktree not registered');
  run(['worktree','remove',r.path]); invariant(!existsSync(r.path),'worktree still exists');store.releaseResource(r.id,r.identity,'released');return 'released';
}
