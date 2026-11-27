import {pathToFileURL} from 'node:url';
import {resolve,join} from 'node:path';
const [workspace,output,expected]=process.argv.slice(2);
const modulePath=process.env.UAH_PLAYWRIGHT_MODULE;
if(!modulePath)throw Error('Use an explicitly selected existing Playwright installation');
const {chromium}=await import(pathToFileURL(join(modulePath,'index.mjs')).href);
const browser=await chromium.launch({headless:true,chromiumSandbox:true});
try {
  const page=await browser.newPage({viewport:{width:960,height:640},deviceScaleFactor:1,locale:'ko-KR',timezoneId:'Asia/Seoul',reducedMotion:'reduce'});
  await page.goto(pathToFileURL(resolve(workspace,'index.html')).href);
  await page.locator('#a').fill('2');await page.locator('#b').fill('3');await page.locator('#calculate').click();
  await page.evaluate(()=>document.fonts.ready);
  const result=await page.locator('#result').textContent();if(result!==expected)throw Error('Rendered result mismatch: '+result);
  await page.screenshot({path:resolve(output)});
  console.log(JSON.stringify({result,viewport:'960x640',deviceScaleFactor:1,locale:'ko-KR',input:[2,3],headless:true,physicalDesktop:false,browserVersion:browser.version()}));
} finally {await browser.close();}
