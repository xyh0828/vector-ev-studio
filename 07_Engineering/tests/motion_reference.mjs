import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {GLTFLoader} from '../../03_Web/Source/node_modules/three/examples/jsm/loaders/GLTFLoader.js'
import {Vector3} from '../../03_Web/Source/node_modules/three/build/three.module.js'
import {mechanics} from '../../03_Web/Source/kinematics.mjs'
import {create,defaults,step} from '../../03_Web/Source/sim.mjs'
import {createMotion} from '../web/motion.mjs'
const glb=await new GLTFLoader().parseAsync(readFileSync(new URL('../../02_Models/EV_Optimized.glb',import.meta.url)).buffer,'')
const root=glb.scene.getObjectByName('EV_ROOT')
const db=new Map()
for(const group of root.children)group.traverse(o=>{
  const id=o.userData.part_id
  db.set(id,{o,id,sys:group.name,start:o.position.clone(),q:o.quaternion.clone(),scale:o.scale.clone(),base:o.geometry})
})
const objects=[...db.values()]
function check(){
 const rot={},bounds={}
 root.updateMatrixWorld(true)
 for(const {o,id} of objects){
   if(o.userData.spin||/^Wheel_[FR][LR]$/.test(id)){
     const q=o.quaternion
     rot[id]=[q.w,q.x,-q.z,q.y]
   }
   if(!o.geometry||!(/^(Tyre_|Spoke_|[FR]_Gear_[1-4]$|CV_Joint_|Column|Rack|Bushings_|Damper_|Strut_|Spring_|ShockMount_|Disc_|Deck$)/.test(id)||o.userData.inner))continue
   const v=new Vector3(),lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity]
   const positions=o.geometry.attributes.position
   for(let i=0;i<positions.count;i++){
     v.fromBufferAttribute(positions,i).applyMatrix4(o.matrixWorld)
     for(const [j,x] of [v.x,-v.z,v.y].entries()){lo[j]=Math.min(lo[j],x);hi[j]=Math.max(hi[j],x)}
   }
   bounds[id]=lo.concat(hi)
 }
 return {rot,bounds}
}
const mech=mechanics(db)
const cases=[]
for(const [config,bump,slow] of [
  [{},'',false],
  [{steering:320,target:15},'',true],
  [{ratio:7.8,steering:540,radius:.33,trackF:1.6,trackR:1.63,wheelbase:3.01,clearance:.16},'roll',false],
  [{ratio:10.5,steering:-420,radius:.36,wheelbase:2.89,clearance:.12},'both',true],
  [{target:20},'single',true]
]){
 const p={...defaults,open:0,layout:'single',...config}
 const options={open:0,slow,bump,rot:null}
 const s=create(p)
 const frames=[],acks=[]
 const driver=createMotion({options,db,objects},d=>{
    assert.ok(JSON.stringify(d).length<16000)
    frames.push({d,...check()});acks.push({seq:d.seq,frame:d.frame})
 })
 const sample={}
 mech.design(p);mech.reset()
 mech.animate(p,s.wheelRPM*Math.PI/30,0,options)
 driver.enable(true)
 driver.update(s,false)
 for(let i=0;frames.length<25;i++){
   if(i%4===0&&acks.length)driver.receive(acks.shift())
   const dt=driver.advance(1/60,true,s)
   if(!dt)continue
   const prev=s.distance
   step(s,p,dt)
   mech.animate(p,(s.distance-prev)/p.radius/dt,dt,options)
   if(frames.length===5)Object.assign(sample,s)
   driver.update(s,true,sample)
   assert.ok(i<300)
 }
 while(acks.length)driver.receive(acks.shift())
 assert.deepEqual(frames.map(f=>f.d.frame),Array.from({length:25},(_,i)=>i+1))
 driver.update(s,false)
 assert.equal(frames.length,26)
 assert.equal(frames.at(-1).d.playing,false)
 driver.receive(acks.shift())
 options.rot=null;mech.reset()
 mech.animate(p,sample.distance/p.radius/sample.t,sample.t,options)
 driver.seek(sample)
 mech.animate(p,sample.wheelRPM*Math.PI/30,0,options)
 driver.update(sample,false)
 assert.deepEqual(frames.at(-1).d.rot,frames[5].d.rot)
 assert.equal(frames.at(-1).d.frame,6)
 options.rot=null;mech.reset();mech.animate(p,0,0,options)
 driver.update(create(p),false)
 assert.equal(frames.at(-1).d.frame,1)
 assert.deepEqual(frames.at(-1).d.rot,[0,0,0,0])
 driver.enable(false)
 assert.equal(driver.advance(.013,true,s),.013)
 cases.push({p,bump,slow,frames})
}
// One rAF update may request several steps. A later speed change must not
// inherit unbounded clock debt from an earlier accelerated playback interval.
const s=create(defaults),options={rot:{FL:0,FR:0,RL:0,RR:0}}
const timer=createMotion({options},d=>timer.receive(d))
timer.enable(true);timer.update(s,true)
function wallFrames(n,rate){
 const begin=s.t
 for(let i=0;i<n;i++){
   s.t+=timer.advance(rate/60,true,s)
   timer.update(s,true)
 }
 return Math.round((s.t-begin)*24)
}
assert.equal(wallFrames(120,10),120)
assert.equal(wallFrames(60,.1),2)
console.log(JSON.stringify(cases))
