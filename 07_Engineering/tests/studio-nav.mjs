import {serviceURL} from './service-url.mjs'
// Check the actual offline build or the running local service. No write to Blender or the job queue.
import {chromium} from '../../03_Web/Source/node_modules/playwright-core/index.mjs'
import {pathToFileURL,fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
import {mkdirSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const root=fileURLToPath(new URL('../../',import.meta.url))
const [edition='offline',dir='work/navigation',...sizes]=process.argv.slice(2)
const live=edition==='studio',edge=edition==='edge'
const url=live?serviceURL()+'/':pathToFileURL(resolve(root,'03_Web/EV_DigitalTwin.html')).href
const base=resolve(root,dir)
mkdirSync(base,{recursive:true})
const browser=await chromium.launch({executablePath:edge?'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe':'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,args:['--enable-gpu','--use-angle=d3d11','--ignore-gpu-blocklist']})
const widths=sizes.length?sizes.map(Number):[1440,1024,390],record=[],errors=[]
try{
 const page=await browser.newPage({offline:!live,viewport:{width:widths[0],height:900}})
 page.on('pageerror',e=>errors.push(e.message))
 page.on('console',e=>{if(e.type()==='error')errors.push(e.text().slice(0,170))})
 page.on('request',req=>{const u=new URL(req.url());if(u.protocol.startsWith('http')&&(!live||u.hostname!=='127.0.0.1'))errors.push(u.origin)})
 await page.goto(url+(live?'#engine':'#showroom'))
 await page.waitForSelector('#loading',{state:'hidden'})
 await page.evaluate(()=>document.fonts.ready)
 if(live)await page.waitForSelector('#bridge[data-state=idle],#bridge[data-state=closed]')
 for(const mode of ['showroom','engine','research']){
   await page.click('[data-area='+mode+']')
   if(live)assert.equal(await page.locator('#bridge').isVisible(),mode!=='showroom','service controls in '+mode)
   if(mode==='research')await page.waitForSelector('#lxCharge:enabled')
   for(const width of widths){
     const height=width===1440?900:width>=1600?1080:width>=960?768:width>=700?900:width>=375?844:720
     await page.setViewportSize({width,height})
     await page.mouse.move(0,height-1)
     const stamp=edition+'_'+width+'_'+mode
     const shot=[1440,1024,390,1920].includes(width)
     await page.waitForTimeout(shot?640:110)
     const info=await page.evaluate(()=>{
       const header=document.querySelector('header'),rect=header.getBoundingClientRect()
       const shown=el=>el.getClientRects().length>0&&getComputedStyle(el).visibility!=='hidden'
       const issues=[]
       const buttons=[...header.querySelectorAll('button')].filter(shown).map(b=>{
         const s=getComputedStyle(b),r=b.getBoundingClientRect(),id=b.dataset.area||b.dataset.lab||b.dataset.tab||b.id
         const test=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)
         if(!b.contains(test))issues.push('blocked '+id)
         if(r.x<0||r.right>innerWidth||r.top<0||r.bottom>rect.bottom||b.scrollWidth>b.clientWidth||b.scrollHeight>b.clientHeight)issues.push('clipped '+id)
         return {id,x:r.left,to:r.right,y:r.top,bottom:r.bottom,height:r.height,width:r.width,font:parseFloat(s.fontSize),color:s.color,bg:s.backgroundColor,active:b.matches('.on,[aria-pressed=true]'),kind:b.dataset.area?'primary':b.closest('nav')?'secondary':'tool'}
       })
       for(const parent of [header,...header.querySelectorAll('nav,#areas,.headops')].filter(shown)){
         if(parent.scrollWidth>parent.clientWidth||parent.scrollHeight>parent.clientHeight)issues.push('overflow '+(parent.id||parent.tagName))
       }
       for(let i=0;i<buttons.length;i++)for(const b of buttons.slice(i+1)){
         const a=buttons[i]
         if(a.x<b.to&&a.to>b.x&&a.y<b.bottom&&a.bottom>b.y)issues.push('overlap '+a.id+' '+b.id)
       }
       if(document.documentElement.scrollWidth!==innerWidth||document.documentElement.scrollHeight!==innerHeight)issues.push('document')
       const svg=document.querySelector('#lxSeries svg')
       if(svg&&shown(svg)){
         const box=svg.viewBox.baseVal
         if(svg.clientWidth!==box.width||svg.clientHeight!==box.height)issues.push('chart '+box.width+'×'+box.height+' in '+svg.clientWidth+'×'+svg.clientHeight)
         if(!svg.querySelector('#timeCursor').hasAttribute('d'))issues.push('lost cursor')
       }
       return {height:rect.height,buttons,issues}
     })
     const main=info.buttons.filter(b=>b.kind==='primary'),sub=info.buttons.filter(b=>b.kind==='secondary')
     if(main.length!==3||sub.length!==({engine:4,research:6,showroom:0})[mode])info.issues.push('count')
     if(main.filter(b=>b.active).length!==1||!main.some(b=>b.id===mode&&b.active))info.issues.push('area')
     if(main.some(b=>b.font<18||b.height<44))info.issues.push('main size')
     if(sub.some(b=>b.font<(width<375?15:16)||b.height<40))info.issues.push('secondary size')
     console.log(stamp,info.height,main[0]?.font,sub[0]?.font,sub[0]?.height,info.issues.join('/'))
     record.push({mode,width,...info})
     if(shot){
       await page.screenshot({path:base+'/'+stamp+'.png'})
       await page.locator('header').screenshot({path:base+'/'+stamp+'_bar.png'})
     }
   }
   if(mode==='research'){
     await page.click('#lxCharge')
     const instant=await page.locator('#lxTime').textContent()
     assert.equal(instant,'796 s')
     for(const width of [1440,1024,390]){
       await page.setViewportSize({width,height:width===390?844:width===1440?900:768})
       await page.waitForTimeout(240)
       assert.equal(await page.locator('#lxTime').textContent(),instant)
       assert.equal(await page.locator('#lxSeries svg').evaluate(s=>s.clientWidth===s.viewBox.baseVal.width&&s.clientHeight===s.viewBox.baseVal.height),true,'chart after resize to '+width)
       await page.screenshot({path:base+'/'+edition+'_'+width+'_charging.png'})
       for(const key of ['control','cell','winter','optimize','validation','replay']){
         const b=page.locator('[data-lab="'+key+'"]')
         await b.focus()
         await page.keyboard.press('Enter')
         await page.waitForTimeout(180)
         assert.equal(await b.getAttribute('aria-pressed'),'true',key)
         assert.equal(await page.locator('#researchMenu button.on').count(),1)
         const colors=await b.evaluate(e=>[getComputedStyle(e).color,getComputedStyle(e).backgroundColor])
         assert.notEqual(colors[1],'rgba(0, 0, 0, 0)')
       }
     }
   }
 }
 assert.deepEqual(errors,[])
 assert.deepEqual(record.filter(t=>t.issues.length).map(t=>[t.mode,t.width,t.issues]),[])
}finally{
 writeFileSync(base+'/'+edition+'_nav.json',JSON.stringify({browser:browser.version(),edition,record,errors},null,2))
 await browser.close()
}
