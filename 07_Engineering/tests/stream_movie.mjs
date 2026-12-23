import {browser,page,events,open,wait,click,until,check} from './harness.mjs'
import {readFileSync,writeFileSync,existsSync} from 'node:fs'
import assert from 'node:assert/strict'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
assert.match(process.cwd(),/07_StreamCheck$/)
async function probe(action){
 await promisify(execFile)('../.venv/Scripts/python.exe',['-B','tests/stream_probe.py',action],{windowsHide:true})
 return JSON.parse(readFileSync('work/live_'+action+'.json'))
}
const last=()=>events.findLast(d=>d.channel==='motion')?.data
const log=[]
try{
 // During recording only, give each render callback one fixed virtual time step.
 await page.addInitScript(()=>{
    const next=window.requestAnimationFrame.bind(window)
    const batch=[]
    let t=0
    window.requestAnimationFrame=fn=>next(now=>{
       if(window.holdCapture)batch.push(fn)
       else{t=now;fn(t)}
    })
    window.nextCapture=()=>new Promise(resolve=>next(()=>{
       t+=41.7
       for(const fn of batch.splice(0))fn(t)
       resolve()
    }))
 })
 await page.setViewportSize({width:1600,height:966})
 await open()
 const before=await probe('lookdev')
 if(before.materials.Bonnet==='EV_Pearl')await probe('install')
 await page.waitForSelector('#surfaceStatus[data-phase=ready]',{timeout:40000})
 await click('#variant')
 await until(()=>events.some(d=>d.op==='variant'&&d.type==='saved'))
 const file=events.findLast(d=>d.type==='saved').file
 await click('#cameraLink');await click('#motionLink')
 await until(()=>last()?.frame===1)
 await click('#focus');await click('#home');await wait(1250)
 await page.mouse.move(800,500)
 await page.mouse.wheel(0,360)
 await wait(850)
 await probe('record')
 await page.evaluate(()=>window.holdCapture=true)
 await wait(100)
 await page.evaluate(()=>{document.querySelector('#orbit').click();document.querySelector('#play').click()})
 const clip=await page.locator('#viewport').boundingBox()
 console.log('viewport',clip)
 for(let frame=1;frame<=96;frame++){
    const num=String(frame).padStart(3,'0')
    await page.evaluate(()=>window.nextCapture())
    await until(()=>last().playing&&last().frame>=frame+1)
    assert.equal(last().frame,frame+1)
    const path='work/pairs/b'+String(last().frame).padStart(3,'0')+'.ok'
    await until(()=>existsSync(path))
    assert.equal(+readFileSync(path,'utf8'),last().seq)
    await page.screenshot({path:'work/pairs/web'+num+'.png',clip,style:'.stagehead,#tools,#compass{visibility:hidden!important}'})
    log.push(last())
    if(frame%12===0)console.log('saved',frame,log.at(-1).t)
 }
 writeFileSync('tests/sequence.json',JSON.stringify({file,log},null,1))
 check()
}finally{await browser.close()}
