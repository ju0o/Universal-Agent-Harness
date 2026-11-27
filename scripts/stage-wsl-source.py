"""Copy only source into the new, task-owned WSL checkout. Never copy auth/state/logs."""
import hashlib,json,pathlib,subprocess,tarfile
root=pathlib.Path(__file__).resolve().parents[1]
archive=root/'.qa/cli-environment/source-snapshot.tar'
files=[]
for folder in ['runtime','evals','scripts']:
    files += [p for p in (root/folder).rglob('*') if p.is_file() and p.suffix in ['.ts','.mjs','.cs','.ps1','.sh','.py','.json']]
files += [root/p for p in ['package.json','package-lock.json','tsconfig.json']]
with tarfile.open(archive,'w') as tar:
    for p in files: tar.add(p,arcname=p.relative_to(root),recursive=False)
manifest=[{'path':p.relative_to(root).as_posix(),'sha256':hashlib.sha256(p.read_bytes()).hexdigest()} for p in files]
(archive.parent/'snapshot-manifest.json').write_text(json.dumps(manifest,indent=2))
command='test "$(git -C /home/uah/src/Universal-Agent-Harness remote get-url origin)" = /mnt/f/Universal-Agent-Harness/.qa/cli-environment/baseline.bundle && tar -xf /mnt/f/Universal-Agent-Harness/.qa/cli-environment/source-snapshot.tar -C /home/uah/src/Universal-Agent-Harness'
subprocess.run(['wsl.exe','-d','UAH-Ubuntu-24.04','-u','uah','--exec','/bin/bash','-c',command],check=True)
print('Source snapshot copied; provenance manifest retained. Final review uses committed source.')
