"""Approved Project 6 only; update existing UAH cards, never create or complete cards."""
import json, subprocess, pathlib, datetime
project='PVT_kwHODH5ExM4Btah1'
root=pathlib.Path('docs/final-stabilization/final-evidence')
def gql(query,variables=None):
    p=subprocess.run(['gh','api','graphql','--input','-'],input=json.dumps({'query':query,'variables':variables or {}}),text=True,encoding='utf-8',capture_output=True,check=True)
    obj=json.loads(p.stdout)
    if obj.get('errors'): raise RuntimeError('GraphQL operation failed; no credentials exported')
    return obj['data']
query='query { node(id:"'+project+'") { ... on ProjectV2 { id title public fields(first:30) { nodes { ... on ProjectV2Field {id name dataType} } } items(first:30) { nodes { id content { ... on Issue {number url repository {nameWithOwner}} } fieldValues(first:30) { nodes { ... on ProjectV2ItemFieldTextValue {text field {... on ProjectV2Field {name}}} ... on ProjectV2ItemFieldSingleSelectValue {name field {... on ProjectV2SingleSelectField {name}}} } } } } } } }'
before=gql(query)['node']
assert before['id']==project and before['public'] is False and before['title']=='UAH Integration Test 2026-11-27'
def values(item): return {v['field']['name']:v.get('text',v.get('name')) for v in item['fieldValues']['nodes'] if 'field' in v}
def target(item): return item.get('content',{}).get('repository',{}).get('nameWithOwner')=='ju0o/Universal-Agent-Harness'
items={i['content']['number']:i for i in before['items']['nodes'] if target(i)}
assert set(items)==set(range(1,10)) and len(before['items']['nodes'])==12
fields={f['name']:f['id'] for f in before['fields']['nodes'] if f.get('dataType')=='TEXT'}
checks={1:'전체 자동 검사와 실제 26회 완료; 일부 인증·답변 대기',2:'실제 실행·터미널 매핑 검증, 외부 전체 검토 대기',3:'실제 PTY·페이지·접속 검증; 좁은 Graph 긴 행 제한',4:'실제 QA 실패→수정, ACK·다음 실행 구분 확인',5:'독립 정리 리뷰·보존 회귀 및 최종 잔류 재조회 완료',6:'실제 PowerShell의 wsl 접속·Linux 경로 확인',7:'세 호스트 Codex 검증; 원격 Claude·OpenCode 미검증',8:'ASUS push/fetch 검증; Mac push·짧은 답변 대기',9:'Windows 186/221·WSL 213/221, 나머지 플랫폼 제외; 실제 26회'}
desired={n:{'담당 역할':'독립 검토 / 남은 인증 확인','실행 환경':'MainPC WSL / ASUS / Mac 테스트' if n in [1,5,7,8,9] else 'MainPC WSL / 실제 터미널','구현 상태':'검토 후보 구현됨 / 미병합','검증 상태':checks[n],'병합 상태':'미병합','배포 상태':'미배포'} for n in items}
assert all(k in fields for vals in desired.values() for k in vals)
mut='mutation($p:ID!,$i:ID!,$f:ID!,$v:String!){updateProjectV2ItemFieldValue(input:{projectId:$p,itemId:$i,fieldId:$f,value:{text:$v}}){projectV2Item{id}}}'
changed=[]
for n,item in items.items():
    for name,value in desired[n].items():
        if values(item).get(name)==value: continue
        answer=gql(mut,{'p':project,'i':item['id'],'f':fields[name],'v':value})
        assert answer['updateProjectV2ItemFieldValue']['projectV2Item']['id']==item['id']
        changed.append({'issue':n,'field':name})
        (root/'project6-review-sync-progress.json').write_text(json.dumps({'project':project,'updated':changed},ensure_ascii=False,indent=2),encoding='utf-8')
after=gql(query)['node']
actual={i['content']['number']:i for i in after['items']['nodes'] if target(i)}
assert len(after['items']['nodes'])==12 and set(actual)==set(items)
for n,item in actual.items():
    assert item['id']==items[n]['id'] and all(values(item).get(k)==v for k,v in desired[n].items())
    assert values(item).get('Status')==values(items[n]).get('Status')=='진행 중'
untouched={i['id']:values(i) for i in before['items']['nodes'] if not target(i)}
assert untouched=={i['id']:values(i) for i in after['items']['nodes'] if not target(i)}
proof={'kind':'ACTUAL_APPROVED_PROJECT6_REVIEW_FIELD_SYNC','at':datetime.datetime.now(datetime.timezone.utc).isoformat(),'source':'8e913a63b60428e425d9fe5784dc7c5b8100817c','project':project,'status':'PASS','updatedFields':len(changed),'createdCards':0,'totalCards':12,'existingTestCardsUnchanged':True,'scope':'Review reporting via explicit API; not evidence of a new Controller-driven board lifecycle','cards':[{'issue':n,'id':i['id'],'fields':values(i)} for n,i in actual.items()]}
(root/'project6-review-sync.json').write_text(json.dumps(proof,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps({'status':'PASS','updatedFields':len(changed),'cards':len(actual),'createdCards':0}))
