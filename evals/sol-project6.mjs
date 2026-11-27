// Bounded, idempotent registration of the nine existing UAH WBS issues in private test Project 6.
import {execFileSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';

const repo='ju0o/Universal-Agent-Harness',project='PVT_kwHODH5ExM4Btah1';
const api=(path,body)=>JSON.parse(execFileSync('gh',['api',path,...(body?['--method','POST','--input','-']:[])],{input:body?JSON.stringify(body):undefined,encoding:'utf8',timeout:30000}));
const gql=(query,variables={})=>{const r=api('graphql',{query,variables});if(r.errors?.length)throw Error('GraphQL request failed');return r.data;};
const query=`query($id:ID!){node(id:$id){... on ProjectV2{id title public fields(first:100){nodes{... on ProjectV2Field{id name dataType} ... on ProjectV2SingleSelectField{id name options{id name}}} pageInfo{hasNextPage}} items(first:100){nodes{id content{... on Issue{id number repository{nameWithOwner}}} fieldValues(first:100){nodes{... on ProjectV2ItemFieldTextValue{text field{... on ProjectV2FieldCommon{name}}} ... on ProjectV2ItemFieldSingleSelectValue{name field{... on ProjectV2FieldCommon{name}}}} pageInfo{hasNextPage}}} pageInfo{hasNextPage}}}}}`;
const read=()=>gql(query,{id:project}).node;
const assertBoard=b=>{if(b?.id!==project||b.public||b.title!=='UAH Integration Test 2026-11-27'||b.fields.pageInfo.hasNextPage||b.items.pageInfo.hasNextPage)throw Error('unexpected project or pagination');};
let board=read();assertBoard(board);
const issues=Array.from({length:9},(_,i)=>api(`repos/${repo}/issues/${i+1}`));
if(issues.some((x,i)=>x.number!==i+1||x.pull_request||x.state!=='open'||!x.node_id))throw Error('unexpected WBS issue');
const added=[];
for(const x of issues){
 if(board.items.nodes.some(item=>item.content?.id===x.node_id))continue;
 gql('mutation($project:ID!,$content:ID!){addProjectV2ItemById(input:{projectId:$project,contentId:$content}){item{id}}}',{project,content:x.node_id});
 added.push(x.number);board=read();assertBoard(board);
}
let wbs=board.fields.nodes.find(f=>f.name==='WBS ID');
if(!wbs){gql('mutation($project:ID!){createProjectV2Field(input:{projectId:$project,dataType:TEXT,name:"WBS ID"}){projectV2Field{... on ProjectV2Field{id}}}}',{project});board=read();assertBoard(board);wbs=board.fields.nodes.find(f=>f.name==='WBS ID');}
if(wbs?.dataType!=='TEXT')throw Error('WBS ID field type changed');
const status=board.fields.nodes.find(f=>f.name==='Status'),inProgress=status?.options?.find(o=>o.name==='진행 중');
if(!status||!inProgress)throw Error('Status field changed');
const values=[];
for(const x of issues){
 const item=board.items.nodes.find(i=>i.content?.id===x.node_id);if(!item||item.fieldValues.pageInfo.hasNextPage)throw Error('issue item missing or paginated');
 const id=x.number===1?'UAH-CLI':`LIVE-${String(x.number-1).padStart(2,'0')}`;
 const actual=item.fieldValues.nodes.find(v=>v.field?.name==='WBS ID')?.text;
 if(actual!==id)gql('mutation($project:ID!,$item:ID!,$field:ID!,$value:ProjectV2FieldValue!){updateProjectV2ItemFieldValue(input:{projectId:$project,itemId:$item,fieldId:$field,value:$value}){projectV2Item{id}}}',{project,item:item.id,field:wbs.id,value:{text:id}});
 const current=item.fieldValues.nodes.find(v=>v.field?.name==='Status')?.name;
 if(current!=='진행 중')gql('mutation($project:ID!,$item:ID!,$field:ID!,$value:ProjectV2FieldValue!){updateProjectV2ItemFieldValue(input:{projectId:$project,itemId:$item,fieldId:$field,value:$value}){projectV2Item{id}}}',{project,item:item.id,field:status.id,value:{singleSelectOptionId:inProgress.id}});
 values.push({number:x.number,content:x.node_id,item:item.id,wbs:id});
}
board=read();assertBoard(board);
const verified=values.map(v=>{const item=board.items.nodes.find(i=>i.content?.id===v.content);return {...v,status:item?.fieldValues.nodes.find(f=>f.field?.name==='Status')?.name,wbsActual:item?.fieldValues.nodes.find(f=>f.field?.name==='WBS ID')?.text};});
if(verified.some(v=>v.status!=='진행 중'||v.wbs!==v.wbsActual)||board.items.nodes.length!==12)throw Error('postcondition failed');
const evidence={kind:'ACTUAL_GITHUB_PROJECT6_API',at:new Date().toISOString(),project,title:board.title,public:board.public,added,verified,existingTestIssues:[1,2,3],operatingProjectTouched:false};
writeFileSync('docs/final-stabilization/sol/project6.json',JSON.stringify(evidence,null,2));
console.log(JSON.stringify({project,added,verified}));
