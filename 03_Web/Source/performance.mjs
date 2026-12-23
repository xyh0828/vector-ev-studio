import {chromium} from 'playwright-core'
import {writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',args:['--enable-gpu','--ignore-gpu-blocklist','--use-angle=d3d11','--enable-precise-memory-info']})
try{
const page=await browser.newPage({offline:true,viewport:{width:1920,height:1080}})
const errors=[]
page.on('pageerror',e=>errors.push(e.message))
await page.goto(new URL('../EV_DigitalTwin.html#engine',import.meta.url).href)
await page.waitForSelector('#loading',{state:'detached'})
const measure=async()=>{
 await page.waitForTimeout(1000)
 return page.evaluate(async()=>{
    const samples=[performance.now()],frames=[]
    const status=document.querySelector('#clock').textContent
    await new Promise(done=>{
      function tick(){
          const t=performance.now()
          frames.push(t-samples.at(-1))
          samples.push(t)
          if(t-samples[0]>=5500)done()
          else requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    })
    const ms=samples.at(-1)-samples[0]
    frames.sort((a,b)=>a-b)
    return {ms,frames:frames.length,fps:frames.length*1000/ms,p95:frames[Math.floor(frames.length*.95)],peak:frames.at(-1),start:status,end:document.querySelector('#clock').textContent}
 })
}
const mode=async i=>{await page.click('#modeName');await page.click('[data-do="'+i+'"]')}
await page.click('#reset')
await page.click('[data-tab="drive"]')
await page.click('#orbit')
const metrics={drive:await measure()}
await mode(13);metrics.section=await measure()
await page.setViewportSize({width:2560,height:1440})
await mode(10);metrics.exploded=await measure()
await page.click('#play');await page.click('#orbit')
const memory=[]
for(let n=0;n<5;n++){
 for(const i of [0,4,5,10,7,11,13]){
   await mode(i)
   if([4,5,10].includes(i))await page.locator('#separate').evaluate(e=>{for(const v of [23,87,50,100,0]){e.value=v;e.dispatchEvent(new Event('input'))}})
 }
 await page.waitForTimeout(800)
 memory.push(await page.evaluate(()=>({heapMB:performance.memory.usedJSHeapSize/1048576,nodes:document.getElementsByTagName('*').length,canvases:document.querySelectorAll('canvas').length})))
}
assert.deepEqual(errors,[])
assert.ok(memory.every(d=>d.canvases===1))
for(const run of Object.values(metrics))assert.notEqual(run.start,run.end)
const result={metrics,memory,errors}
console.log(result)
writeFileSync(new URL('../../04_Simulation/Tests/performance.json',import.meta.url),JSON.stringify(result,null,2))
}finally{await browser.close()}
