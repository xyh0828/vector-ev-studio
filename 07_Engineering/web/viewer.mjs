import * as T from 'three'
import {studioFloor,studio} from '../../03_Web/Source/showroom.mjs'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {OrbitControls} from 'three/addons/controls/OrbitControls.js'
import {mechanics,applyExplosion} from '../../03_Web/Source/kinematics.mjs'
const V=(...a)=>new T.Vector3(...a),Q=(...a)=>new T.Quaternion(...a),$=s=>document.getElementById(s)
export const systems=['Exterior','Body_Structure','Battery_System','Front_Drive_Unit','Rear_Drive_Unit','Wheels','Front_Suspension','Rear_Suspension','Steering_System','Brake_System','Thermal_System','Electrical_System','Interior']
const [shell,frame,batt,fd,rd,wheel,fs,rs,steer,brake,heat,hv,cabin]=systems
export const modes=['整车外观','透明透视','白车身','底盘总成','动力电池','电驱总成','悬架转向','热管理','电气系统','智能座舱','爆炸分解','能量流动','动态运行','剖切分析']
export const cameras=['等轴视图','前视图','后视图','左视图','右视图','俯视图','仰视图','驾驶员视角']
const modeSets=[systems,systems,[frame],[frame,batt,fd,rd,wheel,fs,rs,steer,brake,heat,hv],[batt],[fd,rd],[fs,rs,wheel,steer,brake],[heat,batt,fd,rd],[hv,batt,fd,rd],[cabin],systems,[batt,fd,rd,hv,wheel],[shell,wheel,brake,cabin,fd,rd,batt,hv],systems]
const displayCoords=v=>[v.x,-v.z,v.y].map(x=>(1000*x).toFixed(0)).join('，')
export async function viewer(events){
 const el=$('viewport'),labels=$('labels'),tip=$('tip')
 const renderer=new T.WebGLRenderer({antialias:true,alpha:true,preserveDrawingBuffer:true,stencil:true})
 renderer.setPixelRatio(Math.min(2,Math.max(1.25,devicePixelRatio)))
 renderer.toneMapping=T.ACESFilmicToneMapping
 renderer.toneMappingExposure=1.05
 renderer.localClippingEnabled=true
 const scene=new T.Scene(),canvas=renderer.domElement
 el.prepend(canvas)
 studio(scene,renderer)
 const room={active:false},ground=studioFloor();scene.add(ground)
 const perspective=new T.PerspectiveCamera(30,1,.015,160),orthographic=new T.OrthographicCamera(-3,3,3,-3,.01,160)
 let camera=perspective, orbit=new OrbitControls(camera,canvas)
 let followCamera=false,framing=null
 orbit.addEventListener('change',()=>{followCamera=false})
 orbit.enableDamping=true;orbit.dampingFactor=.12;orbit.minDistance=.095;orbit.maxDistance=36;orbit.maxZoom=60;orbit.minZoom=.14
 let W,H,transition=null,camIndex=0,mode=0,selection='',solo='',hidden=new Set(),forced=new Set(),levels={},explode=0,axis=2,cut=0,inverse=false
 const clip=new T.Plane(V(0,0,-1),0),planes=[clip]
 const db=new Map(),meshes=[],objects=[],ray=new T.Raycaster(),pointer=new T.Vector2(),aim=new T.Vector3()
 const base64=$('asset').textContent
 const data=Uint8Array.from(atob(base64),c=>c.charCodeAt(0))
 const glb=await new GLTFLoader().parseAsync(data.buffer,'')
 const car=glb.scene
 scene.add(car)
 const root=car.getObjectByName('EV_ROOT')
 const node=(o,sys,par)=>{
   const id=o.userData.part_id||o.name
   const rec={id,o,zh:o.userData.zh||id,sys,par,children:[],start:o.position.clone(),q:o.quaternion.clone(),scale:o.scale.clone()}
   db.set(id,rec);objects.push(rec);par?.children.push(rec)
   if(o.isMesh){
     rec.mat=o.material=o.material.clone()
     rec.paint=rec.mat.name==='EV_Pearl'
     const m=rec.mat
     m.side=T.DoubleSide;m.forceSinglePass=true
     if(m.name.includes('Glass')){m.transparent=true;m.depthWrite=false}
     if(rec.paint)m.envMapIntensity=1.12
     rec.native={opacity:m.opacity,transparent:m.transparent,emissive:m.emissive.clone(),color:m.color.clone()}
     o.userData.pick=id
     meshes.push(rec)
   }
   for(const child of o.children)node(child,sys,rec)
 }
 for(const o of root.children)node(o,o.name,null)
 for(const id of systems)if(!db.has(id))throw Error('模型缺少 '+id)
 const cells=meshes.filter(d=>d.id.startsWith('Battery_Cell_'))
 const batch=new T.InstancedMesh(cells[0].o.geometry,cells[0].mat,cells.length)
 batch.frustumCulled=false;scene.add(batch);ray.layers.enable(1)
 function packCells(){
   batch.visible=mode!==13&&!solo&&!selection&&!cells.some(d=>d.liveMesh||d.deleted)
   batch.count=0
   for(const d of cells){
     d.o.layers.set(batch.visible?1:0)
     if(batch.visible&&d.o.visible&&d.par.o.visible&&db.get(batt).o.visible)batch.setMatrixAt(batch.count++,d.o.matrixWorld)
   }
   batch.instanceMatrix.needsUpdate=true
 }
 const mech=mechanics(db)
 const mechanicsOpts={slow:true,bump:'',open:0,rot:null}
 let measure='',hits=[],marks=[],anno=[],guides=[],flows=[],spinTime=0,dim=true,showGrid=true
 const branch=(rec,id)=>!!rec&&(rec.id===id||branch(rec.par,id))
 const pt=(o)=>new T.Box3().setFromObject(o).getCenter(V())
 const center=id=>pt(db.get(id).o)
 const viewBox=()=>{const box=new T.Box3();car.updateMatrixWorld(true);car.traverseVisible(o=>{if(o.isMesh)box.expandByObject(o)});return box}
 function frameOffset(){
   const [x,y]=framing??[0,(room.active||document.body.classList.contains('clean'))?0:H<540?.085:.055]
   perspective.setViewOffset(W,H,W*x,H*y,W,H)
   orthographic.left=-3*W/H;orthographic.right=3*W/H
   orthographic.setViewOffset(W,H,W*x,H*y,W,H)
 }
 function resize(){
   W=el.clientWidth;H=el.clientHeight
   renderer.setSize(W,H,false);canvas.style.width=W+'px';canvas.style.height=H+'px'
   frameOffset()
 }
 function follow(pose){
   // End local interpolation and drain residual pan/rotation before replacing
   // the pose. OrbitControls.lookAt would otherwise remove a Blender roll.
   transition=null;orbit.autoRotate=false
   orbit.enableDamping=false;orbit.update();orbit.enableDamping=true
   followCamera=true;camIndex=-1
   camera=pose.ortho?orthographic:perspective
   orbit.object=camera
   camera.position.fromArray(pose.eye)
   camera.quaternion.fromArray(pose.q).normalize()
   orbit.target.set(0,0,-pose.distance).applyQuaternion(camera.quaternion).add(camera.position)
   perspective.fov=pose.fov
   if(pose.ortho)orthographic.zoom=(camera.top-camera.bottom)/pose.height
   framing=pose.shift
   frameOffset()
   camera.updateMatrixWorld()
   $('ortho').classList.toggle('on',pose.ortho)
   $('orbit').classList.remove('on')
   $('cammenu').lastChild.textContent='联动镜头'
 }
 resize()
 new ResizeObserver(()=>{resize(); if(!selection&&!solo&&camIndex===0)home(true)}).observe(el)
 function to(target,direction,distance,instant=false){
    followCamera=false
    if(framing){framing=null;frameOffset()}
    const dest=target.clone().add(direction.clone().normalize().multiplyScalar(distance))
    const zoom=3/(Math.tan(Math.PI/12)*distance)
    if(instant||matchMedia('(prefers-reduced-motion: reduce)').matches){transition=null;orbit.target.copy(target);camera.position.copy(dest);if(camera===orthographic){camera.zoom=zoom;camera.updateProjectionMatrix()}orbit.update();return}
    transition={time:performance.now(),from:camera.position.clone(),to:dest,a:orbit.target.clone(),b:target,zoom,oz:camera.zoom}
 }
 function fit(box,dir,instant=false,margin=1.15){
   const c=box.getCenter(V()),size=box.getSize(V())
   const side=V().crossVectors(dir,V(0,1,0)).normalize(),up=V().crossVectors(side,dir).normalize()
   const span=v=>Math.abs(v.x)*size.x+Math.abs(v.y)*size.y+Math.abs(v.z)*size.z
   const k=Math.max(span(up)*1.36,span(side)*H/W)
   const depth=camera===orthographic?0:span(dir.clone().normalize())*.18
   to(c,dir,Math.max(k*margin/(2*Math.tan(Math.PI/12))+depth,.22),instant)
 }
 function standard(index,instant=false){
   camIndex=index
   const dir=[V(.79,.43,-1.25),V(1,0,0),V(-1,0,0),V(0,0,-1),V(0,0,1),V(0,1,.00001),V(0,-1,.00001)]
   perspective.fov=index===7?77:30;perspective.updateProjectionMatrix()
   if(index===7){
     if(camera===orthographic)projection()
     const eye=V(.058,1.165,-.372),aim=V(.65,.874,-.218)
     to(aim,eye.clone().sub(aim),eye.distanceTo(aim),instant)
   }else if(index===0)home(instant)
   else fit(solo?new T.Box3().setFromObject(db.get(solo).o):viewBox(),dir[index],instant,1.16)
   events.camera(index)
 }
 function home(instant=false){
   camIndex=0;perspective.fov=room.active?22:30;perspective.updateProjectionMatrix()
   if(room.active){
     const lens=Math.tan(Math.PI/12)/Math.tan(perspective.fov*Math.PI/360)
     room.pose((target,dir,distance)=>to(target,dir,distance*lens,instant),W,H,orbit.getAzimuthalAngle())
     return
   }
   let dir=V(.79,.43,-1.25)
   if(solo){fit(new T.Box3().setFromObject(db.get(solo).o),dir,instant);return}
   if([4,5,6,7,8,9,10,11].includes(mode)){
     dir=mode===9?V(.18,1,-.5):mode===4?V(.54,.87,-1.18):mode===10?V(.65,.46,-1.3):V(.6,.7,-1.12)
     fit(viewBox(),dir,instant,mode===10?1:1.045)
   }else{
     to(V(-.135,.685,0),dir,Math.max(H<540?7.3:6.7,11.4*H/W),instant)
   }
   events.camera(0)
 }
 function projection(){
   const prev=camera
   camera=prev===perspective?orthographic:perspective
   camera.position.copy(prev.position)
   const tangent=Math.tan(perspective.fov*Math.PI/360)
   if(camera===orthographic)camera.zoom=3/(camera.position.distanceTo(orbit.target)*tangent)
   else camera.position.sub(orbit.target).setLength(3/(prev.zoom*tangent)).add(orbit.target)
   camera.updateProjectionMatrix()
   orbit.object=camera
   if(followCamera)camera.quaternion.copy(prev.quaternion)
   else orbit.update()
   $('ortho').classList.toggle('on',camera===orthographic)
 }
 function refresh(){
   for(const rec of objects){
     const {id,o,sys,mat:m,native}=rec
     const sysActive=modeSets[mode].includes(sys)||forced.has(sys)
     o.visible=!rec.deleted&&!o.userData.omit&&!hidden.has(id)&&(solo?(branch(rec,solo)||branch(db.get(solo),id)):sysActive)
     if(!m)continue
     let alpha=levels[sys]??1
     if(!solo){
       if(mode===1)alpha*=sys===shell?.145:sys===cabin?.18:sys===frame?.34:1
       if((mode===7||mode===8)&&sys!==(mode===7?heat:hv))alpha*=mode===7?.41:.24
       if(mode===11&&sys===wheel)alpha*=.48
       if([8,11].includes(mode)&&id==='Battery_Lid')alpha*=.27
       if(mode===4&&branch(rec,'Battery_Lid')&&explode<.08)alpha*=.14
       if(mode===5&&(/Housing|Jacket|Cover|Case|Gear_Plate|Motor_Shell/.test(id)||rec.par?.o.userData.cover))alpha*=.16
       if(mode===10&&sys===shell)alpha*=.62
       if(mode===12&&sys===shell)alpha*=.32
       if(mode===12&&sys===cabin)alpha*=.25
       if(mode===3&&sys===frame)alpha*=.36
     }
     const lit=selection&&branch(rec,selection)
     if(selection&&!lit&&dim&&!solo)alpha*=.23
     const transparent=alpha<1||native.transparent
     if(m.transparent!==transparent||!!m.clippingPlanes!==(mode===13))m.needsUpdate=true
     m.opacity=alpha*native.opacity;m.transparent=transparent;m.depthWrite=!transparent
     m.clippingPlanes=mode===13?planes:null
     if(rec.paint)m.clearcoat=rec.atlas||rec.surfaceBase?0:.64
     m.color.copy(rec.paint&&room.tint&&!rec.atlas?room.tint:native.color)
     m.emissive.copy(native.emissive)
     if(lit&&selection!==solo)m.emissive.setRGB(.01,.21,.25)
     o.visible=o.visible&&alpha>0
   }
   ground.visible=!solo&&[0,1,2,3,6,9,12,13].includes(mode)
   ground.children.at(-1).visible=showGrid&&!room.active;ground.children.at(-1).position.x=0
   for(const o of ground.children.slice(0,-1))o.visible=mode!==9&&mode!==2
   for(const f of flows)f.obj.visible=!solo&&f.modes.includes(mode)
   car.updateMatrixWorld(true);packCells();updateCaps()
 }
 const linemat=new T.LineBasicMaterial({color:0x6ae9f1,depthTest:false,transparent:true,opacity:.78})
 const dots=new T.SphereGeometry(.016,12,10),dotmat=new T.MeshBasicMaterial({color:0x34f6ef,depthTest:false})
 function label(vec,text,store){
   const el=document.createElement('span');el.textContent=text;labels.append(el);store.push({vec,el})
 }
 function line(a,b,store){
   const l=new T.Line(new T.BufferGeometry().setFromPoints([a,b]),linemat)
   l.renderOrder=10;scene.add(l);store.push({line:l})
 }
 function clear(store){
   for(const h of store){h.el?.remove();if(h.line){scene.remove(h.line);if(h.line.geometry!==dots)h.line.geometry.dispose()}}
   store.length=0
 }
 // Stencil winding counters give caps only for the closed engineering parts.
 const caps=new T.Group();scene.add(caps)
 const cap=new T.Mesh(new T.PlaneGeometry(16,16),new T.MeshBasicMaterial({color:0xed9554,side:T.DoubleSide,stencilWrite:true,stencilRef:0,stencilFunc:T.NotEqualStencilFunc,stencilZPass:T.ReplaceStencilOp}))
 cap.renderOrder=4;caps.add(cap)
 const cutMats=[T.BackSide,T.FrontSide].map((side,i)=>new T.MeshBasicMaterial({colorWrite:false,depthTest:false,depthWrite:false,side,clippingPlanes:planes,stencilWrite:true,stencilFunc:T.AlwaysStencilFunc,stencilZPass:i?T.DecrementWrapStencilOp:T.IncrementWrapStencilOp}))
 const enclosed=meshes.filter(d=>[fd,rd,batt].includes(d.sys)&&/Cell_|Battery_Tray|Battery_Cooling|Gear_\d|Stator|Rotor|Magnet|Motor_Shell/.test(d.id))
 function updateCaps(){
    caps.visible=mode===13
    if(!caps.visible)return
    const n=[V(1,0,0),V(0,0,-1),V(0,1,0)][axis]
    if(inverse)n.negate()
    clip.set(n,-cut*(inverse?-1:1))
    cap.position.copy(n).multiplyScalar(-clip.constant)
    cap.quaternion.setFromUnitVectors(V(0,0,1),n)
    if(caps.children.length===1)for(const d of enclosed){
      d.caps=cutMats.map((m,i)=>{const mesh=new T.Mesh(d.o.geometry,m);mesh.matrixAutoUpdate=false;mesh.renderOrder=i+2;caps.add(mesh);return mesh})
    }
    car.updateMatrixWorld(true)
    for(const d of enclosed)for(const mesh of d.caps){mesh.geometry=d.o.geometry;mesh.matrix.copy(d.o.matrixWorld);mesh.matrixWorldNeedsUpdate=true;mesh.visible=d.o.visible&&!hidden.has(d.sys)&&!d.par?.o.userData.omit&&(!solo||branch(d,solo))}
 }
 function explosion(v){
    clear(guides);explode=v
    applyExplosion(objects,db,mode,v)
    car.updateMatrixWorld(true)
    refresh()
    if(v>.03){
      const ids=mode===10?[shell,cabin,batt,fd,rd,'Wheel_FL','Wheel_RR']:mode===4?['Battery_Lid','Battery_Module_01','Battery_Module_12','Battery_Shield']:['F_Motor_Spin','R_Motor_Spin','F_Gear_Case','R_Gear_Case']
      for(const id of ids){
        const d=db.get(id)
        if(!d?.o.visible||!d.exploded)continue
        const c=center(id);line(c,c.clone().sub(d.exploded),guides);label(c,d.zh,guides)
      }
    }
 }
 function paths(points,color,modes,sense=1,kind='drive'){
   const c=new T.CatmullRomCurve3(points.map(p=>V(...p)))
   const group=new T.Group(),material=new T.MeshBasicMaterial({color,transparent:true,opacity:.53,depthWrite:false,depthTest:false})
   const l=new T.Mesh(new T.TubeGeometry(c,54,.011,7,false),material)
   l.renderOrder=7;group.add(l)
   const bead=new T.MeshBasicMaterial({color,depthTest:false,depthWrite:false,transparent:true})
   const balls=[]
   for(let i=0;i<7;i++){const o=new T.Mesh(dots,bead);o.scale.setScalar(1.55);o.renderOrder=8;group.add(o);balls.push(o)}
   scene.add(group);flows.push({obj:group,c,balls,material,bead,modes,sense,kind,color})
 }
 let routingKey=''
 function route(p){
   const next=[p.wheelbase,p.radius,p.trackF,p.trackR,p.clearance].join('/')
   if(next===routingKey)return
   routingKey=next
   for(const f of flows){
      scene.remove(f.obj);f.obj.children[0].geometry.dispose();f.material.dispose();f.bead.dispose()
   }
   flows.length=0
   for(const k of [1,-1]){
    const x=k*p.wheelbase/2,r=p.radius,h=.35+p.clearance-.14,w=(k>0?p.trackF:p.trackR)/2
    paths([[x-.288,h+.198,.1],[x-.288,h,.1]],0x00eaff,[11,8,12],1,k>0?'front':'rear')
    paths([[x-.288,h,.1],[x-.144,h,-.128],[x,h,0]],0xffa841,[11,12],1,k>0?'front':'rear')
    for(const j of [1,-1])paths([[x,h,0],[x,h,j*.176],[x,r,j*w]],0xffa841,[11,12],1,k>0?'front':'rear')

    paths([[2.35*k,.48,-.45],[1.52*k,.45,-.52],[.7*k,.38,-.67],[0,.31,-.7]],0xffa33b,[2],1,'load')
 }
 for(const d of objects){
   const digits=d.o.userData.path
   if(!digits)continue
   const pts=Array.from({length:digits.length/3},(_,i)=>digits.slice(i*3,i*3+3))
   if(d.id.startsWith('Cool_'))paths(pts,0x37dafa,[7],1,'cool')
   if(/^AC_(Liquid|Suction|Discharge)/.test(d.id))paths(pts,0xff7740,[7],1,'refrigerant')
   if(['DC_Link_P','HV_Rear_P','HV_Front_P'].includes(d.id))paths(pts,0x00eaff,[11,8,12],1,d.id==='DC_Link_P'?'drive':d.id==='HV_Front_P'?'front':'rear')
   if(d.id==='HV_DC_Port_P')paths(pts,0x52e29a,[11,8,12],1,'charge')
   if(['DC_Link_P','HV_Rear_P'].includes(d.id))paths(pts,0x52e29a,[11,8,12],-1,'charge')
 }
 }
 function point(e){
   const b=canvas.getBoundingClientRect()
   pointer.set(2*(e.clientX-b.left)/b.width-1,1-2*(e.clientY-b.top)/b.height)
   ray.setFromCamera(pointer,camera)
   const visible=[]
   car.traverseVisible(o=>{if(o.isMesh&&o.material.opacity>.16)visible.push(o)})
   return ray.intersectObjects(visible,false).find(h=>mode!==13||clip.distanceToPoint(h.point)>=0)
 }
 let pressed,hover=0
 canvas.onpointerdown=e=>{pressed=[e.clientX,e.clientY];transition=null}
 canvas.onpointermove=e=>{
   if(room.active||e.buttons||performance.now()-hover<65)return
   hover=performance.now();const h=point(e)
   tip.textContent=h?(measure?displayCoords(h.point)+' mm':db.get(h.object.userData.pick).zh):''
   tip.style.left=Math.min(W-180,e.offsetX+16)+'px';tip.style.top=e.offsetY+18+'px'
 }
 canvas.onpointerleave=()=>tip.textContent=''
 canvas.onclick=e=>{
   if(room.active||!pressed||Math.hypot(e.clientX-pressed[0],e.clientY-pressed[1])>4)return
   const h=point(e)
   if(measure&&h){measureHit(h);return}
   events.pick(h?h.object.userData.pick:'')
 }
 canvas.ondblclick=e=>{if(room.active)return;const h=point(e); if(h&&!measure)focus(h.object.userData.pick)}
 function focus(id){
   perspective.fov=30;perspective.updateProjectionMatrix()
   if(id===fd||id===rd){
      const center=pt(db.get(id).o)
      to(center,V(.62,.64,-1.3),2.36)
      return
   }
   const o=db.get(id).o;fit(new T.Box3().setFromObject(o),camera.position.clone().sub(orbit.target).normalize(),false,1.38)
 }
 function measureHit(h){
   const max={angle:3,distance:2,coords:1,box:1}[measure]
   if(hits.length>=max){clear(marks);hits=[]}
   const p=h.point,dot=new T.Mesh(dots,dotmat)
   dot.position.copy(p);dot.renderOrder=11;scene.add(dot);marks.push({line:dot})
   if(hits.length)line(hits.at(-1),p,marks)
   hits.push(p)
   if(measure==='box'){
      const box=new T.Box3().setFromObject(h.object),helper=new T.Box3Helper(box,0x5bf2fb)
      scene.add(helper);marks.push({line:helper})
      label(box.getCenter(V()),displayCoords(box.getSize(V())).replace('，-','，').replaceAll('，',' × ')+' mm',marks)
   }else if(measure==='coords')label(p,displayCoords(p)+' mm',marks)
   else if(measure==='distance'&&hits.length===2)label(p.clone().lerp(hits[0],.5),(1000*p.distanceTo(hits[0])).toFixed(1)+' mm',marks)
   else if(measure==='angle'&&hits.length===3){
      const a=hits[0].clone().sub(hits[1]),b=p.clone().sub(hits[1])
      label(hits[1],a.length()&&b.length()?(a.angleTo(b)*180/Math.PI).toFixed(2)+'°':'端点重复',marks)
   }
 }
 function measuring(type){
   clear(marks);hits=[];measure=type
   if(type==='size'){
     for(const [a,b] of [['FL','RL'],['FL','FR'],['RL','RR']]){
       const points=[a,b].map(k=>db.get('Wheel_'+k).o.getWorldPosition(V()))
       const [p,q]=points
       if(b==='RL')q.z=p.z
       p.y=q.y=.12;line(p,q,marks);label(p.clone().lerp(q,.5),Math.round(1000*p.distanceTo(q))+' mm',marks)
     }
     measure='';standard(5)
   }
 }
 function drawCompass(){
   const t=Q().copy(camera.quaternion).invert()
   $('compass').innerHTML='<svg viewBox="0 0 80 80">'+[[V(1,0,0),'X','#ff9488'],[V(0,0,-1),'Y','#81e9c1'],[V(0,1,0),'Z','#7ac5ff']].map(([v,k,c])=>{
      v.applyQuaternion(t);const x=40+v.x*27,y=40-v.y*27
      return `<path d="M40 40 L${x} ${y}" stroke="${c}" stroke-width="1.7"/><circle cx="${x}" cy="${y}" r="8" fill="${c}"/><text x="${x}" y="${y+3.6}" text-anchor="middle" font-size="10" font-weight="bold" fill="#163041">${k}</text>`
   }).join('')+'</svg>'
 }
 const heatParts=meshes.filter(d=>[fd,rd,batt].includes(d.sys))
 let lastCompass=0,drawcalls=0,lastPosition=0
 function draw(p,s,dt,wall){
   const now=performance.now()
   orbit.maxPolarAngle=room.active&&mode===0?Math.PI*.495:Math.PI
   scene.background=room.active?room.backdrop:null
   if(transition){
     const a=transition,t=Math.min(1,(now-a.time)/540),u=t*t*(3-2*t)
     camera.position.lerpVectors(a.from,a.to,u)
     orbit.target.lerpVectors(a.a,a.b,u)
     if(camera===orthographic){camera.zoom=T.MathUtils.lerp(a.oz,a.zoom,u);camera.updateProjectionMatrix()}
     if(t===1)transition=null
   }
   if(!followCamera)orbit.update(wall)
   mech.animate(p,dt>0?(s.distance-lastPosition)/p.radius/dt:s.wheelRPM*Math.PI/30,dt,mechanicsOpts)
   lastPosition=s.distance
   if(ground.visible)for(let i=1;i<=4;i++){
     const patch=ground.children[i],wheel=db.get(patch.name).o
     patch.position.set(wheel.position.x,-.002,wheel.position.z)
     const axle=aim.set(0,0,1).applyQuaternion(wheel.quaternion)
     patch.rotation.z=Math.atan2(axle.x,axle.z)
   }
   if(mode===10)for(const c of ['FL','FR','RL','RR']){const d=db.get('Wheel_'+c);if(d.exploded)d.o.position.add(d.exploded)}
   if(mode===12)ground.children.at(-1).position.x=-(s.distance*(mechanicsOpts.slow?.008:1)%1)
   if(mode===13)updateCaps()
   if(mode===7)for(const d of heatParts){
     const module=s.modulesC&&d.sys===batt?/^Battery_(?:Module|Cell)_(\d+)/.exec(d.id):null
     const temperature=d.sys===batt?(module&&+module[1]<=s.modulesC.length?s.modulesC[+module[1]-1]:s.temp):d.id.includes('Inverter')?s.inverterTemp:s.motorTemp
     const rate=T.MathUtils.clamp((temperature+20)/120,0,1)
     d.mat.color.setHSL((1-rate)*.64,.85,.5)
   }
   spinTime+=mode===2?wall:dt
   for(const f of flows){
     if(!f.modes.includes(mode))continue
     const charging=p.mode==='charge',running=f.kind==='load'||f.kind==='refrigerant'||(f.kind==='cool'?p.pump&&p.flow>0:f.kind==='charge'?charging&&s.power<0:!charging&&(f.kind==='front'?s.frontPower!==0:f.kind==='rear'?s.rearPower!==0:s.tractionPower>0||s.regenPower>0))
     f.obj.visible=!solo&&(f.kind==='charge'?charging:!charging||f.kind==='cool'||f.kind==='refrigerant'||f.kind==='load')
     const reverse=s.regenPower>0&&[8,11,12].includes(mode)&&!charging
     f.bead.color.set(reverse?0x41ff98:f.color);f.material.color.copy(f.bead.color)
     f.balls.forEach((b,i)=>{b.visible=running;if(running) b.position.copy(f.c.getPointAt(((spinTime*(reverse?-1:1)*f.sense*(f.kind==='cool'?p.flow/35:.34)+i/f.balls.length)%1+1)%1))})
   }
   renderer.render(scene,camera)
   drawcalls=renderer.info.render.calls
   if(room.active)room.draw(camera,W,H)
   for(const store of [marks,guides,anno])for(const h of store)if(h.el){
      const a=aim.copy(h.vec).project(camera)
      h.el.hidden=a.z>1;h.el.style.left=(a.x+1)*W/2+'px';h.el.style.top=(1-a.y)*H/2+'px'
   }
   if(now-lastCompass>90){drawCompass();lastCompass=now}
 }
 function modeChange(index){
    measuring('');clear(anno);selection=solo='';hidden.clear();forced.clear();for(const k in levels)delete levels[k];explosion(0)
    mode=index
    explosion(index===10?.76:0)
    if(mode===13){axis=2;cut=0;inverse=false;refresh()}
    home()
 }
 function previewShot(index){
   // Fit against output aspect even in a portrait viewport.
   W=720;H=400
   standard(index,true)
   return shot(true,W,H)
 }
 function shot(transparent=false,width=2160,height=Math.round(width*H/W)){
   const groundOn=ground.visible,background=scene.background
   if(transparent){ground.visible=false;scene.background=null}
   else if(!room.active){const g=document.createElement('canvas');g.width=4;g.height=128;const ctx=g.getContext('2d'),grad=ctx.createLinearGradient(0,0,0,128);grad.addColorStop(0,'#405053');grad.addColorStop(1,'#1f2b2e');ctx.fillStyle=grad;ctx.fillRect(0,0,4,128);scene.background=new T.CanvasTexture(g);scene.background.colorSpace=T.SRGBColorSpace}
   const pr=renderer.getPixelRatio()
   renderer.setPixelRatio(1);renderer.setSize(width,height,false)
   if(!framing){perspective.clearViewOffset();orthographic.clearViewOffset()}
   perspective.aspect=width/height;perspective.updateProjectionMatrix()
   orthographic.left=-3*width/height;orthographic.right=3*width/height;orthographic.updateProjectionMatrix()
   renderer.render(scene,camera)
   const img=canvas.toDataURL('image/png')
   if(scene.background!==background)scene.background?.dispose()
   scene.background=background;ground.visible=groundOn
   renderer.setPixelRatio(pr);resize()
   return img
 }
 function addObject(o,sys,parentId){
   const parent=db.get(parentId)
   parent.o.add(o)
   node(o,sys,parent)
 }
 function removeObject(id){
   const d=db.get(id)
   if(!d?.livePart)return
   for(const child of [...d.children])removeObject(child.id)
   d.o.removeFromParent()
   d.par.children.splice(d.par.children.indexOf(d),1)
   d.o.geometry.dispose();d.mat.dispose()
   objects.splice(objects.indexOf(d),1)
   meshes.splice(meshes.indexOf(d),1)
   if(selection===id)selection=''
   if(solo===id)solo=''
   db.delete(id)
 }
 return {room,db,objects,root,addObject,removeObject,options:mechanicsOpts,previewShot,draw,home,standard,projection,focus,ground,measuring,shot,refresh,hidden,levels,modeChange,
    follow,get camera(){return camera},get target(){return orbit.target},get fov(){return perspective.fov},
    tourOrbit(){orbit.autoRotateSpeed=60/7},
    get calls(){return drawcalls},get index(){return mode},get chosen(){return selection},get solo(){return solo},
    set rotate(b){if(b)followCamera=false;orbit.autoRotate=b;orbit.autoRotateSpeed=room.active?.96:1.8},get rotate(){return orbit.autoRotate},
    grid(b){showGrid=b;refresh()}, dim(b){dim=b;refresh()},
    design(p){if(explode)explosion(0);mech.design(p);route(p);refresh()},
    reset(){lastPosition=0;spinTime=0;mech.reset();mechanicsOpts.rot=null},
    select(id){selection=id;refresh()},
    transmission(){
       solo=fd;selection='';hidden.clear()
       for(const id of ['F_Gear_Case','F_Motor_Case','Shaft_FL','Shaft_FR'])hidden.add(id)
       refresh()
       const center=db.get('F_Layshaft_Spin').o.getWorldPosition(V())
       to(center,V(.46,.37,-1.35),1.39)
    },
    isolate(id){solo=id;selection=id;hidden.clear();refresh();id?focus(id):home()},
    enable(id){forced.add(id);hidden.delete(id);refresh()},
    visible(id){let d=db.get(id);while(d){if(!d.o.visible)return false;d=d.par}return true},
    partShot(id){
       const old={solo,mode,selection,t:transition,pos:camera.position.clone(),target:orbit.target.clone(),zoom:camera.zoom,
                  followCamera,framing,rotation:camera.quaternion.clone()}
       solo=id;mode=0;selection='';refresh()
       const extras=[...marks,...guides].filter(a=>a.line)
       for(const a of extras)a.line.visible=false
       fit(new T.Box3().setFromObject(db.get(id).o),V(.79,.5,-1.25),true)
       const result=shot(true)
       for(const a of extras)a.line.visible=true
       solo=old.solo;mode=old.mode;selection=old.selection;transition=old.t
       followCamera=old.followCamera;framing=old.framing
       camera.position.copy(old.pos);camera.zoom=old.zoom;camera.quaternion.copy(old.rotation);orbit.target.copy(old.target)
       frameOffset();refresh()
       return result
    },
    explosion,clip(a,v,b){axis=a;cut=v;inverse=b;updateCaps()},
    showTag(id,text){clear(anno);if(id)label(center(id),text,anno)},
    get triangles(){return renderer.info.render.triangles},
    get angle(){return camIndex},get zoomed(){return camera===orthographic}
 }
}
