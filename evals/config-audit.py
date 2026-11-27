import os, json, hashlib, pathlib, tomllib, datetime
home=pathlib.Path(os.environ['USERPROFILE'])
runtime=pathlib.Path(os.environ['CODEX_HOME'])
def sha(b): return hashlib.sha256(b).hexdigest()
def flatten(x,p=()):
    out={}
    if isinstance(x,dict):
        for k,v in x.items(): out.update(flatten(v,p+(k,)))
    else: out[p]=x
    return out
def safe(k,v):
    if isinstance(v,(bool,int,float)) or v is None:return v
    if k[-1] in ('model','model_reasoning_effort','approval_policy','sandbox_mode','trust_level','sandbox'):return v
    return {'redacted':True,'sha256':sha(json.dumps(v,sort_keys=True).encode())}
rows=[]
for label,path in [('codex_config',home/'.codex/config.toml'),('runtime_codex_config',runtime/'config.toml')]:
    before=path.with_suffix('.toml.bak').read_bytes();after=path.read_bytes()
    a=flatten(tomllib.loads(before.decode('utf-8-sig')));b=flatten(tomllib.loads(after.decode('utf-8-sig')))
    diffs=[]
    for key in sorted(a.keys()|b.keys()):
        if a.get(key)!=b.get(key):
            display=list(key)
            if key[0]=='projects':display[1]='<project:'+sha(key[1].encode())[:12]+'>'
            diffs.append({'key':display,'before':safe(key,a.get(key)),'after':safe(key,b.get(key))})
    rows.append({'category':label,'path':str(path),'beforeSha256':sha(before),'afterSha256':sha(after),'beforeTime':datetime.datetime.fromtimestamp(path.with_suffix('.toml.bak').stat().st_mtime,datetime.timezone.utc).isoformat(),'afterTime':datetime.datetime.fromtimestamp(path.stat().st_mtime,datetime.timezone.utc).isoformat(),'differences':diffs})
baseline=json.loads((runtime/'.orca-config-settings-baseline.json').read_text())
print(json.dumps({'files':rows,'orcaBaselineSettingKeys':list(baseline.get('settings',{}))},ensure_ascii=False,indent=2))
