import {serviceURL} from './service-url.mjs'
import {chromium} from '../../03_Web/Source/node_modules/playwright-core/index.mjs'
import {pathToFileURL,fileURLToPath} from 'node:url'
import {mkdirSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'
const root=fileURLToPath(new URL('../../',import.meta.url))
const [edition='studio',dest='work/studio/views',...widths]=process.argv.slice(2)
const dir=resolve(root,dest)
const offline=edition==='offline'
const base=offline?pathToFileURL(resolve(root,'03_Web/EV_DigitalTwin.html')).href:serviceURL()+'/'
mkdirSync(dir,{recursive:true})
const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,args:['--enable-gpu','--ignore-gpu-blocklist','--use-angle=d3d11']})
const results=[]
try{
for(const w of (widths.length?widths.map(Number):[1440,1024,390])){
 const h=({1440:900,1024:768,390:844})[w]
 const page=await browser.newPage({viewport:{width:w,height:h},offline,isMobile:w<600,hasTouch:w<600,acceptDownloads:true})
 page.setDefaultTimeout(30000)
 const errors=[]
 page.on('pageerror',e=>{errors.push(e.message);console.error(e)})
 page.on('console',e=>{if(e.type()==='error')errors.push(e.text().slice(0,240))})
 const click=s=>w<600?page.tap(s):page.click(s)
 const save=async(name,delay=240)=>{
    await page.waitForTimeout(delay)
    const check=await page.evaluate(()=>{
       const shown=e=>e.checkVisibility({visibilityProperty:true})&&e.getBoundingClientRect().height>0
       const cut=[]
       const inspect=[...document.querySelectorAll('header button, .labForm button, .labTop h1, #bridge button,.lx-strip button,#dock button, #rtabs button, .labKpis b, .labSettings label, .sr-tabs button, #lxLoss b')]
       for(const el of inspect)if(shown(el)){
          const r=el.getBoundingClientRect()
          if(r.right>innerWidth+1||r.left< -1||el.scrollWidth>el.clientWidth+2)cut.push((el.id||el.innerText)+': '+Math.round(r.left)+'/'+Math.round(r.right)+' ('+el.clientWidth+' / '+el.scrollWidth+')')
       }
       const sections=[document.documentElement,...document.querySelectorAll('header, .labSheet article, #bridge, .labFormScroll, #stage, .lx-research, #validatePanel, #modalBody, .lx-timeline,.labForm, .labSettings')]
       const overflow=sections.filter(e=>shown(e)&&e.scrollWidth>e.clientWidth+2).map(e=>[e.id||e.className||e.nodeName,e.scrollWidth,e.clientWidth])
       return {width:innerWidth,height:innerHeight,doc:[document.documentElement.scrollWidth,document.documentElement.scrollHeight],cut,overflow}
    })
    const id=edition+'_'+w+'_'+name
    results.push({id,...check})
    console.log(id,JSON.stringify(check))
    await page.screenshot({path:dir+'/'+id+'.png'})
 }
 if(offline)await page.route(/^https?:/,route=>route.abort())
 await page.goto(base+'#showroom')
 await page.waitForSelector('#loading',{state:'hidden'})
 await save('01-showroom',1100)
 await click('[data-room="2"]')
 await save('02-drive',850)
 await click('#sr-go')
 if(w<600)await click('#leftToggle')
 await page.waitForSelector('#tree .chosen')
 assert.equal(await page.getAttribute('#tree .chosen','data-node'),'F_Rotor')
 if(w<600)await click('#leftToggle')
 await save('03-inspect',850)
 await click('[data-view="0"]')
 await save('04-engine',850)
 if(w<600){
    await click('#leftToggle');await save('04a-tree')
    await click('#rightToggle');await save('04b-input')
    await click('#rightToggle')
 }
 await click('[data-tab="compare"]')
 await page.waitForSelector('#metricsCompare')
 await save('05-compare',500)
 await click('#closeModal')
 await click('[data-tab="cycle"]')
 await page.waitForSelector('#cycleSummary')
 await save('06-cycle')
 await click('#closeModal')
 await click('[data-area="research"]')
 await page.waitForSelector('#lxCharge:enabled')
 assert.equal(await page.locator('#researchMenu button:visible').count(),6)
 await click('#lxCharge')
 assert.equal(await page.locator('#lxTime').innerText(),'796 s')
 await save('07-replay',850)
 for(const [i,key] of ['Control','Cell','Winter','Scan','Validate'].entries()){
    await click('#study'+key)
    if(key==='Validate'){
       await page.waitForSelector('#validatePanel [data-v="title"]')
       const heading=page.locator('#validatePanel [data-v="title"]')
       assert.match(await heading.innerText(),/TripB01 标定.*TripB03 独立验证/)
       await save('12-validation')
       await click('[data-v="sample"]')
       await page.waitForSelector('#validatePanel .ev-val-battery')
       assert.match(await heading.innerText(),/BMW i3.*TripB01/)
       await save('12b-cross-vehicle')
       break
    }
    const sheet=page.locator('.labSheet:visible')
    if(i===0)await save('08a-preview')
    if(w<600){await click('.labSheet:visible .labToggle');if(!i)await save('08b-settings')}
    const run=sheet.locator('[data-action=run]')
    if(key==='Scan'&&offline){
       assert.ok(await run.isDisabled())
       await click('.labSheet:visible [data-action=legacy]')
       await page.waitForSelector('#scanApply')
       await save('11-offline-scan')
       await click('#closeModal')
       continue
    }
    await run.click()
    await sheet.locator('.labDetail').waitFor({timeout:75000})
    await save(['08-control','09-cell','10-winter','11-search'][i])
    if(key==='Scan'){
       await sheet.locator('[data-action=verify]').click()
       await sheet.locator('[data-action=apply]:enabled').waitFor()
       await sheet.locator('.labTable').scrollIntoViewIfNeeded()
       await save('11b-verified')
    }else if(w===1440){
       await sheet.locator('.labTable').scrollIntoViewIfNeeded()
       await save(['08c-rows','09b-rows','10b-rows'][i])
    }
 }
 assert.deepEqual(errors,[])
 await page.close()
}
for(const {id,width,height,doc,cut,overflow} of results){
 assert.deepEqual(doc,[width,height],id+' 页面尺寸')
 assert.deepEqual(cut,[],id+' 控件')
 assert.deepEqual(overflow,[],id+' 容器')
}
}finally{
 writeFileSync(dir+'/'+edition+'-viewport.json',JSON.stringify(results,null,2))
 await browser.close()
}
