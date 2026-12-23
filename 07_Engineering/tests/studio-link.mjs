import {serviceURL} from './service-url.mjs'
// Run this integration scenario on the isolated test copy with server.py --research --test.
import {browser,page,events,click,until,wait,check,shot} from './harness.mjs'
import {readFileSync,writeFileSync} from 'node:fs'
import {promisify} from 'node:util'
import {execFile} from 'node:child_process'
import assert from 'node:assert/strict'
assert.match(process.cwd(),/07_StreamCheck$/)
const state=()=>events.findLast(e=>e.type==='link')
const latest=()=>events.findLast(e=>e.measured)
const sample=()=>events.findLast(e=>e.channel==='motion'&&e.data)?.data
async function probe(action){
 await promisify(execFile)('../.venv/Scripts/python.exe',['-B','tests/stream_probe.py',action],{windowsHide:true})
 return JSON.parse(readFileSync('work/live_'+action+'.json'))
}
const result={progress:[]}
let batch
page.on('response',async response=>{
 if(!response.url().includes('/research/job')||!response.ok())return
 const job=await response.json()
 if(job.kind==='optimize'){
   result.progress.push({id:job.id,state:job.state,done:job.done,total:job.total,link:state()?.status,ms:Date.now()})
   if(job.report)batch=job.report
 }
})
async function connection(){
 const n=events.length
 await click('#startBlender')
 await until(()=>events.slice(n).some(m=>m.type==='snapshot'),60)
 await page.waitForSelector('#bridge[data-state=ready]')
 return {pid:state().pid,rev:latest().rev,params:latest().p}
}
const pane='.labSheet:visible '
try{
 await page.goto(serviceURL()+'/#research')
 await until(()=>['idle','closed'].includes(state()?.status))
 await click('#studyScan')
 await page.fill(pane+'[name=size]','24')
 await page.fill(pane+'[name=generations]','10')
 await click(pane+'[data-action=run]')
 await until(()=>result.progress.some(x=>x.done>3))
 result.connect=await connection()
 assert.equal(await page.locator(pane+'[name=size]').inputValue(),'24')
 assert.ok(result.progress.at(-1).done<480)
 console.log('connected mid-search',result.connect.pid,result.progress.at(-1))
 await shot('Studio-Connect')
 result.beforeClose=await probe('close')
 await until(()=>state()?.status==='closed',30)
 await until(()=>result.progress.some(x=>x.link==='closed'&&x.state==='running'),20)
 console.log('closed mid-search',result.progress.at(-1))
 await shot('Studio-Closed')
 await until(()=>!!batch,175)
 assert.equal(new Set(result.progress.map(x=>x.id)).size,1)
 assert.equal(batch.result.evaluations,480)
 assert.equal(batch.request.p.target,60)
 await page.waitForSelector(pane+'.labTable')
 const [download]=await Promise.all([page.waitForEvent('download'),click(pane+'[data-action=json]')])
 await download.saveAs('evidence/Studio-search.json')
 const saved=JSON.parse(readFileSync('evidence/Studio-search.json'))
 assert.deepEqual(saved.result,batch.result)
 result.id=batch.id
 result.reconnect=await connection()
 assert.notEqual(result.reconnect.pid,result.connect.pid)
 assert.equal(await page.locator('#researchMenu .on').getAttribute('data-lab'),'optimize')
 const chosen=result.choice=batch.result.rows.find(r=>r.pareto&&r.design.modules!==12&&r.design.ratio!==9&&r.design.rear!==220)
 assert.ok(chosen)
 await click(pane+`tr[data-id="${chosen.id}"] button`)
 await click(pane+'[data-action=verify]')
 await page.waitForSelector(pane+'[data-action=apply]:enabled')
 await shot('Studio-Verified')
 await click(pane+'[data-action=apply]')
 await until(()=>latest().source==='Web'&&latest().measured.modules===chosen.design.modules)
 const received=result.measured=latest().measured
 assert.deepEqual(received.teeth,chosen.geometry.teeth)
 for(const key in chosen.design)assert.equal(latest().p[key],chosen.design[key],key)
 console.log('verified design applied',chosen.id,JSON.stringify(chosen.design))
 await shot('Studio-Applied')
 await click('#reset')
 await until(()=>latest().p.modules===12&&latest().p.ratio===9)
 await page.waitForSelector('#bridge[data-state=ready]')
 await click('[data-area=research]')
 await page.waitForSelector('#lxCharge:enabled')
 await click('#motionLink')
 await click('#lxCharge')
 await until(()=>sample()?.frame===19105)
 result.wltc={state:sample(),physical:await probe('read')}
 assert.equal(result.wltc.physical.frame,19105)
 assert.equal(result.wltc.state.t,796)
 await shot('Studio-796')
 await page.selectOption('#lxCycle','CSV')
 await page.setInputFiles('#lxFile',{name:'time.csv',mimeType:'text/csv',buffer:Buffer.from('time_s,speed_kmh\n0,0\n0.5,2\n1.25,8\n3.4,20\n5.125,5\n6.875,0')})
 await click('#lxRun')
 await page.waitForSelector('#lxCharge:enabled')
 result.timestamps=[]
 for(const [i,t] of [[0,0],[2,1.25],[4,5.125],[5,6.875]]){
    await page.locator('#lxSeek').evaluate((e,i)=>{e.value=i;e.dispatchEvent(new Event('input',{bubbles:true}))},String(i))
    await until(()=>sample()?.t===t)
    const frame=1+Math.round(t*24)
    assert.equal(sample().frame,frame)
    result.timestamps.push({t,frame})
 }
 result.csvEnd=await probe('read')
 assert.equal(result.csvEnd.frame,166)
 await click('#motionLink')
 await click('[data-area=engine]')
 check()
 writeFileSync('evidence/Studio-link.json',JSON.stringify(result,null,2))
 console.log('PASS continuous search, reload, design verification, WLTC peak, irregular timeline')
}finally{await browser.close()}
