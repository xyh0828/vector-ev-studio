import * as T from 'three'
import {$,icon} from './ui.mjs'

// Soft contact shadows. The four contact patches use the actual wheel transforms.
export function studioFloor(){
 const floor=new T.Group()
 function layer(w,h,build){
   const canvas=document.createElement('canvas')
   canvas.width=512;canvas.height=256
   const ctx=canvas.getContext('2d')
   build(ctx)
   const map=new T.CanvasTexture(canvas)
   map.colorSpace=T.SRGBColorSpace
   const m=new T.MeshBasicMaterial({map,transparent:true,depthWrite:false,toneMapped:false})
   const mesh=new T.Mesh(new T.PlaneGeometry(w,h),m)
   mesh.rotation.x=-Math.PI/2
   mesh.position.y=-.003
   floor.add(mesh)
   return mesh
 }
 layer(7.2,3.8,ctx=>{
   for(const [x,y,w,h,r,opacity] of [[58,56,396,144,31,.46],[89,70,334,116,13,.69],[111,86,290,84,10,.83]]){
     ctx.fillStyle=`rgba(3,10,18,${opacity})`
     ctx.filter=`blur(${r}px)`
     ctx.beginPath();ctx.roundRect(x,y,w,h,32);ctx.fill()
   }
   ctx.filter='none';ctx.globalCompositeOperation='destination-in'
   for(const [w,h] of [[512,0],[0,256]]){
     const edge=ctx.createLinearGradient(0,0,w,h)
     edge.addColorStop(0,'transparent');edge.addColorStop(.14,'#000');edge.addColorStop(.86,'#000');edge.addColorStop(1,'transparent')
     ctx.fillStyle=edge;ctx.fillRect(0,0,512,256)
   }
 })
 const patch=layer(.92,.57,ctx=>{
   ctx.scale(2,1)
   const g=ctx.createRadialGradient(128,128,15,128,128,128)
   g.addColorStop(0,'#02060aff');g.addColorStop(.26,'#030710e9');g.addColorStop(.54,'#040b1495');g.addColorStop(1,'#040b1400')
   ctx.fillStyle=g;ctx.fillRect(0,0,256,256)
 })
 for(const corner of ['FL','FR','RL','RR']){
   const m=corner==='FL'?patch:patch.clone()
   m.name='Wheel_'+corner
   if(m!==patch)floor.add(m)
 }
 const grid=new T.GridHelper(26,52,0x92b0cc,0x98aec4)
 grid.material.transparent=true;grid.material.opacity=.087;grid.material.depthWrite=false;grid.position.y=-.013
 floor.add(grid)
 return floor
}

export function studio(scene,renderer){
 const sky=new T.Scene(),wall=new T.PlaneGeometry(1,1)
 sky.background=new T.Color(.195,.212,.225)
 // Softboxes and flags at different elevations define the reflection on curved panels.
 for(const [x,y,z,w,h,i] of [[0,6,2,14,3,5.5],[1,5,-4,12,1.65,3.8],[0,2,-6,14,.69,6.4],[0,.41,-6,13,1,.045],[-3,-2,-6,18,2.1,1.2],[6,3,-.5,4,3.8,3],[6,.1,2,2.6,4.3,.055],[-6,2,-1,4,4,2.6],[0,-6,0,34,32,.055],[0,.2,5,13,1,.07],[0,2,5,13,1.65,3.3]]){
  const panel=new T.Mesh(wall,new T.MeshBasicMaterial({color:new T.Color(i*.988,i*.997,i)}))
  panel.position.set(x,y,z);panel.scale.set(w,h,1);panel.lookAt(0,0,0);sky.add(panel)
 }
 const pm=new T.PMREMGenerator(renderer)
 scene.environment=pm.fromScene(sky,.025).texture
 pm.dispose();wall.dispose();sky.children.forEach(o=>o.material.dispose())
 scene.environmentIntensity=.85
 scene.add(new T.HemisphereLight(0xf5f8ff,0x6b6966,.87))
 for(const [x,y,z,k] of [[4,6,-4,1.65],[-3,3,4,1.9],[-4,1,-3,.62]]){
   const l=new T.DirectionalLight(0xfafaff,k);l.position.set(x,y,z);scene.add(l)
 }
}

function backdrop(){
 const canvas=document.createElement('canvas')
 canvas.width=1536;canvas.height=960
 const ctx=canvas.getContext('2d')
 const grad=ctx.createLinearGradient(0,0,0,960)
 for(const [offset,color] of [[0,'#f4f5f3'],[.21,'#eaeeec'],[.41,'#d4dbdc'],[.52,'#bec8c9'],[.64,'#d1d7d6'],[.89,'#eef0ed'],[1,'#f4f5f3']])grad.addColorStop(offset,color)
 ctx.fillStyle=grad;ctx.fillRect(0,0,1536,960)
 const shade=ctx.createRadialGradient(605,375,8,605,375,1020)
 shade.addColorStop(0,'#ffffffba');shade.addColorStop(.57,'#ffffff16');shade.addColorStop(1,'#34444114')
 ctx.fillStyle=shade;ctx.fillRect(0,0,1536,960)
 const texture=new T.CanvasTexture(canvas)
 texture.colorSpace=T.SRGBColorSpace
 return texture
}

const colors=[['岩青银',null,'#84978f'],['深海蓝',0x13396b,'#214478'],['珊瑚红',0xaa1020,'#ad1724'],['松石绿',0x0f4946,'#1e5654'],['钛灰',0x363c43,'#3e4650'],['月白',0xf3f2ec,'#f2efe8']]
const views=[
 ['整车','双电机四驱 · 纯电轿车','car',0],
 ['动力电池','底置式动力电池包','battery',4,'Battery_Tray'],
 ['前电驱','前桥电驱动总成','cog',5,'F_Rotor'],
 ['后电驱','后桥电驱动总成','cog',5,'R_Rotor']
]
function readings(p,index){
 if(!index)return [['电机峰值合计',p.front+p.rear,'kW'],['可用容量',p.capacity,'kWh'],['轴距',Math.round(p.wheelbase*1000),'mm']]
 if(index===1)return [['可用容量',p.capacity,'kWh'],['串联模组',p.modules,'组'],['电芯总数',p.modules*18,'节']]
 return [['电机峰值',index===2?p.front:p.rear,'kW'],['峰值转矩',index===2?300:420,'N·m'],['减速比',p.ratio,'∶ 1']]
}

export function installShowroom(v,params){
 const room=v.room,layer=document.createElement('div')
 layer.id='showPanel'
 layer.innerHTML=`<div class="sr-heading"><div><strong id="sr-title"></strong><span id="sr-series"></span></div><div id="sr-spec"></div></div>
 <div id="sr-points">${views.slice(1).map(([name],i)=>`<button data-spot="${i+1}" aria-label="查看${name}"><i></i><span>${name}</span></button>`).join('')}</div>
 <div class="sr-base">
   <div class="sr-details">
     <div id="sr-colors"><div id="sr-finish"></div><div>${colors.map(([name,,color],i)=>`<button aria-label="${name}" title="${name}" style="--paint:${color}" data-paint="${i}"></button>`).join('')}</div></div>
     <button id="sr-return">${icon('prev')} 返回整车</button>
   </div>
   <div id="sr-views">${views.map(([title],i)=>`<button data-room="${i}"><span class="sr-n">0${i+1}</span>${title}</button>`).join('')}</div>
   <div class="sr-controls"><button id="sr-go" hidden>${icon('box')} 进入工程</button><button id="sr-orbit" aria-label="环绕展示">${icon('orbit')}<span>环绕</span></button><button id="sr-home" title="恢复视角" aria-label="恢复视角">${icon('home')}</button></div>
 </div>`
 $('stage').append(layer)
 const points=Array.from(layer.querySelectorAll('[data-spot]')).map(button=>{
   const obj=v.db.get(views[+button.dataset.spot][4]).o
   return {button,obj,point:new T.Vector3()}
 })
 let index=0,finish=0,summary=''
 function updateInfo(){
   const p=params()
   const key=[index,p.front,p.rear,p.capacity,p.wheelbase,p.ratio,p.modules].join('/')
   if(key===summary)return
   summary=key
   for(const {button} of points){
     const i=+button.dataset.spot
     const [,value,unit]=readings(p,i)[0]
     button.querySelector('span').textContent=`${views[i][0]} · ${value} ${unit}`
   }
   $('sr-spec').innerHTML=readings(p,index).map(([title,value,unit])=>`<div><small>${title}</small><b>${value}</b><span>${unit}</span></div>`).join('')
 }
 room.draw=(camera,w,h)=>{
   updateInfo()
   if($('sr-orbit').ariaPressed!==String(v.rotate))$('sr-orbit').ariaPressed=String(v.rotate)
   if(index)return
   // These are intentionally through-body markers. Where they coincide,
   // leave the closer one operable and keep all three in the bottom selector.
   for(const d of points){
      const pos=d.obj.getWorldPosition(d.point).project(camera)
      d.x=(pos.x+1)*w/2;d.y=(1-pos.y)*h/2
   }
   points.sort((a,b)=>a.point.z-b.point.z)
   for(const [i,d] of points.entries()){
      const {x,y,button,point}=d
      const overlap=points.some((b,j)=>j<i&&!b.button.hidden&&Math.hypot(x-b.x,y-b.y)<38)
      button.hidden=overlap||point.z>1||point.z< -1||x<20||x>w-20||y<75||y>h-76
      if(!button.hidden)button.style.transform=`translate(${x}px,${y}px)`
   }
 }
 room.pose=(to,w,h,angle)=>{
   const V=(...args)=>new T.Vector3(...args)
   const spinning=v.rotate
   function frame(target,dir,min,span){
     if(spinning)dir.set(Math.sin(angle),index===0?.15:dir.y/Math.hypot(dir.x,dir.z),Math.cos(angle))
     to(target,dir,Math.max(min,span*h/w))
   }
   if(index===0){
     const portrait=w<h
     frame(V(spinning||portrait?0:.092,.61,0),portrait?V(1.35,.65,-1.05):V(1.025,.286,-1.375),h<460?7.95:spinning?7.25:6.26,portrait&&!spinning?9.21:11.64)
   }
   else if(index===1)frame(V(0,params().clearance+.08,0),V(.74,1.1,-1.36),spinning?5.15:4.7,6.45)
   else {
     const part=v.db.get(index===2?'F_Gear_2':'R_Gear_2').o
     const target=new T.Box3().setFromObject(part).getCenter(V())
     target.y+=.09
     frame(target,V(.61,.56,-1.35),spinning?3.28:2.65,4.25)
   }
 }
 function paint(i){
   finish=i
   room.tint=i?new T.Color(colors[i][1]):null
   $('sr-finish').textContent='车漆　'+colors[i][0]
   for(const el of layer.querySelectorAll('[data-paint]'))el.setAttribute('aria-pressed',+el.dataset.paint===i)
   v.refresh()
 }
 function show(next){
   room.part=views[next][4]
   $('sr-go').hidden=!next
   index=next
   v.rotate=false
   if(v.zoomed)v.projection()
   const [name,caption,,mode]=views[index]
   $('sr-series').textContent=index?'EV 01  /  '+caption:caption
   $('sr-title').textContent=index?name:'EV 01'
   $('sr-colors').hidden=$('sr-points').hidden=index!==0
   $('sr-return').hidden=index===0
   for(const el of layer.querySelectorAll('[data-room]'))el.setAttribute('aria-pressed',+el.dataset.room===index)
   v.modeChange(mode)
   if(index===2||index===3){
     v.hidden.add(index===2?'Rear_Drive_Unit':'Front_Drive_Unit')
     v.refresh()
   }
   updateInfo()
 }
 for(const el of layer.querySelectorAll('[data-room]'))el.onclick=()=>show(+el.dataset.room)
 for(const el of layer.querySelectorAll('[data-paint]'))el.onclick=()=>paint(+el.dataset.paint)
 for(const {button} of points)button.onclick=()=>show(+button.dataset.spot)
 $('sr-return').onclick=()=>show(0)
 $('sr-home').onclick=()=>{v.rotate=false;v.home()}
 $('sr-orbit').onclick=()=>{v.rotate=!v.rotate;if(v.rotate)v.home()}
 return active=>{
   if(room.active===active)return
   document.body.classList.toggle('showroom',active)
   room.active=active
   if(active){
      room.backdrop??=backdrop()
      show(0);paint(finish)
   }else{
      v.rotate=false
      room.tint=null
   }
 }
}
