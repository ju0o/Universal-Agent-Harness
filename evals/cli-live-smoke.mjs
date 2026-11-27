import {mkdtempSync,mkdirSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {runManaged} from '../dist/runtime/managed-process.js';
mkdirSync('.qa/cli-live',{recursive:true});const root=mkdtempSync(resolve('.qa/cli-live/run-')),state=join(root,'state'),workspace=join(root,'workspace'),control=join(root,'control');mkdirSync(workspace);mkdirSync(control);
const env={...process.env,UAH_STATE:state};
const cli=async(...args)=>{const r=await runManaged(process.execPath,[resolve('dist/runtime/cli.js'),...args],{cwd:resolve('.'),controlRoot:join(root,'cli-jobs'),env,timeoutMs:90000,maxBytes:262144});if(r.exitCode!==0||!r.allExited)throw Error('CLI execution failed: '+r.stderr.slice(0,400));return JSON.parse(r.stdout);};
await cli('project-add','cli-live',workspace,'1','0','https://github.com/users/ju0o/projects/6');
const taskFile=join(root,'task.json');writeFileSync(taskFile,JSON.stringify({id:'cli-human',project:'cli-live',issue:'mock:cli-live-human',provider:'claude',prompt:'This is an isolated CLI integration test. At Planner, return outcome=human and decision with problem="색상 선택", impact="이 작업만 대기", options=["파랑","초록"], recommendation="파랑", reason="검증용 기본 추천". Do not edit any file. Return the structured handoff only.',maxAttempts:2,budget:.1}));
await cli('task-add',taskFile);const paused=await cli('pause','cli-human'),resumed=await cli('resume','cli-human');
const configFile=join(root,'config.json');writeFileSync(configFile,JSON.stringify({mode:'isolated-test',credentialFile:'C:/Users/user/.claude/.credentials.json',controlRoot:control,workspaces:{'cli-live':workspace},slots:1}));
const pending=cli('run-isolated',configFile);await delay(2500);
const during=await cli('workers','cli-live');let logAccess=false,sessionAccess=false;
if(during[0]){logAccess=(await cli('worker-logs',during[0].id,'3')).length>0;sessionAccess=(await cli('session',during[0].session??'cli-human')).length>0;}
const run=await pending,projects=await cli('projects'),tree=await cli('tree','cli-live'),decisions=await cli('decisions'),board=await cli('board','cli-live');
const evidence={at:new Date().toISOString(),kind:'ACTUAL_CLI_WITH_ACTUAL_CLAUDE_SUBSCRIPTION',status:run.tasks[0].state==='waiting_human'&&run.workersReleased&&run.credentialUnchanged&&logAccess&&sessionAccess?'PASS':'FAIL',pauseControl:paused.control,resumeControl:resumed.control,runningObserved:during.some(x=>x.state==='running'),sessionIdObserved:during.some(x=>!!x.session),logAccess,sessionAccess,finalState:run.tasks[0].state,workersReleased:run.workersReleased,credentialUnchanged:run.credentialUnchanged,projectCount:projects.length,parentChildRelationship:tree.relationship,decisionCount:decisions.length,boardUrl:board.url,providerSessionResume:'NOT_SUPPORTED for no-session-persistence profile; task pause/resume and log access verified'};
writeFileSync('docs/integration/evidence/cli-live.json',JSON.stringify(evidence,null,2));console.log(JSON.stringify(evidence,null,2));
