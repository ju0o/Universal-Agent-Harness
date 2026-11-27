import {mkdirSync,mkdtempSync,writeFileSync,existsSync,readFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {runManaged} from '../dist/runtime/managed-process.js';
if(existsSync('.qa/integration-live.json'))throw Error('Live fixture already prepared; preserve it');
const base=resolve('.qa/integration-live');mkdirSync(base,{recursive:true});const root=mkdtempSync(join(base,'run-'));
const workspaces={alpha:join(root,'alpha'),beta:join(root,'beta')};
for(const path of Object.values(workspaces)){mkdirSync(path);execFileSync('git',['init'],{cwd:path,windowsHide:true,stdio:'ignore'});}
writeFileSync(join(workspaces.alpha,'package.json'),JSON.stringify({private:true,type:'commonjs'}));
const broken='function sum(a,b){return a-b;}\nif(typeof module!=="undefined")module.exports={sum};\n';
writeFileSync(join(workspaces.alpha,'app.js'),broken);
writeFileSync(join(workspaces.alpha,'index.html'),`<!doctype html><html lang="ko"><meta charset="utf-8"><title>UAH 독립 연동 테스트</title><style>*{box-sizing:border-box}body{margin:0;background:#f1f5f9;color:#0f172a;font:18px "Malgun Gothic",sans-serif}main{width:640px;margin:70px auto;padding:40px;background:white;border:1px solid #cbd5e1;border-radius:20px}small{color:#475569}h1{font-size:30px;margin:16px 0}input{width:110px;padding:12px;font-size:20px;border:1px solid #94a3b8;border-radius:8px}button{background:#1d4ed8;color:white;border:0;border-radius:8px;padding:14px 24px;font-size:18px;margin-left:18px}output{display:block;padding:24px;background:#eff6ff;border-radius:10px;margin:26px 0;font-size:36px}footer{color:#64748b;font-size:14px}</style><main><small>Universal Agent Harness · 테스트 전용</small><h1>두 수의 합계 확인</h1><p>숫자를 입력하고 합계를 확인하세요.</p><input id="a" aria-label="첫 번째 수" value="2"> + <input id="b" aria-label="두 번째 수" value="3"><button id="calculate">계산</button><output id="result"></output><footer>독립 검증용 예제 · 운영 서비스에 적용되지 않습니다.</footer></main><script src="app.js"></script><script>const render=()=>document.querySelector('#result').textContent=String(sum(Number(document.querySelector('#a').value),Number(document.querySelector('#b').value)));document.querySelector('#calculate').onclick=render;render();</script></html>`);
writeFileSync(join(workspaces.beta,'request.txt'),'사용자가 파랑과 초록 중 색상을 선택해야 합니다. 선택 대기는 이 프로젝트에만 적용합니다.');
const evidence=resolve('docs/integration/evidence');mkdirSync(evidence,{recursive:true});
const capture=await runManaged(process.execPath,[resolve('evals/capture-fixture.mjs'),workspaces.alpha,join(evidence,'before.png'),'-1'],{cwd:root,controlRoot:join(root,'capture-jobs'),env:{...process.env,UAH_PLAYWRIGHT_MODULE:'C:/Users/user/.agents/skills/program-explainer-motion/node_modules/playwright-core'},timeoutMs:30000});
if(capture.exitCode!==0||!capture.allExited)throw Error('Before capture failed: '+capture.stderr.slice(0,500));
const config={root,workspaces,broken,initialSourceSha256:createHash('sha256').update(broken).digest('hex'),before:{...JSON.parse(capture.stdout),allExited:capture.allExited,sha256:createHash('sha256').update(readFileSync(join(evidence,'before.png'))).digest('hex')}};
writeFileSync('.qa/integration-live.json',JSON.stringify(config,null,2));writeFileSync('docs/integration/evidence/before-capture.json',JSON.stringify(config.before,null,2));console.log(JSON.stringify({prepared:true,before:config.before}));
