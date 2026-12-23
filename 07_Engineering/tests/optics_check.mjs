// node tests/optics_check.mjs  (doesn't require or connect to the live service)
import {chromium} from '../../03_Web/Source/node_modules/playwright-core/index.mjs'
import {build} from '../../03_Web/Source/node_modules/esbuild/lib/main.js'
import {readFileSync as read,writeFileSync as write} from 'node:fs'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
const base=fileURLToPath(new URL('../',import.meta.url))
process.chdir(base)
const modules=fileURLToPath(new URL('../../03_Web/Source/node_modules',import.meta.url))
const p=JSON.parse(read('../04_Simulation/Parameters/defaults.json'))
const program=`
import {viewer} from './web/viewer.mjs'
import {createOptics} from './web/optics.mjs'
import {Vector3} from 'three'
const p=${JSON.stringify(p)}
async function run(){
 const v=await viewer({pick(){},camera(){}})
 const sent=[]
 const optic=createOptics(v,d=>sent.push(d))
 v.design(p);v.home(true)
 document.querySelector('#loading').remove()
 const draw=()=>{v.draw(p,{distance:0,wheelRPM:0},0,1/60);optic.update()}
 const xy=()=>new Vector3(.92,.32,-.65).project(v.camera).toArray().slice(0,2)
 const snap=name=>{draw();return {name,pose:sent.at(-1),xy:xy()}}
 window.lab={v,optic,sent,draw,xy,snap}
}
run()`
const js=(await build({stdin:{contents:program,resolveDir:base},nodePaths:[modules],bundle:true,write:false,format:'iife',target:'chrome115'})).outputFiles[0].text
const html=read('web/shell.html','utf8').replace('/*STYLE*/',()=>read('web/style.css','utf8')).replace('/*APP*/',()=>js.replaceAll('</script','<\\/script')).replace('/*MODEL*/',()=>read('../02_Models/EV_Optimized.glb').toString('base64'))
write('work/optics-test.html',html)
const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,args:['--enable-gpu','--use-angle=d3d11']})
try{
 const page=await browser.newPage({viewport:{width:1920,height:1080}})
 page.on('pageerror',console.error)
 await page.goto(pathToFileURL(base+'work/optics-test.html').href)
 await page.waitForFunction(()=>window.lab,null,{timeout:12000})
 const packets=await page.evaluate(()=>{
   const {v,optic,snap}=lab
   optic.enable(true)
   const poses=[snap('initial')]
   v.standard(3,true)
   poses.push(snap('side'))
   v.projection()
   poses.push(snap('ortho'))
   v.standard(5,true)
   poses.push(snap('top'))
   v.standard(7,true)
   poses.push(snap('driver'))
   v.home(true)
   return poses
 })
 const box=await page.locator('#viewport canvas').boundingBox()
 const x=box.x+box.width/2,y=box.y+box.height/2
 await page.mouse.move(x,y);await page.mouse.down()
 await page.mouse.move(x+138,y+70,{steps:5});await page.mouse.up()
 await page.mouse.wheel(0,-160)
 await page.waitForTimeout(90)
 packets.push(await page.evaluate(()=>lab.snap('drag_and_wheel')))
 write('work/optics_web.json',JSON.stringify(packets,null,2))
 const blender=execFileSync('../.venv/Scripts/python.exe',['-c',`import tomllib,pathlib;print(tomllib.loads(pathlib.Path('../ev.local.toml').read_text('utf-8-sig'))['blender'])`],{windowsHide:true,encoding:'utf8',env:{...process.env,PYTHONUTF8:'1'}}).trim()
 const output=execFileSync(blender,['-b','projects/EV_Live.blend','--python-exit-code','1','-P','tests/optics_check.py'],{windowsHide:true,encoding:'utf8'})
 console.log(output);assert.match(output,/OPTICS_OK/)
 const results=JSON.parse(read('work/optics_blender.json'))
 for(const row of results.filter(r=>r.pose)){
   const got=await page.evaluate(({pose})=>{
      const {v,sent,optic,draw,xy}=lab
      const n=sent.length
      v.rotate=true
      v.standard(1)
      optic.receive(pose)
      for(let i=0;i<6;i++)draw()
      return {xy:xy(),echo:sent.length-n,position:v.camera.position.toArray(),q:v.camera.quaternion.toArray(),ortho:v.zoomed,aspect:v.camera.view.fullWidth/v.camera.view.fullHeight}
   },row)
   const dx=row.pose.shift[0]
   const x=(row.ndc[0]+2*dx)*(16/9)/got.aspect-2*dx
   row.error=Math.max(Math.abs(x-got.xy[0]),Math.abs(row.ndc[1]-got.xy[1]))
   row.echo=got.echo
   console.log(row.name,'NDC error',row.error,'echo',row.echo)
   assert.equal(row.echo,0);assert.equal(row.pose.ortho,got.ortho)
   assert.ok(row.error<.00001)
   await page.locator('#viewport canvas').screenshot({path:'work/optics_'+row.name+'.png'})
 }
 const after=await page.evaluate(()=>lab.sent.length)
 await page.mouse.move(x,y);await page.mouse.down()
 await page.mouse.move(x-42,y-36,{steps:3});await page.mouse.up()
 const sent=await page.evaluate(()=>{lab.draw();return lab.sent.length})
 assert.ok(sent>after)
 const disabled=await page.evaluate(()=>{lab.optic.enable(false);lab.v.home(true);lab.draw();return lab.sent.length})
 assert.equal(sent,disabled)
 write('tests/optics_result.json',JSON.stringify(results,null,2))
 console.log('Two-way optics OK')
}finally{await browser.close()}
