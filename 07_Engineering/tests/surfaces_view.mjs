/* Replay real captured Blender packets in an isolated instance of the WebGL viewer. */
import {build} from '../../03_Web/Source/node_modules/esbuild/lib/main.js'
import {chromium} from '../../03_Web/Source/node_modules/playwright-core/index.mjs'
import {readFileSync as read,writeFileSync} from 'node:fs'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'
process.chdir(fileURLToPath(new URL('../',import.meta.url)))
const js=(await build({nodePaths:[resolve('../03_Web/Source/node_modules')],stdin:{
 contents:"import {viewer} from './web/viewer.mjs'; import {applyChanges} from './web/mesh.mjs'; window.setup=async p=>{document.getElementById('loading').remove(); const v=await viewer({camera(){}});v.design(p);v.home(true);window.scene=v;window.apply=d=>applyChanges(v,d);window.paint=()=>v.draw(p,{distance:0,wheelRPM:0},0,0);paint()}",resolveDir:process.cwd()
},bundle:true,write:false,format:'iife',minify:true,target:'chrome115'})).outputFiles[0].text
const html=read('web/shell.html','utf8').replace('/*STYLE*/',()=>read('web/style.css','utf8')).replace('/*APP*/',()=>js.replaceAll('</script','<\\/script')).replace('/*MODEL*/',()=>read('../02_Models/EV_Optimized.glb').toString('base64'))
writeFileSync('work/surface_view.html',html)
const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,args:['--enable-gpu','--use-angle=d3d11']})
try{
 const page=await browser.newPage({viewport:{width:1680,height:920}})
 const errors=[]
 page.on('pageerror',e=>{console.log(e.message);errors.push(e.message)})
 page.on('console',e=>{if(e.type()==='error'){console.log(e.text().slice(0,300));errors.push(e.text().slice(0,300))}})
 await page.goto(pathToFileURL(resolve('work/surface_view.html')).href)
 await page.evaluate(async p=>{
   document.body.classList.add('clean')
   window.ev=[]
   window.addEventListener('ev-surfaces',e=>ev.push(e.detail))
   await setup(p)
 },JSON.parse(read('../04_Simulation/Parameters/defaults.json')))
 const records=[]
 for(const action of ['install','change','restore']){
   const packets=JSON.parse(read('work/surface_'+action+'.json'))
   await page.evaluate(items=>{ev.length=0;for(const packet of items)apply(packet)},packets)
   await page.waitForFunction(()=>['ready','error','clear'].includes(ev.at(-1)?.status))
   const record=await page.evaluate(()=>{
      paint()
      const d=scene.db.get('Bonnet')
      return {event:ev.at(-1),width:d.mat.map?.image.width,uv:d.o.geometry.attributes.uv?.count,
              n:d.o.geometry.attributes.position.count,sameMap:d.mat.map===scene.db.get('Deck').mat.map,
              keys:['map','normalMap','metalnessMap','roughnessMap'].filter(k=>d.mat[k])}
   })
   console.log(action,record)
   assert.equal(record.event.status,action==='restore'?'clear':'ready')
   if(action!=='restore'){
     assert.equal(record.width,1024)
     assert.equal(record.uv,record.n)
     assert.equal(record.keys.length,4)
     assert.equal(record.sameMap,true)
   }else assert.equal(record.keys.length,0)
   records.push(record)
   await page.locator('#viewport canvas').first().screenshot({path:'work/surface_'+action+'.png'})
 }
 assert.deepEqual(errors,[])
 writeFileSync('tests/surfaces_view.json',JSON.stringify(records,null,2))
}finally{await browser.close()}
