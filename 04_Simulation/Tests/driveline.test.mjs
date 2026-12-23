import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {Vector3,Quaternion} from '../../03_Web/Source/node_modules/three/build/three.module.js'
import {GLTFLoader} from '../../03_Web/Source/node_modules/three/examples/jsm/loaders/GLTFLoader.js'
import {mechanics} from '../../03_Web/Source/kinematics.mjs'
import {defaults,steer} from '../../03_Web/Source/sim.mjs'

const source=new URL('../../02_Models/EV_Optimized.glb',import.meta.url)
const glb=await new GLTFLoader().parseAsync(readFileSync(source).buffer,'')
const root=glb.scene.getObjectByName('EV_ROOT')
const db=new Map()
for (const group of root.children) group.traverse(o=>{
  const id=o.userData.part_id||o.name
  assert.ok(!db.has(id),'重复 ID '+id)
  db.set(id,{id,o,sys:group.name,start:o.position.clone(),q:o.quaternion.clone(),scale:o.scale.clone()})
})
const obj=id=>db.get(id).o, mech=mechanics(db)
const opts=()=>({slow:false,bump:'',open:0,rot:null})
const axle=new Vector3(0,0,1)
const close=(a,b,t=1e-6)=>assert.ok(Math.abs(a-b)<t,'实际 '+a+' 期望 '+b)
const pos=o=>o.getWorldPosition(new Vector3())
const expectSpin=(o,rad)=>{
  const expected=new Quaternion().setFromAxisAngle(axle,-rad)
  close(o.getWorldQuaternion(new Quaternion()).angleTo(expected),0)
}

// 正面轮廓由顶点的极角排序得到。中心孔位于两齿圈的最小轮廓之外，不参与齿面检测。
function profile(o,z) {
  const attribute=o.geometry.getAttribute('position')
  const unique=new Map()
  let tip=0
  for(let i=0;i<attribute.count;i++){
    const x=attribute.getX(i),y=attribute.getY(i),r=Math.hypot(x,y)
    if (r<.020||attribute.getZ(i)<0) continue
    unique.set([x,y].join(),{x,y,r,t:Math.atan2(y,x)})
    tip=Math.max(r,tip)
  }
  const points=[...unique.values()].sort((a,b)=>a.t-b.t)
  const peaks=points.filter(p=>Math.abs(p.r-tip)<1e-6)
  // 模型每个齿顶有一对断面端点。
  assert.equal(peaks.length,2*z)
  close(tip,.004*(z/2+1))
  return {points,tip}
}
function boundary(profile,angle,x0,y0,low,high) {
  const c=Math.cos(angle),s=Math.sin(angle)
  const pts=profile.points.map(({x,y})=>[c*x-s*y+x0,s*x+c*y+y0])
  const edges=[]
  for(let i=0;i<pts.length;i++){
    const a=pts[i],b=pts[(i+1)%pts.length]
    if (Math.max(a[0],b[0])>=low && Math.min(a[0],b[0])<=high) edges.push([a,b])
  }
  return edges
}
function side(a,b,p) {
  return (b[0]-a[0])*(p[1]-a[1])-(b[1]-a[1])*(p[0]-a[0])
}
function gap(a,b,p) {
  const dx=b[0]-a[0],dy=b[1]-a[1]
  const u=((p[0]-a[0])*dx+(p[1]-a[1])*dy)/(dx*dx+dy*dy)
  if (u<0) return Math.hypot(p[0]-a[0],p[1]-a[1])
  if (u>1) return Math.hypot(p[0]-b[0],p[1]-b[1])
  return Math.hypot(p[0]-a[0]-u*dx,p[1]-a[1]-u*dy)
}
function gearPair(a,b,z1,z2) {
  const origin=pos(a),dst=pos(b)
  close(origin.z,dst.z)
  close(origin.y,dst.y)
  close(dst.x-origin.x,(z1+z2)*.002)
  const one=profile(a,z1),two=profile(b,z2)
  const low=dst.x-two.tip,high=origin.x+one.tip
  let min=Infinity,max=0
  for(let i=0;i<=128;i++){
    const phase=2*Math.PI*i/128
    const as=boundary(one,-phase/z1,origin.x,origin.y,low,high)
    const bs=boundary(two,phase/z2,dst.x,dst.y,low,high)
    let d=Infinity
    for (const [A,B] of as) for (const [C,D] of bs) {
      if (Math.max(A[1],B[1])+d<Math.min(C[1],D[1])||Math.max(C[1],D[1])+d<Math.min(A[1],B[1])) continue
      if(side(A,B,C)*side(A,B,D)<0&&side(C,D,A)*side(C,D,B)<0)
        throw Error(a.name+' 与 '+b.name+' 齿廓相交，相位 '+i+'/128')
      d=Math.min(d,gap(A,B,C),gap(A,B,D),gap(C,D,A),gap(C,D,B))
    }
    min=Math.min(min,d)
    max=Math.max(max,d)
  }
  assert.ok(min>0&&max<.001,'齿侧间隙超出本示意模型的 0 至 1 mm 范围')
  return [min*1000,max*1000]
}

for(const [ratio,t1,t2] of [[7.8,20,52],[9,18,54],[10.5,16,56]]){
  test('GLB 双驱动单元齿形、中心距、角速度与半轴，i='+ratio,()=>{
    const p={...defaults,ratio},opt=opts()
    mech.design(p)
    mech.animate(p,0,0,opt)
    root.updateMatrixWorld(true)
    close(t2/t1*3,p.ratio)
    for(const f of ['F','R']){
      const gears=[1,2,3,4].map(i=>obj(f+'_Gear_'+i))
      const first=gearPair(gears[0],gears[1],t1,t2)
      const final=gearPair(gears[2],gears[3],18,54)
      console.log(f,ratio,'两级 129 个相位的间隙范围/mm',first,final)
    }
    const w=20/p.radius
    for(let i=0;i<120;i++) mech.animate(p,w,1/120,opt)
    root.updateMatrixWorld(true)
    for(const f of ['F','R']){
      for(const [j,k] of [p.ratio,-3,-3,1].entries()) expectSpin(obj(f+'_Gear_'+(j+1)),w*k)
      for(const side of ['L','R']){
        for(const id of ['Wheel_','Shaft_','Rotor_']) expectSpin(obj(id+f+side),w)
        expectSpin(obj('Caliper_'+f+side),0)
      }
    }
  })
}
test('转向联动、前后轮距和轴距、轮心高度与可见电芯数',()=>{
  for(const modules of [8,10,12]){
    const p={...defaults,modules,wheelbase:2.89,trackF:1.59,trackR:1.6,radius:.33,steering:450}
    const opt=opts()
    mech.design(p)
    mech.animate(p,2,1,opt)
    const FL=pos(obj('Wheel_FL')),FR=pos(obj('Wheel_FR')),RL=pos(obj('Wheel_RL')),RR=pos(obj('Wheel_RR'))
    close(FL.x-RL.x,p.wheelbase)
    close(FR.z-FL.z,p.trackF)
    close(RR.z-RL.z,p.trackR)
    close(RR.y,p.radius)
    const angles=steer(p)
    for(const [corner,angle] of [['FL',angles.left],['FR',angles.right]]) {
      const normal=axle.clone().applyQuaternion(obj('Wheel_'+corner).quaternion)
      close(Math.atan2(normal.x,normal.z),angle)
    }
    assert.ok(opt.rot.FL<opt.rot.FR&&opt.rot.RL<opt.rot.RR)
    const cells=[...db.values()].filter(({id,o})=>id.startsWith('Battery_Cell_')&&!o.parent.userData.omit)
    assert.equal(cells.length,modules*18)
  }
})
test('侧门内板与拉手随对应车门刚体联动，开闭后能复原',()=>{
  const p={...defaults,wheelbase:3.01,clearance:.17},opt=opts()
  mech.design(p)
  mech.animate(p,0,0,opt)
  root.updateMatrixWorld(true)
  const relative=(trim,door)=>obj(door).matrixWorld.clone().invert().multiply(obj(trim).matrixWorld)
  for(const [trim,door] of [['DoorCard_L0','Door_RL'],['DoorPull_R1','Door_FR']]){
    const initial=relative(trim,door),closed=pos(obj(trim))
    for(const open of [.5,1,.5,0]){
      opt.open=open
      mech.animate(p,0,0,opt)
      root.updateMatrixWorld(true)
      const delta=relative(trim,door)
      delta.elements.forEach((v,j)=>close(v,initial.elements[j]))
      const moved=closed.distanceTo(pos(obj(trim)))
      if(open===0)close(moved,0)
      else assert.ok(moved>.01,'开门时部件未跟随 '+trim)
    }
  }
})
test('跳动和转向时半轴在电驱端和轮端的连接坐标',()=>{
  for(const overrides of [{},{steering:540,wheelbase:2.89,trackF:1.59,clearance:.17,radius:.33},
                              {steering:-540,wheelbase:3.01,trackF:1.65,clearance:.12,radius:.36}]){
    const p={...defaults,...overrides},opt={...opts(),bump:'single'}
    mech.reset()
    mech.design(p)
    mech.animate(p,20/p.radius,Math.PI/6,opt)
    root.updateMatrixWorld(true)
    const wheel=obj('Wheel_FL'),shaft=obj('Shaft_FL')
    close(pos(wheel).y,p.radius+.046)
    const inner=new Vector3(p.wheelbase/2,.35+p.clearance-.14,-.176)
    const outer=wheel.localToWorld(new Vector3(0,0,.039*.35/p.radius))
    close(shaft.localToWorld(new Vector3(0,0,.30)).distanceTo(inner),0)
    close(shaft.localToWorld(new Vector3(0,0,-.30)).distanceTo(outer),0)
    for(const item of db.values())assert.ok(item.o.matrixWorld.elements.every(Number.isFinite),item.id+' 存在非有限变换')
  }
})
test('切换单、双列时更新电芯排布和模组跨接排',()=>{
  for(const modules of [8,10,12])for(const layout of ['single','dual']){
    mech.design({...defaults,modules,layout})
    const g=obj('Battery_Bridges').geometry
    assert.equal((g.index?.count??g.attributes.position.count)/3,(modules/2*4-3)*12)
    const cells=obj('Battery_Module_01').children.filter(o=>o.name.startsWith('Battery_Cell_'))
    assert.equal(new Set(cells.map(o=>o.position.x)).size,layout==='single'?1:2)
    assert.equal(new Set(cells.map(o=>o.position.z)).size,layout==='single'?18:9)
  }
})
