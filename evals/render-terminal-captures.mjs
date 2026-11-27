// Read actual capture-pane text; image is a rendered transcript, not a desktop screenshot.
import {readFileSync,readdirSync,writeFileSync,mkdtempSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
const base=process.env.UAH_HOME,out=resolve(process.argv[2]);if(!base)throw Error('owned environment required');
process.env.PLAYWRIGHT_BROWSERS_PATH=join(base,'toolchain/browser-cache');const {chromium}=await import(pathToFileURL(join(base,'toolchain/browser/node_modules/playwright/index.mjs')).href),profile=mkdtempSync(join(base,'tests/capture-render-'));
const context=await chromium.launchPersistentContext(profile,{headless:true,chromiumSandbox:true,viewport:{width:1050,height:860}}),page=context.pages()[0],files=[];
try{await page.route('**/*',route=>route.abort());for(const name of ['agents-live','project-beta','agents-complete','graph-history','graph-hierarchy','relay-correction','cleanup-complete','hosts']){if(!readdirSync(out).includes(name+'.txt'))continue;const txt=readFileSync(join(out,name+'.txt'),'utf8').replace(/\x1b\[[0-9;]*m/g,'').trimEnd();await page.setContent('<html><body style="margin:0;background:#111827;color:#e5e7eb;padding:18px;font:15px monospace"><div style="color:#9ca3af">Actual tmux capture — '+name+'</div><pre style="font:15px monospace;line-height:1.25;white-space:pre"></pre></body></html>');await page.locator('pre').textContent();await page.locator('pre').evaluate((e,t)=>e.textContent=t,txt);await page.screenshot({path:join(out,name+'.png'),fullPage:true});files.push(name+'.png');}}
finally{await context.close();}
const remaining=spawnSync('pgrep',['-f','--',profile],{encoding:'utf8'});if(remaining.status!==1)throw Error('owned render browser exit unconfirmed');writeFileSync(join(out,'render-proof.json'),JSON.stringify({kind:'RENDERED_ACTUAL_TMUX_TRANSCRIPT',files,source:'matching capture-pane text and asciicast files',physicalDesktopScreenshot:false,headless:true,networkRequests:0,browserExited:true},null,2));console.log(JSON.stringify({rendered:files.length,browserExited:true}));
