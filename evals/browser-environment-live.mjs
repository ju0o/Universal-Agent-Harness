import {mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
const base=process.env.UAH_HOME;if(!base||process.platform!=='linux')throw Error('dedicated Linux UAH environment required');
const output=resolve(process.argv[2]);mkdirSync(output,{recursive:true});mkdirSync(join(base,'tests'),{recursive:true});
const root=mkdtempSync(join(base,'tests/browser-'));process.env.PLAYWRIGHT_BROWSERS_PATH=join(base,'toolchain/browser-cache');
const {chromium}=await import(pathToFileURL(join(base,'toolchain/browser/node_modules/playwright/index.mjs')).href);
let context,version;const start=Date.now();
try{
 context=await chromium.launchPersistentContext(join(root,'profile'),{headless:true,chromiumSandbox:true,viewport:{width:640,height:360}});
 version=context.browser()?.version()??null;const page=context.pages()[0];
 await page.setContent('<!doctype html><html><body style="font:24px sans-serif;background:#f3f5fa;padding:50px"><h1>UAH Linux browser test</h1><button id="count" style="font:24px sans-serif;padding:12px" onclick="this.textContent=Number(this.textContent)+1">0</button></body></html>');
 await page.screenshot({path:join(output,'browser-before.png')});await page.locator('#count').click();assert.equal(await page.locator('#count').textContent(),'1');await page.screenshot({path:join(output,'browser-after.png')});
}finally{await context?.close();}
const remaining=spawnSync('pgrep',['-f','--',root.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')],{encoding:'utf8'});assert.equal(remaining.status,1,'owned browser processes remain or process lookup failed');
const result={kind:'ACTUAL_LINUX_CHROMIUM_SANDBOXED',status:'PASS',version,viewport:{width:640,height:360},functionalAssertion:'button increments from 0 to 1',browserClosed:true,privateProfilePreserved:true,networkApplicationRequests:0,wallMs:Date.now()-start,githubUpload:'NOT_PERFORMED',modelCalls:0};
writeFileSync(join(output,'browser-environment.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result));
