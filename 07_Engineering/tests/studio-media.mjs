import {chromium} from '../../03_Web/Source/node_modules/playwright-core/index.mjs'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {resolve} from 'node:path'
import {writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const release=fileURLToPath(new URL('../../10_Studio/',import.meta.url))
const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,args:['--enable-gpu','--use-angle=d3d11']})
const evidence=[]
try{
 const page=await browser.newPage({offline:true,viewport:{width:1280,height:720}})
 for(const [name,w,h,times] of [
    ['05_Render/Animation/EV_Overview.mp4',1920,1080,[1.2,6.8,10.6,13.9,17.2,20.1,25.4]],
    ['验收/Blender联动/渲染/EV_20261222_225405_337862.mp4',3840,2160,[.2,1.7,3.86]]
 ]){
   await page.goto(pathToFileURL(resolve(release,name)).href)
   const media=await page.waitForSelector('video')
   await page.waitForFunction(()=>document.querySelector('video').readyState>=2)
   const meta=await media.evaluate(v=>({width:v.videoWidth,height:v.videoHeight,duration:v.duration,error:v.error?.message??null}))
   assert.deepEqual(meta,{width:w,height:h,duration:w===1920?26:4,error:null})
   await media.evaluate(async v=>{v.muted=true;v.currentTime=0;await v.play()})
   await page.waitForFunction(()=>document.querySelector('video').currentTime>.25)
   await media.evaluate(v=>v.pause())
   const checks=[]
   for(const t of times){
     const result=await media.evaluate(async(v,t)=>{
       await new Promise((ok,fail)=>{
          v.addEventListener('seeked',ok,{once:true})
          v.addEventListener('error',()=>fail(v.error),{once:true})
          v.currentTime=t
       })
       return {time:v.currentTime,error:v.error?.message??null,ready:v.readyState}
     },t)
     assert.ok(Math.abs(result.time-t)<1/24&&result.error===null&&result.ready>=2)
     checks.push(result)
   }
   evidence.push({name,chrome:browser.version(),...meta,checks})
   console.log('PASS',name,meta,times)
 }
 writeFileSync(resolve(release,'验收/影片与浏览器.json'),JSON.stringify(evidence,null,2))
}finally{await browser.close()}
