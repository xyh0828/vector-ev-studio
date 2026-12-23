import {serviceURL} from './service-url.mjs'
// Read-only check of the entry points on a fresh project. Start the corresponding launcher with --test.
import {chromium} from '../../03_Web/Source/node_modules/playwright-core/index.mjs'
import {fileURLToPath} from 'node:url'
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'

const root=fileURLToPath(new URL('../',import.meta.url))
const dir=fileURLToPath(new URL('../../10_Studio/验收/启动入口/',import.meta.url))
const engine=process.argv[2]==='engine',hash=engine?'engine':'research'
const launcher=engine?'启动工程版.cmd':'启动科研版.cmd'
const out={launcher,hash,servicePID:Number(readFileSync(root+'runtime/service.pid')),errors:[],updates:[]}
const calc=p=>createHash('sha256').update(readFileSync(p)).digest('hex')
out.sha256=calc(root+'../'+launcher)
const entry=readFileSync(root+'../'+launcher,'utf8').trim().split(/\r?\n/).at(-1)
assert.equal(entry,'call "%~dp007_Engineering\\start.cmd" '+(engine?'':'--research ')+'%*')
const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,args:['--enable-gpu','--ignore-gpu-blocklist','--use-angle=d3d11']})
mkdirSync(dir,{recursive:true})
const source=serviceURL()+'/'
try{
 const page=await browser.newPage({viewport:{width:1440,height:900}})
 page.on('pageerror',e=>out.errors.push(e.message))
 page.on('websocket',ws=>ws.on('framereceived',event=>{
    const data=JSON.parse(event.payload)
    if(data.type==='error')out.errors.push(data.message)
    if(data.type==='link')out.updates.push(data)
    if(data.type==='snapshot')out.vehicle={p:data.p,measured:data.measured,rev:data.rev,source:data.source}
 }))
 await page.goto(source+'#'+hash)
 await page.waitForSelector('#loading',{state:'detached'})
 await page.waitForSelector('#bridge[data-state='+(engine?'ready':'idle')+']',{timeout:60000})
 await page.waitForTimeout(1450)
 assert.equal(await page.getAttribute('[data-area='+hash+']','aria-pressed'),'true')
 out.session=await (await page.request.get(source+'ev-status')).json()
 assert.equal(out.session.status,engine?'ready':'idle')
 const buttons=['sendNow','fetchNow','saveLive','renderStill','renderMovie','motionLink']
 for(const k of buttons)assert.equal(await page.isDisabled('#'+k),!engine,k)
 if(engine){
   assert.equal(out.updates.at(-1).pid,Number(readFileSync(root+'runtime/mcp_ready')))
   const expected={...JSON.parse(readFileSync(root+'../04_Simulation/Parameters/defaults.json','utf8')),open:0}
   assert.deepEqual(out.vehicle.p,expected)
   assert.equal(out.vehicle.measured.cells,18*expected.modules)
   assert.equal(out.vehicle.source,'Blender')
   await page.screenshot({path:dir+'02_工程启动.png'})
   await page.click('#fetchNow')
   await page.waitForSelector('#bridge[data-state=ready]')
   await page.waitForTimeout(350)
   assert.deepEqual(out.vehicle.p,expected)
   assert.equal(out.vehicle.rev,1)
   out.widths=[]
   for(const width of [1440,1024,390]){
     const height=width===1440?900:width===1024?768:844
     await page.setViewportSize({width,height})
     if(width!==1440)await page.click('#bridgeMore')
     await page.waitForTimeout(720)
     const size=await page.evaluate(()=>{
        const bar=document.querySelector('#bridge')
        const names=[...bar.querySelectorAll('button:not([hidden])')].filter(b=>b.offsetWidth).map(b=>b.id)
        return {width:document.documentElement.scrollWidth,height:document.documentElement.scrollHeight,
           overflow:bar.scrollWidth-bar.clientWidth,visible:names}
     })
     assert.equal(size.width,width)
     assert.equal(size.height,height)
     assert.equal(size.overflow,0)
     for(const b of buttons)assert.ok(size.visible.includes(b),b)
     out.widths.push(size)
     await page.screenshot({path:dir+'工程连接_'+width+'.png'})
     if(width!==1440)await page.click('#bridgeMore')
   }
 }else{
   assert.ok(await page.isVisible('#startBlender'))
   await page.waitForSelector('#lxCharge:enabled')
   await page.click('#lxCharge')
   await page.waitForTimeout(450)
   assert.equal(await page.innerText('#lxTime'),'796 s')
   assert.equal(await page.locator('#researchMenu button').count(),6)
   await page.screenshot({path:dir+'01_科研启动.png'})
 }
 assert.deepEqual(out.errors,[])
 writeFileSync(dir+hash+'.json',JSON.stringify(out,null,2))
 console.log('PASS',launcher,out.servicePID,out.session,out.vehicle?.p.target??'独立科研')
}finally{await browser.close()}
