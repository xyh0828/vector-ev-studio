import {chromium} from '../../03_Web/Source/node_modules/playwright-core/index.mjs'
import {pathToFileURL} from 'node:url'
import {mkdirSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'
const base=pathToFileURL(resolve(process.argv[2],'EV_DigitalTwin.html')).href
const out=resolve('10_Studio/验收/异地解压')
mkdirSync(out,{recursive:true})
const evidence=[]
for(const [name,exe] of [['Chrome','C:/Program Files/Google/Chrome/Application/chrome.exe'],['Edge','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe']]){
 const browser=await chromium.launch({executablePath:exe,headless:true,args:['--enable-gpu','--use-angle=d3d11']})
 try{
   const page=await browser.newPage({offline:true,viewport:{width:1366,height:768}})
   const issues=[],requests=[]
   page.on('request',r=>{if(/^(http|file)/.test(r.url()))requests.push(r.url())})
   page.on('pageerror',e=>issues.push(e.message))
   page.on('console',e=>{if(e.type()==='error')issues.push(e.text().slice(0,300))})
   await page.goto(base)
   await page.waitForSelector('#loading',{state:'hidden'})
   await page.waitForTimeout(1100)
   await page.screenshot({path:out+'/'+name+'展厅.png'})
   await page.click('[data-room="3"]')
   await page.click('#sr-go')
   await page.waitForSelector('#tree .chosen')
   const rotor=await page.getAttribute('#tree .chosen','data-node')
   assert.equal(rotor,'R_Rotor')
   await page.click('[data-area="research"]')
   await page.click('#lxCharge')
   const peak=await page.innerText('#lxTime')
   assert.equal(peak,'796 s')
   await page.click('#studyControl')
   await page.click('.labSheet:visible [data-action=run]')
   await page.waitForSelector('.labSheet:visible .labDetail')
   const table=await page.innerText('.labSheet:visible .labTable')
   assert.match(table,/动态规划/)
   assert.match(table,/22\.746/)
   await page.screenshot({path:out+'/'+name+'计算.png'})
   assert.deepEqual(requests,[base])
   assert.deepEqual(issues,[])
   evidence.push({name,version:browser.version(),rotor,peak,table,requests,issues})
   console.log('PASS',name,browser.version(),rotor,peak,requests.length)
 }finally{await browser.close()}
}
writeFileSync(out+'/隔离加载.json',JSON.stringify(evidence,null,2))
