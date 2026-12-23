import {browser,page,events,open,wait,click,until,shot,input,check} from './harness.mjs'
import {readFileSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {createHash} from 'node:crypto'

assert.match(process.cwd(),/07_StreamCheck$/)
const report={}
const last=channel=>events.findLast(d=>d.channel===channel)
const frames=()=>events.filter(m=>m.channel==='motion'&&m.data)
const cameraIn=()=>events.filter(m=>m.channel==='camera'&&!m.applied)
const sha=data=>createHash('sha256').update(data).digest('hex')
const tx=[]
page.on('websocket',socket=>socket.on('framesent',({payload})=>tx.push(JSON.parse(payload))))
const cameraOut=()=>tx.filter(d=>d.channel==='camera'&&d.data)
async function probe(action){
 await promisify(execFile)('../.venv/Scripts/python.exe',['-B','tests/stream_probe.py',action],{windowsHide:true})
 return JSON.parse(readFileSync('work/live_'+action+'.json'))
}
async function surface(action){
 const n=events.length,t0=Date.now()
 await probe(action)
 const patches=()=>events.slice(n).filter(m=>m.patch?.surface).map(m=>m.patch)
 await until(()=>patches().some(p=>p.surface.status==='ready'||p.surface.status==='error'),60)
 await page.waitForSelector('#surfaceStatus[data-phase=ready]',{timeout:15000})
 const x=patches().at(-1).atlases[0]
 const hashes=Object.fromEntries(Object.entries(x.maps).map(([k,v])=>[k,sha(v)]))
 const result={action,msIncludingMCP:Date.now()-t0,parts:Object.keys(x.uvs),size:x.size,hashes}
 assert.deepEqual(result.parts.sort(),['Bonnet','Deck'])
 assert.deepEqual(Object.keys(hashes).sort(),['color','normal','pbr'])
 return result
}
const close=(a,b,tol=0.00001)=>assert.ok(Math.abs(a-b)<tol,a+' vs '+b)
function angle(q,t){
 const dev=Math.min(...[1,-1].map(sign=>Math.hypot(...q.map((a,i)=>a-sign*t[i]))))
 assert.ok(dev<.00001,dev+' q='+q+' ref='+t)
 return dev
}
const axle=t=>[Math.cos(t/2),0,Math.sin(t/2),0]
try{
 await open()
 report.before=await probe('read')
 assert.equal(report.before.frame,138)
 await shot('V2-Start')
 await click('#cameraLink')
 await until(()=>last('camera')?.applied)
 await click('#motionLink')
 await until(()=>last('motion')?.data?.frame===1)
 await click('#play')
 await until(()=>last('motion')?.data?.frame>=80)
 await click('#play')
 await until(()=>last('motion')?.data?.playing===false)
 const stopped=last('motion').data
 const all=frames().map(x=>x.data)
 const numbers=[...new Set(all.map(x=>x.frame))]
 assert.deepEqual(numbers,Array.from({length:stopped.frame},(_,i)=>i+1))
 const errors=[]
 for(const rec of all){
   close(rec.t,(rec.frame-1)/24)
   const theta=rec.distance/.35*.008
   for(const name of ['Wheel_FL','Wheel_RL','Rotor_FR'])errors.push(angle(rec.actual[name],axle(theta)))
   errors.push(angle(rec.actual.F_Motor_Spin,axle(theta*9)))
 }
 const bl=await probe('read')
 const at=frames().length
 await wait(480);assert.equal(at,frames().length)
 assert.equal(bl.frame,stopped.frame)
 for(const [name,q] of Object.entries(bl.rot))angle(q,stopped.actual[name])
 report.playback={frames:numbers,paused:stopped,probe:bl,maxError:Math.max(...errors)}
 await shot('V2-Drive')
 await input('#time',6)
 await until(()=>last('motion').data.frame<stopped.frame)
 const seek=last('motion').data
 const back=all.find(d=>d.frame===seek.frame)
 assert.deepEqual(back.rot,seek.rot)
 report.seek=seek
 await click('#rewind');await until(()=>last('motion').data.frame===1)
 await click('#motionLink')
 report.restored=await probe('read')
 assert.deepEqual(report.restored.rot,report.before.rot)
 assert.equal(report.restored.frame,report.before.frame)
 console.log('DRIVE PASS',numbers.length,report.playback.maxError)
 const area=await page.locator('#viewport').boundingBox()
 const x=area.x+area.width*.45,y=area.y+area.height*.45
 await page.mouse.move(x,y);await page.mouse.down()
 await page.mouse.move(x+125,y+63,{steps:16});await page.mouse.up()
 await page.mouse.wheel(0,70);await wait(1450)
 const sent=cameraOut().at(-1).data,real=await probe('read')
 const [u,v,w]=sent.eye
 ;[u,-w,v].forEach((a,i)=>close(a,real.eye[i]))
 close(real.lens,36/(2*16/9*Math.tan(sent.fov*Math.PI/360)))
 report.camera={sent,real}
 await click('#ortho');await until(()=>cameraOut().at(-1).data.ortho)
 const ortho=await probe('read')
 assert.equal(ortho.ortho,true)
 close(ortho.scale,16/9*cameraOut().at(-1).data.height)
 report.camera.ortho=ortho
 await click('#ortho');await click('#home');await wait(1200)
 await probe('lookdev')
 report.initial=await surface('install')
 console.log('BAKED',report.initial)
 await wait(1200)
 const replies=cameraIn().length
 const still=cameraOut().length
 const rev=await probe('reverse')
 await until(()=>cameraIn().length>replies)
 await wait(720)
 const received=cameraIn().at(-1).data
 ;[5,3.88,5.2].forEach((val,i)=>close(val,received.eye[i]))
 assert.equal(cameraOut().length,still)
 assert.match(await page.innerText('#cammenu'),/联动镜头/)
 report.reverse={rev,received,echoes:cameraOut().length-still}
 await shot('V2-Ocean')
 await probe('shot_ocean')
 await click('#renderStill')
 await until(()=>events.some(m=>m.type==='job'&&m.status==='running'))
 report.changed=await surface('change')
 assert.notEqual(report.initial.hashes.color,report.changed.hashes.color)
 assert.equal(report.initial.hashes.pbr,report.changed.hashes.pbr)
 await shot('V2-Amber')
 await probe('shot_amber')
 console.log('CHANGE PASS',report.changed)
 await until(()=>events.some(m=>m.type==='job'&&m.status!=='running'),140)
 report.image=events.findLast(m=>m.type==='job')
 assert.equal(report.image.status,'done')
 const count=cameraIn().length
 await probe('free')
 await until(()=>cameraIn().length>count&&cameraIn().at(-1).data.ortho)
 await wait(600)
 report.free=cameraIn().at(-1).data
 assert.equal(await page.locator('#ortho').evaluate(el=>el.classList.contains('on')),true)
 await shot('V2-Free')
 await click('#home');await wait(750)
 await click('#cameraLink')
 const end=await probe('read')
 assert.equal(end.locked,report.before.locked)
 console.log('CAMERA PASS')
 const removed=events.length
 await probe('restore')
 await until(()=>events.slice(removed).some(m=>m.patch?.surface?.status==='clear'))
 assert.equal(await page.innerText('#surfaceStatus'),'材质自动')
 await probe('solid')
 await click('#fetchNow');await until(()=>events.filter(m=>m.type==='snapshot').length>1)
 check()
 assert.equal(events.filter(d=>d.error).length,0)
 writeFileSync('tests/stream_results.json',JSON.stringify(report,null,2))
 console.log('PASS',report.image)
}finally{
 console.log(events.filter(d=>d.error||d.type==='error'))
 await browser.close()
}
