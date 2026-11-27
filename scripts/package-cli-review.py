"""Export committed source and public evidence; never walk private runtime directories."""
import argparse, hashlib, io, json, pathlib, re, subprocess, zipfile

p=argparse.ArgumentParser()
p.add_argument('--commit',required=True);p.add_argument('--target',required=True)
p.add_argument('--previous',default='093edc8875017ca1a8bba299b9dea9600a7d78a4')
p.add_argument('--installation',help='Post-commit verification of the three installed release SHAs; no credentials')
p.add_argument('--report-root',default='docs/cli-environment',help='Committed review document directory')
p.add_argument('--extra-manifest',help='Committed additional evidence manifest with paths relative to its directory')
a=p.parse_args();target=pathlib.Path(a.target).resolve()
if target.exists():raise SystemExit('Existing review package preserved; choose a new name')
root=pathlib.Path(__file__).resolve().parents[1]
def git(*args):return subprocess.check_output(['git','-C',str(root),*args])
commit=git('rev-parse','--verify',a.commit+'^{commit}').decode().strip()
previous=git('rev-parse','--verify',a.previous+'^{commit}').decode().strip()
# Windows autocrlf can affect archive output. Override only this Git invocation.
archive=zipfile.ZipFile(io.BytesIO(git('-c','core.autocrlf=false','-c','core.eol=lf','archive','--format=zip',commit)))
tree=[]
for entry in git('ls-tree','-r','-z',commit).split(b'\0'):
    if not entry:continue
    meta,name=entry.split(b'\t',1);mode,kind,oid=meta.split()
    if kind!=b'blob':raise SystemExit('Unsupported non-blob source entry')
    tree.append((name.decode('utf-8'),oid))
blob_output=subprocess.check_output(['git','-C',str(root),'cat-file','--batch'],input=b''.join(oid+b'\n' for _,oid in tree))
blobs={};offset=0
for name,oid in tree:
    end=blob_output.index(b'\n',offset);actual,kind,size=blob_output[offset:end].split();size=int(size)
    if actual!=oid or kind!=b'blob':raise SystemExit('Git blob verification failed')
    offset=end+1;blobs[name]=blob_output[offset:offset+size];offset+=size+1
if {e.filename for e in archive.infolist() if not e.is_dir()}!=set(blobs):raise SystemExit('Archive source file set differs from committed tree')
forbidden=re.compile(r'(^|/)(\.git|\.qa|\.harness|node_modules|\.env(?:\..*)?|auth\.json|hosts\.yml|\.credentials\.json|id_ed25519)(/|$)')
secret=re.compile(rb'(?:sk-(?:proj|ant)-[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|-----BEGIN (?:RSA |OPENSSH |EC )?PRIVATE KEY-----|Bearer [A-Za-z0-9_.-]{20,}|eyJ[A-Za-z0-9_-]{30,}\.[A-Za-z0-9_-]{20,}\.)')
files=[];entries={}
for entry in archive.infolist():
    if entry.is_dir():continue
    name=entry.filename
    if forbidden.search(name):raise SystemExit('Forbidden committed path: '+name)
    data=archive.read(name)
    if data!=blobs[name]:raise SystemExit('Archive differs from committed blob: '+name)
    if pathlib.PurePosixPath(name).suffix.lower() not in ['.png','.jpg','.jpeg','.gif','.woff','.woff2','.mp4','.zip'] and secret.search(data):
        raise SystemExit('Sensitive pattern requires inspection (value withheld): '+name)
    entries['source/'+name]=data
    files.append({'path':name,'bytes':len(data),'sha256':hashlib.sha256(data).hexdigest()})
evidence_manifest=json.loads(entries['source/docs/cli-environment/evidence/source-manifest.json'])
for evidence in evidence_manifest['evidence']:
    data=entries['source/docs/cli-environment/evidence/'+evidence['path']]
    if hashlib.sha256(data).hexdigest()!=evidence['sha256']:raise SystemExit('Evidence manifest mismatch: '+evidence['path'])
extra_count=0
if a.extra_manifest:
    extra=json.loads(entries['source/'+a.extra_manifest])
    directory=pathlib.PurePosixPath(a.extra_manifest).parent
    for item in extra['evidence']:
        name=str(directory/item['path'])
        data=entries['source/'+name]
        if hashlib.sha256(data).hexdigest()!=item['sha256']:raise SystemExit('Extra evidence manifest mismatch: '+name)
        extra_count+=1
if 'source/'+a.report_root+'/REPORT.md' not in entries:raise SystemExit('Committed report missing')
installation=None
if a.installation:
    installation=json.loads(pathlib.Path(a.installation).read_text(encoding='utf-8'))
    if set(installation)!={'sourceCommit','checkedAt','hosts'} or installation['sourceCommit']!=commit:
        raise SystemExit('Installation attestation does not match archive source')
    if not isinstance(installation['checkedAt'],str) or not re.fullmatch(r'[0-9T:.Z+\-]{20,35}',installation['checkedAt']):
        raise SystemExit('Invalid installation timestamp')
    hosts=installation['hosts']
    if not isinstance(hosts,list) or len(hosts)!=3 or {h.get('host') for h in hosts}!={'main','asus','mac'}:
        raise SystemExit('Three explicit host attestations required')
    for h in hosts:
        if set(h)!={'host','sourceCommit','reachable','buildPresent'} or h['sourceCommit']!=commit or h['reachable'] is not True or h['buildPresent'] is not True:
            raise SystemExit('Host version/build attestation failed')
    entries['installation-verification.json']=json.dumps(installation,ensure_ascii=False,indent=2).encode()
manifest={'sourceCommit':commit,'previous':previous,'method':'git archive with per-command LF; every entry verified against committed Git blob','privateUntrackedIncluded':False,'credentialPatternScan':'no matches','evidenceHashesVerified':len(evidence_manifest['evidence'])+extra_count,'installationSupplement':installation is not None,'files':files}
entries['package-manifest.json']=json.dumps(manifest,ensure_ascii=False,indent=2).encode()
entries['changes/source.patch']=git('diff','--no-ext-diff',previous,commit,'--','runtime','evals','scripts','agents','skills','rules','workflows','memory','templates','AGENTS.md','package.json','package-lock.json','tsconfig.json')
entries['changes/files.txt']=git('diff','--name-status',previous,commit)
entries['PACKAGE-INDEX.md']=(f'''# CLI 환경 독립 검토 — PARTIAL_FOR_REVIEW

소스 커밋: `{commit}` / 비교 기준: `{previous}`

먼저 source/{a.report_root}/REPORT.md와 REVIEW_REQUEST.md를 읽으십시오.
최신 전체 추적 소스, 테스트, 설치 스크립트, 이전 및 최신 공개 증거를 포함합니다.
package-manifest.json은 git archive 파일별 SHA-256과 크기를 기록합니다.
installation-verification.json이 있으면 커밋 이후 세 호스트의 동일 버전/빌드 존재를 확인한 비밀값 없는 보충 자료입니다.
changes/source.patch는 구현 변경, changes/files.txt는 전체 변경 파일입니다.
실행 증거가 만들어진 커밋과 최신 소스의 대응은 REPORT 및 evidence/source-manifest.json을 확인합니다.
이전 실패와 미검증 항목은 삭제하지 않았습니다. 실제 AI/API/OS와 Mock을 구분하십시오.
인증 홈, SSH private key, 전역 설정 원문, 개인 세션, DB, .qa 및 미추적 파일은 포함하지 않습니다.
이 ZIP 생성은 push·운영 적용·독립 승인·병합·배포가 아닙니다.
''').encode()
# Scan additions too: patches must not bypass the archive's exclusion check.
for name in ['changes/source.patch','changes/files.txt']:
    if secret.search(entries[name]):raise SystemExit('Sensitive pattern in change export; value withheld')
with target.open('xb') as output:
    with zipfile.ZipFile(output,'w',compression=zipfile.ZIP_DEFLATED) as z:
        for name,data in entries.items():z.writestr(name,data)
with zipfile.ZipFile(target) as z:
    for name,data in entries.items():
        if z.read(name)!=data:raise SystemExit('Export entry verification failed')
    for file in files:
        if hashlib.sha256(z.read('source/'+file['path'])).hexdigest()!=file['sha256']:raise SystemExit('Export verification failed')
print(json.dumps({'commit':commit,'path':str(target),'bytes':target.stat().st_size,'sha256':hashlib.sha256(target.read_bytes()).hexdigest(),'verifiedFiles':len(files),'credentialPatternScan':'no matches'}))
