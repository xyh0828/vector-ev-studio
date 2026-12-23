import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import test from 'node:test'
import {Vector3,Box3} from '../../03_Web/Source/node_modules/three/build/three.module.js'
import {GLTFLoader} from '../../03_Web/Source/node_modules/three/examples/jsm/loaders/GLTFLoader.js'
import {mechanics,applyExplosion} from '../../03_Web/Source/kinematics.mjs'
import {defaults} from '../../03_Web/Source/sim.mjs'

const source=new URL('../../02_Models/EV_Optimized.glb',import.meta.url)
const glb=await new GLTFLoader().parseAsync(readFileSync(source).buffer,'')
const root=glb.scene.getObjectByName('EV_ROOT')
const db=new Map(), v=(...args)=>new Vector3(...args)
for(const group of root.children)group.traverse(o=>{
  const id=o.userData.part_id
  db.set(id,{id,o,sys:group.name,par:db.get(o.parent.name),start:o.position.clone(),q:o.quaternion.clone(),scale:o.scale.clone()})
})
const objects=[...db.values()],n=id=>db.get(id).o, mech=mechanics(db)
const opts=bump=>({slow:false,bump,open:.5,rot:null})
const check=(a,b,id)=>assert.ok(a.distanceTo(b)<1e-6,id+' 实际 '+a.toArray()+' 期望 '+b.toArray())

test('48 组设计与分解模式，滑动复爆及回零后所有局部位置精确复原',()=>{
 const snap=()=>objects.map(d=>d.o.position.clone())
 function compare(expected){
   objects.forEach(({o,id},i)=>assert.ok(o.position.equals(expected[i]),id+' 发生累计位置偏差'))
 }
 for(const modules of [8,12,10,12])for(const layout of ['single','dual'])for(const clearance of [.12,.17])for(const mode of [4,10,5]){
   const p={...defaults,modules,layout,clearance,wheelbase:3.01,radius:.36,steering:350}
   const opt=opts('single')
   mech.design(p)
   const draw=()=>{
     mech.animate(p,10,0,opt)
     // As in viewer.draw, the wheel simulator establishes a fresh rolling pose first.
     if(mode===10)for(const c of ['FL','FR','RL','RR']){
        const d=db.get('Wheel_'+c)
        if(d.exploded)d.o.position.add(d.exploded)
     }
   }
   draw()
   const assembled=snap()
   const explode=value=>{applyExplosion(objects,db,mode,value);draw()}
   explode(1)
   const apart=snap()
   const key={4:'Battery_Cell_01_01',5:'F_Motor_Spin',10:'Wheel_FL'}[mode]
   const i=objects.indexOf(db.get(key))
   assert.ok(assembled[i].distanceTo(apart[i])>.19,key+' 未分解')
   for(const u of [.1,.2,.4,.7,.92,.15,.08,1,.48,.2,.05,1]){
     explode(u)
     if(u===1)compare(apart)
   }
   explode(0)
   compare(assembled)
 }
})

test('极限轴距下前逆变器与高压线两极接续，电池端固定，后电驱与冷却管路随动',()=>{
 for(const [wheelbase,clearance] of [[2.95,.14],[2.89,.17],[3.01,.12],[2.95,.14]]){
   mech.design({...defaults,wheelbase,clearance})
   root.updateMatrixWorld(true)
   const dx=(wheelbase-2.95)/2,h=clearance-.14
   const inverter=new Box3().setFromObject(n('F_Inverter'))
   for(const side of ['P','N']){
     const lead=n('HV_Front_'+side)
     const end=v(...lead.userData.path.slice(-3))
     check(end,v(1.339+dx,(side==='P'?.578:.55)+h,.043),lead.name)
     assert.ok(inverter.containsPoint(end)&&new Box3().setFromObject(lead).containsPoint(end),lead.name+' 端点悬空')
   }
   const point=(id,reverse=false)=>v(...(reverse?n(id).userData.path.slice(-3):n(id).userData.path.slice(0,3)))
   check(point('DC_Link_P'),v(.95,.259+h,.42),'电池端')
   check(point('HV_Rear_P',true),v(-1.764-dx,.571+h,.223),'后逆变器')
   check(point('Cool_Out'),v(1.01,.171+h,.53),'冷板出口')
   check(point('Cool_In',true),v(1.01,.171+h,-.53),'冷板入口')
   check(point('Cool_Rear',true),v(-1.748-dx,.403+h,.198),'后电驱水套')
 }
})

test('720 组位姿的连杆、球铰、塔顶与转向拉杆接续，全部节点变换有限',()=>{
 for(const wheelbase of [2.89,2.95,3.01])for(const trackF of [1.59,1.65])
 for(const clearance of [.12,.17])for(const radius of [.33,.36])
 for(const steering of [-540,-250,0,250,540])for(const bump of ['single','roll','both']){
   const p={...defaults,wheelbase,trackF,trackR:trackF+.01,clearance,radius,steering}
   const opt=opts(bump)
   mech.design(p);mech.reset()
   for(const dt of [Math.PI/6,Math.PI/3]){
     mech.animate(p,8,dt,opt)
     root.updateMatrixWorld(true)
     for(const {id,o} of objects){
       assert.ok(o.matrixWorld.elements.every(Number.isFinite),id)
       if(o.userData.inner){
         const {corner:c,inner,outer}=o.userData
         const len=v(...inner).distanceTo(v(...outer))
         const a=o.localToWorld(v(0,0,-len/2)),b=o.localToWorld(v(0,0,len/2))
         const orig=db.get('Wheel_'+c).start,k=n('Knuckle_'+c)
         check(b,k.localToWorld(v(...outer).sub(orig)),id)
         const off=v((c[0]==='F'?1:-1)*(wheelbase-2.95)/2,clearance-.14,0)
         if(id.startsWith('TieRod'))off.z+=n('Rack').position.z
         if(id.startsWith('Arm'))check(a,k.localToWorld(v(...inner).sub(orig)),id)
         else check(a,v(...inner).add(off),id)
       }
       if(id.startsWith('Strut_')){
         const c=id.slice(-2),top=v(0,.687-db.get(id).start.y,0)
         const expected=v((c[0]==='F'?1:-1)*wheelbase/2+.076,.687+clearance-.14,(c[1]==='L'?-1:1)*.589)
         check(o.localToWorld(top),expected,id)
       }
     }
   }
 }
})
