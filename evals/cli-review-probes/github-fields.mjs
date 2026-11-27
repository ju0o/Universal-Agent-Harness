import {readFileSync,writeFileSync} from 'node:fs';
const {withGitHubProfile}=await import(process.env.UAH_RELEASE+'/dist/runtime/profile-github.js');
const config=JSON.parse(readFileSync('/mnt/f/Universal-Agent-Harness/.qa/github-live/config.json','utf8').replace(/^\uFEFF/,''));
if(config.repo!=='ju0o/uah-integration-test-20261127'||config.project!=='PVT_kwHODH5ExM4Btah1')throw Error('unapproved scope');
await withGitHubProfile('github-personal',config.policy,async transport=>{
 const data=await transport.graphql('query($id:ID!){node(id:$id){... on ProjectV2{id title fields(first:50){nodes{... on ProjectV2Field{id name dataType} ... on ProjectV2SingleSelectField{id name dataType options{id name}}}} items(first:10){nodes{content{... on Issue{number repository{nameWithOwner}}} fieldValues(first:30){nodes{... on ProjectV2ItemFieldTextValue{text field{... on ProjectV2FieldCommon{id name}}} ... on ProjectV2ItemFieldSingleSelectValue{name optionId field{... on ProjectV2FieldCommon{id name}}}}}}}}}}',{id:config.project});
 const project=data.node,items=project.items.nodes.filter(i=>i.content?.repository?.nameWithOwner===config.repo);
 const evidence={at:new Date().toISOString(),kind:'ACTUAL_NEW_WSL_PROJECT_FIELDS_READ',projectTitle:project.title,fields:project.fields.nodes.map(f=>({id:f.id,name:f.name,dataType:f.dataType})),items:items.map(i=>({issue:i.content.number,values:i.fieldValues.nodes.filter(x=>x.field)})),writes:0};
 writeFileSync('/mnt/f/Universal-Agent-Harness/docs/cli-environment/evidence/github-fields-reread.json',JSON.stringify(evidence,null,2));console.log({fields:evidence.fields,issues:evidence.items.map(i=>i.issue)});
});
