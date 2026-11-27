"""Bootstrap direct Linux SSH with a new private key; reuse trusted Windows host keys.
Only the public key crosses hosts. Existing SSH configurations and keys are preserved.
"""
import json, pathlib, shlex, subprocess

DISTRO = 'UAH-Ubuntu-24.04'
ROOT = '/home/uah/.local/share/uah/ssh'
def run(args, data=None):
    r = subprocess.run(args, input=data, capture_output=True, text=True, encoding='utf-8', errors='replace', timeout=40)
    if r.returncode: raise RuntimeError('Command failed: '+args[0]+'; '+r.stderr[:300])
    return r.stdout
def wsl(args, data=None): return run(['wsl.exe','-d',DISTRO,'-u','uah','--exec']+args, data)

wsl(['/bin/bash','-c', 'umask 077; mkdir -p '+ROOT+'; test -f '+ROOT+'/id_ed25519 || ssh-keygen -q -t ed25519 -N "" -C UAH-CLI-ENV-20261127 -f '+ROOT+'/id_ed25519'])
public = wsl(['/bin/cat',ROOT+'/id_ed25519.pub']).strip()
assert public.startswith('ssh-ed25519 ')
config=[]; known=[]; receipts=[]
append_code="""import sys,json,pathlib,os,fcntl
d=json.load(sys.stdin);r=pathlib.Path.home()/'.ssh';r.mkdir(mode=0o700,exist_ok=True);p=r/'authorized_keys';assert not p.is_symlink()
key=d['key'];assert key.startswith('ssh-ed25519 ') and '\\n' not in key
fd=os.open(p,os.O_RDWR|os.O_CREAT|os.O_APPEND|os.O_NOFOLLOW,0o600)
with os.fdopen(fd,'r+') as f:
 fcntl.flock(f,fcntl.LOCK_EX);old=f.read()
 if key.split()[1] not in old:
  f.write('\\nno-agent-forwarding,no-X11-forwarding,no-port-forwarding '+key+'\\n');f.flush();os.fsync(f.fileno())
print(json.dumps({'publicKeyPresent':key.split()[1] in p.read_text()}))
"""
for alias in ['asus','mac']:
    settings={}
    for line in run(['ssh','-G',alias]).splitlines():
        name,_,value=line.partition(' ')
        if name in ['hostname','user','port'] and name not in settings: settings[name]=value
    assert len(settings)==3 and all('\n' not in v for v in settings.values())
    lookup=settings['hostname'] if settings['port']=='22' else '['+settings['hostname']+']:'+settings['port']
    keys=run(['ssh-keygen','-F',lookup,'-f',str(pathlib.Path.home()/'.ssh/known_hosts')])
    trusted=[line for line in keys.splitlines() if line and not line.startswith('#')]
    assert trusted, 'No pre-existing trusted host key: do not disable verification'
    known.extend(trusted)
    result=json.loads(run(['ssh','-T','-o','BatchMode=yes','-o','StrictHostKeyChecking=yes',alias,'python3 -c '+shlex.quote(append_code)],json.dumps({'key':public})))
    receipts.append({'host':alias,**result})
    config.append('Host '+alias+'\n  HostName '+settings['hostname']+'\n  User '+settings['user']+'\n  Port '+settings['port']+'\n  IdentityFile '+ROOT+'/id_ed25519\n  IdentitiesOnly yes\n  BatchMode yes\n  StrictHostKeyChecking yes\n  UserKnownHostsFile '+ROOT+'/known_hosts\n  ConnectTimeout 10\n')
for filename,content in [('config','\n'.join(config)),('known_hosts','\n'.join(dict.fromkeys(known))+'\n')]:
    wsl(['/usr/bin/python3','-c',"import pathlib,sys;p=pathlib.Path(sys.argv[1]);assert not p.is_symlink();p.write_text(sys.stdin.read());p.chmod(0o600)",ROOT+'/'+filename],content)
for result in receipts:
    result['directLinuxSsh']=wsl(['/usr/bin/ssh','-F',ROOT+'/config',result['host'],'uname -srm']).strip()
pathlib.Path('docs/cli-environment/evidence/ssh-bootstrap.json').write_text(json.dumps({'hosts':receipts,'privateKeyCopied':False,'hostVerification':'existing trusted keys, StrictHostKeyChecking=yes','existingConfigOverwritten':False},indent=2),encoding='utf-8')
print(json.dumps(receipts))
