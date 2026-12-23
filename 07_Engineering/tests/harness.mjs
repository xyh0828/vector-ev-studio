import {serviceURL} from './service-url.mjs'
import {chromium} from '../../03_Web/Source/node_modules/playwright-core/index.mjs'
import {fileURLToPath} from 'node:url'
import {writeFileSync,mkdirSync} from 'node:fs'
import assert from 'node:assert/strict'
process.chdir(fileURLToPath(new URL('../',import.meta.url)))
mkdirSync('evidence',{recursive:true})
export const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,args:['--enable-gpu','--ignore-gpu-blocklist','--use-angle=d3d11']})
export const page=await browser.newPage({viewport:{width:1920,height:1080}})
page.setDefaultTimeout(12000)
export const events=[],errors=[]
page.on('pageerror',err=>{console.log(String(err));errors.push(err.message)})
page.on('console',m=>{if(m.type()==='error')console.log(m.text().slice(0,400))})
page.on('websocket',ws=>ws.on('framereceived',({payload})=>{
 const data=JSON.parse(payload)
 events.push(data)
 if(data.type==='error')console.error(data)
 if(data.type==='job'&&data.done%8===0)console.log(data.done+'/'+data.total)
 if(data.type==='state'||data.type==='snapshot') console.log(data.type,data.rev,data.source,JSON.stringify(data.measured))
}))
export const wait=t=>page.waitForTimeout(t)
export const shot=async n=>{await wait(650);await page.screenshot({path:'evidence/'+n+'.png'})}
export const input=async(selector,value)=>page.locator(selector).first().evaluate((e,v)=>{
 e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}))
},value)
export const click=sel=>page.locator(sel).first().click()
export const rev=async()=>+(await page.getAttribute('#bridge','data-rev'))
export async function until(f,seconds=12){
 const end=Date.now()+seconds*1000
 while(!f()){
   if(Date.now()>end)throw Error('timeout '+String(f)+' '+await page.innerText('#lastChange'))
   if(events.at(-1)?.type==='error')throw Error(events.at(-1).message)
   await wait(70)
 }
}
export async function open(){
 await page.goto(serviceURL()+'/')
 await until(()=>events.some(m=>m.type==='snapshot'),30)
 await page.waitForSelector('#bridge[data-state=ready]')
}
export function check(){assert.deepEqual(errors,[]);assert.deepEqual(events.filter(d=>d.type==='error'),[])}
