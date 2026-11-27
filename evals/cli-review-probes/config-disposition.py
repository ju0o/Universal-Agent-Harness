import pathlib,os,json,tomllib,hashlib,datetime
root=pathlib.Path('F:/Universal-Agent-Harness')
diff=json.loads((root/'docs/cli-environment/evidence/config-backup-diff.json').read_text(encoding='utf-8-sig'))
initial=json.loads((root/'.qa/cli-environment/environment-before.json').read_text(encoding='utf-8-sig'))
rows=[]
for row in diff['files']:
    config=tomllib.loads(pathlib.Path(row['path']).read_text(encoding='utf-8-sig'))
    changed=[]
    for item in row['differences']:
        key=item['key']; owned=None
        if key[0]=='projects':
            matches=[p for p in config.get('projects',{}) if '<project:'+hashlib.sha256(p.encode()).hexdigest()[:12]+'>'==key[1]]
            owned=bool(matches and any('uah-' in p.lower() or 'universal-agent-harness' in p.lower() for p in matches))
        changed.append({'key':key,'ownedHarnessWorkspace':owned,'classification':'project trust setting, not a usage counter' if key[0]=='projects' else 'configuration setting'})
    rows.append({'category':row['category'],'backupMatchesTaskInitialHash':row['beforeSha256'].upper()==initial[row['category']],'changes':changed})
e={'at':datetime.datetime.now(datetime.timezone.utc).isoformat(),'status':'PARTIAL_CAUSE_IDENTIFIED','backupToCurrent':rows,'writer':'Not established; no process-level file write audit available','baselineLimit':'Only hashes were captured initially. Current .bak does not necessarily represent that baseline; full turn delta cannot be reconstructed.','impact':'Added trusted workspace can run without a new trust prompt. No claim that this is merely normal CLI usage-state bookkeeping.','priorDisplayModeChange':'Previous evidence remains in docs/stabilization; current backup diff does not re-prove that earlier event.','restored':False,'harnessDirectGlobalConfigWrite':False}
(root/'docs/cli-environment/evidence/config-investigation.json').write_text(json.dumps(e,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps(e,ensure_ascii=False))
