import subprocess,re,json,pathlib
root=pathlib.Path('F:/Universal-Agent-Harness');base='093edc8875017ca1a8bba299b9dea9600a7d78a4'
def git(*args):return subprocess.check_output(['git','-C',str(root),*args]).decode('utf-8')
def cases(ref):
    files=[x for x in git('ls-tree','-r','--name-only',ref,'evals').splitlines() if x.endswith('.test.ts')]
    result=[]
    for f in files:
        data=git('show',ref+':'+f)
        result.extend({'file':f,'name':m.group(2)} for m in re.finditer(r'''\btest\(\s*(['"])(.*?)\1\s*,''',data))
    return result
before=cases(base);after=cases('HEAD');names={x['name'] for x in after};missing=[x for x in before if x['name'] not in names]
data={'baseline':base,'source':git('rev-parse','HEAD').strip(),'baselineCases':len(before),'currentCases':len(after),'retainedByName':len(before)-len(missing),'missing':missing,'baselineCaseNames':before,'note':'Test names and existence verified; execution results remain in raw platform TAP. Not every platform can run every POSIX/Windows test.'}
(root/'docs/cli-environment/evidence/regression-preservation.json').write_text(json.dumps(data,ensure_ascii=False,indent=2),encoding='utf-8')
print({k:v for k,v in data.items() if k!='baselineCaseNames'})
