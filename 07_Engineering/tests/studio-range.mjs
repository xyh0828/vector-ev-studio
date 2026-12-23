import {serviceURL} from './service-url.mjs'
import {chromium} from '../../03_Web/Source/node_modules/playwright-core/index.mjs'
import {fileURLToPath} from 'node:url'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const out=fileURLToPath(new URL('../../10_Studio/验收/连续续航/',import.meta.url))
mkdirSync(out,{recursive:true})
const base=serviceURL()
const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,args:['--enable-gpu','--ignore-gpu-blocklist','--use-angle=d3d11']})
const page=await browser.newPage({viewport:{width:1440,height:900},acceptDownloads:true})
const errors=[]
page.on('pageerror',e=>errors.push(e.message))
async function enter(){
 await page.goto(base+'/#research')
 await page.waitForSelector('#lxCharge:enabled')
 await page.click('#studyWinter')
}
const read=async()=>{
 const token=await page.locator('meta[name=ev-session]').getAttribute('content')
 const reply=await page.request.get(base+'/research/job',{headers:{'X-EV-Session':token}})
 assert.ok(reply.ok())
 return await reply.json()
}
const arm='.labSheet:visible '
const act=k=>arm+'[data-action="'+k+'"]'
async function save(sel,name){
 const [d]=await Promise.all([page.waitForEvent('download'),page.click(sel)])
 await d.saveAs(out+name)
}
try{
 await enter()
 await page.check(arm+'[name=repeat]')
 await page.click(act('run'))
 await page.waitForFunction(()=>document.querySelector('.labSheet:not([hidden]) progress')?.value>0)
 const before=await read()
 assert.equal(before.kind,'winter')
 assert.equal(before.state,'running')
 console.log('提交',before)
 await page.reload()
 await page.waitForSelector('#lxCharge:enabled')
 await page.click('#studyWinter')
 await page.waitForSelector(arm+'progress')
 const after=await read()
 assert.ok(after.done>=before.done)
 assert.equal(before.id,after.id)
 console.log('刷新后',after)
 await page.screenshot({path:out+'刷新跟进.png'})
 await page.waitForSelector(arm+'.labDetail, '+arm+'.labMessage.error',{timeout:360000})
 const done=await read()
 assert.equal(done.state,'done',done.error)
 assert.equal(done.id,after.id)
 assert.ok(await page.isChecked(arm+'[name=repeat]'))
 await save(act('json'),'连续行驶.json')
 await save(act('csv'),'连续行驶.csv')
 const {result,request,id,seconds}=JSON.parse(readFileSync(out+'连续行驶.json','utf8'))
 assert.equal(request.options.reserve,10)
 assert.equal(id,before.id)
 const rows=result.rows
 assert.equal(rows.length,20)
 const first=JSON.parse(readFileSync(out+'../本地专题/05_低温续航.json','utf8'))
 assert.deepEqual(request,{...first.request,options:{...first.request.options,repeat:true}})
 const checks=rows.map((r,i)=>{
   const {rangeKm,rangeStatus,...main}=r
   const {rangeKm:estimate,rangeStatus:status,...ref}=first.result.rows[i]
   assert.deepEqual(main,ref)
   assert.equal(r.rangeEstimateKm,estimate)
   assert.equal(rangeStatus,'重复工况至 10% SOC')
   assert.ok(rangeKm>r.km)
   return {id:r.id,ambient:r.ambient,soc:r.soc,system:r.label,estimate,rangeKm,delta:rangeKm-estimate}
 })
 assert.ok(checks.some(d=>Math.abs(d.delta)>1))
 await page.click(arm+'tr[data-id=winter1] button')
 assert.match(await page.innerText(arm+'.labDetail'),/首轮外推 \/ 逐轮续航/)
 await page.screenshot({path:out+'连续行驶对照.png'})
 await page.reload()
 await page.waitForSelector('#lxCharge:enabled')
 await page.click('#studyWinter')
 await page.click(arm+'.labMessage button')
 await page.waitForSelector(arm+'.labDetail')
 assert.ok(await page.isChecked(arm+'[name=repeat]'))
 assert.equal(await page.locator(arm+'tr[data-id]').count(),20)
 assert.deepEqual(errors,[])
 writeFileSync(out+'续航复核.json',JSON.stringify({before,after,done,seconds,checks},null,2))
 console.table(checks.map(c=>[c.id,c.ambient,c.soc,c.system,c.estimate.toFixed(2),c.rangeKm.toFixed(2),c.delta.toFixed(2)]))
 console.log('PASS · 20 组连续行驶，首轮回归，刷新续算与完成后载入，',seconds,'s')
}finally{await browser.close()}
