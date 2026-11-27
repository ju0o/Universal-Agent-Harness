"""Inventory public evidence; uncertain historical source associations stay unknown."""
import hashlib, json, pathlib, re, subprocess
root=pathlib.Path(__file__).resolve().parents[1]
out=root/'docs/cli-environment/evidence'
def git(*args): return subprocess.check_output(['git','-C',str(root),*args])
core=git('rev-parse','cd8b1cbe^{commit}').decode().strip()
groups={
 '104dd5f':['codex-native-relay.json','claude-native-relay.json'],
 'cc56a46':['codex-session-resume.json','claude-session-resume.json'],
 '2653357':['three-host-live.json','asus-disconnect.json','mac-disconnect.json','linux-regression-before-protocol-fix.txt'],
 '4898289':['three-host-native-after-evidence-fix.json','windows-regression-4898289.txt'],
 '59ad07e':['three-host-native-before-evidence-fix.json','three-host-native.json'],
 '9a51d2a':['human-choice-resumed.json','mac-posix-tmux.txt','linux-regression-9a51d2a-cancel-grace.txt','windows-regression-9a51d2a.txt','github-new-wsl.json','cli-discovery.json'],
 '28c47f5':['linux-regression-28c47f5.txt','windows-cancel-grace-fixed.txt'],
 '9317502':['windows-regression-9317502.txt','linux-go-profile-regression.txt','opencode-go-ready.json'],
 '8ab19f0':['opencode-go-disabled-model.json','opencode-go-text-contract-failure.json'],
 core:['windows-regression.txt','linux-regression.txt','opencode-go-development.json','opencode-session-resume.json','opencode-handoff-contract.txt','human-receipts-postcheck.json','credential-log-scan.json'],
}
byname={name:git('rev-parse',ref+'^{commit}').decode().strip() for ref,names in groups.items() for name in names}
notes={
 'linux-modules-final.txt':'Earlier failing output despite filename; not final PASS.',
 'three-host-native.json':'Earlier failed run; nativeModelCallsConfirmed=0 is collector failure, not zero actual calls. Nine calls confirmed separately.',
 'three-host-native-before-evidence-fix.json':'Earlier failure; nine actual model calls. Zero field was an incomplete collector value.',
 'main-linux-inventory.json':'Initial CPU negative value invalid; use main-final-inventory.json.',
 'opencode-session-resume.json':'Strict string FAIL preserved; same session true, previous lease correct but separator has a space. See disposition.',
 'human-choice-resumed.json':'Earlier Store forwarding omission: four new process events absent. Independent host receipts confirmed all five; no DB history rewritten.',
}
files=[]
for p in sorted(out.iterdir()):
 if not p.is_file() or p.name=='source-manifest.json':continue
 # Stage public evidence first: hash Git's normalized committed bytes, not CRLF worktree copies.
 data=git('show',':'+p.relative_to(root).as_posix());ref=byname.get(p.name);kind=None;status=None
 if p.suffix=='.json':
  try:
   doc=json.loads(data);v=doc.get('source') if isinstance(doc,dict) else None
   if isinstance(v,str) and re.fullmatch('[0-9a-f]{40}',v):ref=v
   if isinstance(doc,dict):kind=doc.get('kind');status=doc.get('status')
  except (ValueError,UnicodeError):pass
 files.append({'path':p.name,'sha256':hashlib.sha256(data).hexdigest(),'bytes':len(data),'testedSource':ref,'sourceConfidence':'explicit execution record' if ref else 'not recorded; do not treat as final source execution','kind':kind,'reportedStatus':status,'note':notes.get(p.name)})
components=[]
for name in git('ls-tree','-r','--name-only',core,'runtime','evals','scripts').decode().splitlines():
 data=git('show',core+':'+name);components.append({'path':name,'sha256':hashlib.sha256(data).hexdigest()})
manifest={'baseline':'093edc8875017ca1a8bba299b9dea9600a7d78a4','lastRuntimeAndFullRegressionSource':core,'finalArchiveCommit':'package-manifest.json records the later exact docs/evidence/export commit','runtimeChangesAfterTestedSource':git('diff','--name-only',core,'--','runtime','evals/*.test.ts').decode().splitlines(),'evidence':files,'testedComponents':components,'limits':['Model-session private logs, auth homes, DBs and secret environment values are excluded.','Unknown historical source fields are deliberately null; not inferred from filename or current HEAD.','Archive file hashes identify actual final bytes. These hashes do not grant independent approval.']}
(out/'source-manifest.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps({'evidenceFiles':len(files),'testedSource':core,'runtimeChanges':manifest['runtimeChangesAfterTestedSource']}))
