import * as T from 'three'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {steer} from './sim.mjs'

const pi=Math.PI, V=(...a)=>new T.Vector3(...a), Q=()=>new T.Quaternion()
const rad=d=>d*pi/180, up=V(0,1,0), axle=V(0,0,1)
const corners=['FL','FR','RL','RR']
const opening={Door_FL:-60,Door_RL:-60,Door_FR:60,Door_RR:60,ChargeFlap:-80,Hood:45,Tailgate:-40}

// The same 20° involute sampler as chassis.py. All first-stage pairs share a 144 mm centre distance.
function gear(teeth,offset) {
 const profile=new T.Shape(),root=(teeth/2-1.25)*.004,top=(teeth/2+1)*.004
 const base=teeth*.002*Math.cos(rad(20)),first=Math.max(base,root)
 function inv(r){const a=Math.acos(base/r);return Math.tan(a)-a}
 const half=pi/(2*teeth)+inv(teeth*.002)-.00085
 for(let j=0;j<teeth;j++){
  const t=2*pi*j/teeth+offset, flank=[[-half-.003,root]]
  for(let k=0;k<=5;k++){const r=first+(top-first)*k/5;flank.push([-half+inv(r),r])}
  const points=[[-pi/teeth,root],...flank,...flank.slice().reverse().map(([u,r])=>[-u,r])]
  for(let k=0;k<points.length;k++){
   const [u,r]=points[k]
   profile[j===0&&k===0?'moveTo':'lineTo'](r*Math.cos(t+u),r*Math.sin(t+u))
  }
 }
 profile.closePath()
 return new T.ExtrudeGeometry(profile,{depth:.028,bevelEnabled:false}).translate(0,0,-.014)
}

const box=(x,y,z,w,h,d)=>new T.BoxGeometry(w,h,d).translate(x,y,z)
const columnX=(i,count)=>(i-(count-1)/2)*.31
// Each row is an 18S string. Neighbouring double columns run in opposite directions.
function terminals(type,side) {
 const shapes=[]
 for(let j=0;j<9;j++){
   const z=(4-j)*.064
   if(type==='Bus'){
     shapes.push(box(0,0,z,.062,.004,.026))
     if(j<8)shapes.push(box(side*(j%2?-1:1)*.1225,0,z-.032,.017,.004,.082))
   }else for(const s of [-1,1]){
      if(type==='Tabs')for(const t of [-1,1])shapes.push(box(s*.0715+t*.051,0,z,.018,.006,.036))
      else shapes.push(box(s*.0715,0,z,.020,.001,.024))
   }
 }
 return mergeGeometries(shapes)
}
function packLinks(columns,dual) {
 const bars=[],sensors=[]
 const outer=dual?.568:.584
 for(let i=0;i<columns;i++){
   const x=columnX(i,columns)
   for(const sign of [-1,1])sensors.push(box(x+(dual?.0715:0),0,sign*(dual?.120:.102),.016,.004,.012))
   // Local origin of the Blender bridge node is (-.103, .303, 0).
   bars.push(box(x+(dual?-.0195:0),-.003,0,dual?.017:.026,.004,dual?.126:.09))
   if(i===columns-1)continue
   const a=x+(dual?.2255:0),z=(i%2?-1:1)*outer
   bars.push(box(a+.155,.003,z,.337,.004,.018))
   for(const via of [a,a+.31])bars.push(box(via,-.002,z,.017,.006,.018))
 }
 return {Battery_Bridges:mergeGeometries(bars),Pack_NTC:mergeGeometries(sensors)}
}


/** Recompute exploded poses from the current design, without accumulating slider deltas. */
export function applyExplosion(objects,db,mode,v){
  const offset={Exterior:[0,1.24,0],Interior:[0,.59,0],Battery_System:[0,-.75,0],Front_Drive_Unit:[.64,.2,0],Rear_Drive_Unit:[-.64,.2,0],Thermal_System:[0,.48,.72],Electrical_System:[0,.36,-.74]}
  for(const d of objects){
    const {o,sys,id}=d,at=d.dynamic||d.start
    let delta
    if(mode===10&&offset[id])delta=V(...offset[id])
    if(mode===10&&/^Wheel_/.test(id)&&o.parent===db.get('Wheels').o)delta=V(0,0,id.endsWith('L')?-.66:.66)
    if(sys==='Battery_System'&&[10,4].includes(mode)){
      if(id==='Battery_Lid')delta=V(0,mode===4?.99:.19,mode===4?.13:0)
      else if(/^Battery_Module_\d+$/.test(id))delta=V(at.x*.18,.19,Math.sign(at.z)*.08)
      else if(/^Battery_Cell_/.test(id)&&mode===4)delta=V(at.x*.14,.2,.16*at.z)
      else if(id==='Battery_Shield')delta=V(0,-.28,0)
      else if(id==='Battery_Tray')delta=V(0,-.13,0)
    }
    if(mode===5&&sys.endsWith('Drive_Unit')){
      if(id.endsWith('_Gear_Case'))delta=V(0,0,-.32)
      else if(id.endsWith('_Motor_Spin'))delta=V(0,0,.35)
      else if(/Inverter|_SiC/.test(id)&&!d.par?.id.includes('Inverter'))delta=V(0,.31,0)
      else if(o.userData.cover)delta=V(0,0,.75)
    }
    if(!delta&&!d.exploded)continue
    o.position.copy(at)
    d.exploded=v?delta?.multiplyScalar(v):undefined
    if(d.exploded)o.position.add(d.exploded)
  }
}

export function mechanics(db){
 const n=id=>db.get(id).o
 const records=[...db.values()]
 const spinning=records.filter(d=>d.o.userData.spin&&!d.o.userData.corner)
 const links=records.filter(d=>d.o.userData.inner)
 const trims=records.filter(d=>/^Door(Card|Pull|Wood)_/.test(d.id))
 const backups=new Map(),gears=new Map(),pack=new Map()
 let last='',phase=0
 function swap(o,geometry) {
    if(!backups.has(o))backups.set(o,o.geometry)
    o.geometry=geometry??backups.get(o)
 }
 function gearSet(ratio){
    const t1={7.8:20,9:18,10.5:16}[ratio]
    if(!t1)throw RangeError('减速比应为 7.8、9 或 10.5')
    for(const end of ['F','R']) for(const g of [1,2]){
      const obj=n(end+'_Gear_'+g)
      const teeth=g===1?t1:72-t1
      if(ratio!==9&&!gears.has(teeth))gears.set(teeth,gear(teeth,g===1?0:pi/teeth))
      swap(obj,gears.get(teeth))
      obj.userData.teeth=teeth
    }
 }
 function battery(p) {
   const dual=p.layout==='dual',key=p.modules+'/'+dual
   if(![8,10,12].includes(p.modules))throw RangeError('模组数应为 8、10 或 12')
   if(!pack.has(key))pack.set(key,packLinks(p.modules/2,dual))
   for(const [id,geometry] of Object.entries(pack.get(key)))swap(n(id),geometry)
   for(let i=1;i<=12;i++){
      const code=String(i).padStart(2,'0'),mod=n('Battery_Module_'+code)
      const side=i%2?1:-1
      mod.userData.omit=i>p.modules
      mod.position.x=columnX(Math.floor((i-1)/2),p.modules/2)
      db.get(mod.name).dynamic=mod.position.clone()
      for(const type of ['Tabs','Bus','Vent']){
        const k=type==='Bus'?type+side:type
        if(dual&&!pack.has(k))pack.set(k,terminals(type,side))
        swap(n(type+'_'+code),dual?pack.get(k):null)
      }
      for(const cell of mod.children){
        if(!cell.name.startsWith('Battery_Cell_'))continue
        const data=db.get(cell.name),k=cell.userData.cellIndex
        if(dual){
          const row=Math.floor(k/2)
          cell.position.x=side*(k%2===row%2?-.0715:.0715)
          cell.position.z=(4-row)*.064
          cell.scale.set(.49,1,2)
        }else{cell.position.copy(data.start);cell.scale.copy(data.scale)}
        data.dynamic=cell.position.clone()
      }
   }
 }
 // Pack connectors stay on the fixed tray, while each drive unit and its
 // electrical and thermal accessories move with the corresponding axle.
 const service=records.filter(d=>['Electrical_System','Thermal_System'].includes(d.o.parent.name))
 for(const d of service){
    if(!d.o.userData.path)continue
    d.route=d.o.userData.path.slice()
    if(/^(Cool_(In|Out|Rear|Return)|HV_Rear_|DC_Link_)/.test(d.id)){
       d.o.geometry=d.o.geometry.clone()
       d.source=d.o.geometry.attributes.position.clone()
    }
 }
 function routes(dx,height){
   // Interpolate between the pack rim and the axle-side cable clamps.
   const travel=x=>Math.sign(x)*dx*T.MathUtils.smoothstep(Math.abs(x),1.03,1.16)
   for(const {o,start,route,source} of service){
     const move=Math.sign(start.x)*dx
     if(source){
        const pos=o.geometry.attributes.position
        for(let i=0;i<pos.count;i++){
          const x=source.getX(i)
          pos.setX(i,x+travel(start.x+x))
        }
        pos.needsUpdate=true
        o.geometry.computeBoundingBox();o.geometry.computeBoundingSphere()
     }else o.position.x=start.x+move
     if(route)for(let i=0;i<route.length;i+=3){
        o.userData.path[i]=route[i]+(source?travel(route[i]):move)
        o.userData.path[i+1]=route[i+1]+height
     }
   }
 }
 function design(p){
   const key=[p.modules,p.layout,p.ratio,p.wheelbase,p.radius,p.trackF,p.trackR,p.clearance].join('/')
   if(key===last)return
   gearSet(p.ratio);battery(p)
   const height=p.clearance-.14, stretch=p.wheelbase/2.95
   for(const sys of ['Exterior','Body_Structure','Interior']){
     n(sys).scale.x=stretch;n(sys).position.y=height
   }
   for(const sys of ['Battery_System','Thermal_System','Electrical_System'])n(sys).position.y=height
   for(const end of ['F','R']){
     const dx=(end==='F'?1:-1)*(p.wheelbase-2.95)/2
     const shift=V(dx,height,0)
     n(end==='F'?'Front_Drive_Unit':'Rear_Drive_Unit').position.copy(shift)
     for(const name of ['Subframe','Sway']){
        const rec=db.get(end+'_'+name)
        rec.o.position.copy(rec.start).add(shift)
     }
   }
   const dx=(p.wheelbase-2.95)/2
   const column=db.get('Column'),left=.71*stretch,right=1.684+dx
   column.o.scale.x=(right-left)/(1.684-.71)
   column.o.position.set(left+(column.start.x-.71)*column.o.scale.x,column.start.y+height,column.start.z)
   n('EPS').position.copy(db.get('EPS').start).add(V(dx,height,0))
   routes(dx,height)
   for(const d of records)if(d.id===d.sys)d.dynamic=d.o.position.clone()
   last=key
 }
 function doors(open){
    for(const [id,deg] of Object.entries(opening)){
       const a=id==='Hood'||id==='Tailgate'?axle:up
       n(id).quaternion.copy(db.get(id).q).multiply(Q().setFromAxisAngle(a,rad(deg)*open))
    }
    // Door trim remains in the interior tree so the cabin can be isolated independently.
    for(const {id,o,start,q} of trims){
       const door=n('Door_'+(id.endsWith('1')?'F':'R')+id.at(-2))
       o.position.copy(start).sub(door.position).applyQuaternion(door.quaternion).add(door.position)
       o.quaternion.copy(door.quaternion).multiply(q)
    }
 }

 // Align each link's local extrusion with +Z once. Its circular section then stays
 // constant while the two endpoints follow the updated ball joint and bushing.
 for(const d of links){
   const {inner,outer}=d.o.userData
   const direction=V(...outer).sub(V(...inner))
   d.length=direction.length()
   d.o.geometry=d.o.geometry.clone().applyQuaternion(Q().setFromUnitVectors(direction.normalize(),axle))
 }
 // The GLB batches inner/outer bushings and upper/lower spring seats into single
 // draw calls. Keep one undeformed copy and move only their wheel-side vertices.
 const sections=new Map()
 for(const c of corners)for(const name of ['Bushings_','Strut_']){
   const id=name+c,d=db.get(id)
   d.o.geometry=d.o.geometry.clone()
   const {position,normal}=d.o.geometry.attributes,indices=[]
   for(let i=0;i<position.count;i++){
     const outer=name==='Bushings_'?Math.abs(position.getZ(i)+d.start.z)>.58:position.getY(i)+d.start.y<.35
     if(outer)indices.push(i)
   }
   sections.set(id,{indices,base:position.clone(),normal:normal.clone()})
 }
 function section(id,offset,rotation,pivot){
    const {indices,base,normal}=sections.get(id)
    const geometry=n(id).geometry,p=geometry.attributes.position,m=geometry.attributes.normal,v=V()
    for(const i of indices){
       v.fromBufferAttribute(base,i)
       if(rotation){
         v.sub(pivot).applyQuaternion(rotation).add(pivot)
         const a=V().fromBufferAttribute(normal,i).applyQuaternion(rotation)
         m.setXYZ(i,a.x,a.y,a.z)
       }
       p.setXYZ(i,v.x+offset.x,v.y+offset.y,v.z+offset.z)
    }
    p.needsUpdate=true
    if(rotation)m.needsUpdate=true
    geometry.computeBoundingBox();geometry.computeBoundingSphere()
 }
 function spring(t,c){
   const {origin,shift,side,atWheel}=t
   const ball=V(...n('LowerA_'+c).userData.outer)
   // Mounting point lies 56% of the distance outboard along the lower arm.
   const move=atWheel(ball).sub(ball).sub(shift).multiplyScalar(.56)
   const base=V(origin.x+.076,.218,side*.589),end=V(base.x,.687,base.z)
   const bottom=base.clone().add(shift).add(move),top=end.clone().add(shift)
   const direction=top.clone().sub(bottom),length=direction.length()
   const tilt=Q().setFromUnitVectors(up,direction.normalize())
   function align(key,from,to,scale=1){
     const {o,start}=db.get(key+'_'+c)
     o.scale.y=scale
     o.position.copy(start).sub(from).multiply(o.scale).applyQuaternion(tilt).add(to)
     o.quaternion.copy(tilt)
   }
   align('Damper',base,bottom)
   align('ShockMount',base,bottom)
   align('Strut',end,top)
   section('Strut_'+c,V(0,.469-length,0))
   // Distance between the seats at rest: .618 - .308 = .310 m.
   align('Spring',base.clone().addScaledVector(up,.09),bottom.clone().addScaledVector(direction,.09),(length-.159)/.31)
 }
 function suspension(turns) {
   let rack=0
   for(const c of corners){
      const t=turns[c]
      const {origin,hub,shift,yaw,side,atWheel}=t
      const {o,start}=db.get('Bushings_'+c)
      o.position.copy(start).add(shift)
      section(o.name,hub.clone().sub(origin).sub(shift),yaw,origin.clone().sub(start))
      spring(t,c)
      if(c[0]==='F'){
         const {inner,outer}=n('TieRod_'+c).userData
         const a=V(...inner),b=V(...outer),length2=a.distanceToSquared(b)
         const v=atWheel(b).sub(a).sub(shift)
         // Fit a common sliding rack to the two ideal Ackermann target angles.
         rack+=(v.z-side*Math.sqrt(length2-v.x*v.x-v.y*v.y))/2
      }
   }
   for(const id of ['Rack','RackBellows']){
      n(id).position.copy(db.get(id).start).add(turns.FL.shift)
      n(id).position.z+=rack
   }
   for(const {id,o,length} of links){
      const {inner,outer,corner}=o.userData
      const {shift,atWheel}=turns[corner]
      const a=id.startsWith('Arm_')?atWheel(V(...inner)):V(...inner).add(shift)
      if(id.startsWith('TieRod_'))a.z+=rack
      const b=atWheel(V(...outer)),dir=b.clone().sub(a)
      o.position.copy(a).lerp(b,.5)
      o.scale.z=dir.length()/length
      o.quaternion.setFromUnitVectors(axle,dir.normalize())
   }
 }
 let lastPose=''
 function animate(p,omega,dt,opt){
   const tw=steer(p),dl=opt.slow?.008:1
   phase+=dt
   const wave=Math.sin(phase*3),turns={}
   if(!opt.rot)opt.rot={FL:0,FR:0,RL:0,RR:0}
   for(const c of corners){
     const side=c[1]==='L'?-1:1,front=c[0]==='F',end=front?1:-1
     const jump=wave*(opt.bump==='both'?.04:opt.bump==='roll'?-side*.036:opt.bump==='single'&&c==='FL'?.046:0)
     const angle=front?(side<0?tw.left:tw.right):0
     const track=front?p.trackF:p.trackR
     const speedRatio=Number.isFinite(tw.radius)?Math.hypot(tw.radius+side*Math.sign(p.steering)*track/2,front?p.wheelbase:0)/tw.radius:1
     opt.rot[c]+=dt*omega*dl*speedRatio
     const origin=V(end*1.475,.35,side*(front?.815:.82))
     const shift=V(end*(p.wheelbase-2.95)/2,p.clearance-.14,0)
     const hub=V(end*p.wheelbase/2,p.radius+jump,side*track/2)
     const yaw=Q().setFromAxisAngle(up,angle),spin=Q().setFromAxisAngle(axle,-opt.rot[c])
     const atWheel=point=>point.clone().sub(origin).applyQuaternion(yaw).add(hub)
     turns[c]={origin,hub,shift,yaw,atWheel,side}
     db.get('Wheel_'+c).dynamic=hub
     n('Wheel_'+c).scale.setScalar(p.radius/.35)
     for(const part of ['Wheel','Rotor','Caliper','Knuckle']){
       const {o,start,q}=db.get(part+'_'+c)
       o.position.copy(part==='Wheel'?hub:atWheel(start))
       o.quaternion.copy(yaw)
       if(part==='Wheel'||part==='Rotor')o.quaternion.multiply(spin)
       o.quaternion.multiply(q)
     }
     // Shaft coordinates are local to the sprung drive unit. Preserve the inner
     // spline position and move the outer end with the steering knuckle.
     const shaft=n('Shaft_'+c)
     const a=V(origin.x,.35,side*.176)
     const b=atWheel(V(origin.x,.35,side*.776)).sub(shift)
     const dir=b.clone().sub(a).multiplyScalar(side)
     shaft.position.copy(a).lerp(b,.5)
     shaft.scale.z=dir.length()/.60
     shaft.quaternion.setFromUnitVectors(axle,dir.normalize()).multiply(spin)
   }
   const pose=[last,p.steering,opt.bump,opt.bump?wave:0].join('/')
   if(pose!==lastPose){suspension(turns);lastPose=pose}
   const front=(opt.rot.FL+opt.rot.FR)/2,rear=(opt.rot.RL+opt.rot.RR)/2
   for(const {id,o,q} of spinning){
     const angle=id.startsWith('F_')?front:rear
     const ratio=id.includes('Motor_Spin')?p.ratio:o.userData.spin
     o.quaternion.setFromAxisAngle(axle,-angle*ratio).multiply(q)
   }
   n('SteeringWheel').quaternion.copy(db.get('SteeringWheel').q).multiply(Q().setFromAxisAngle(V(1,0,0),-rad(p.steering)))
   doors(opt.open)
   for(const sys of ['Exterior','Body_Structure','Interior'])n(sys).rotation.x=opt.bump==='roll'?wave*.027:0
 }
 return {design,animate,reset(){phase=0}}
}
