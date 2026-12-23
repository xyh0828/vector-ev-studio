// Local geometry worker. Use the same independently-tested mechanics as the offline browser.
import {readFileSync} from 'node:fs'
import {createInterface} from 'node:readline'
import {GLTFLoader} from '../../03_Web/Source/node_modules/three/examples/jsm/loaders/GLTFLoader.js'
import {mechanics} from '../../03_Web/Source/kinematics.mjs'
import {defaults} from '../../03_Web/Source/sim.mjs'

const source=readFileSync(new URL('../../02_Models/EV_Optimized.glb',import.meta.url))
const glb=await new GLTFLoader().parseAsync(source.buffer.slice(source.byteOffset,source.byteOffset+source.byteLength),'')
const db=new Map()
for(const group of glb.scene.getObjectByName('EV_ROOT').children)group.traverse(o=>{
  const id=o.userData.part_id
  db.set(id,{o,id,sys:group.name,start:o.position.clone(),q:o.quaternion.clone(),scale:o.scale.clone(),base:o.geometry})
})
const controls=mechanics(db)
const original={...defaults,layout:'single',open:0}
const xyz=v=>[v.x,-v.z,v.y]
const quat=q=>[q.w,q.x,-q.z,q.y]
const xyzAt=(arr,i)=>[arr[i],-arr[i+2],arr[i+1]]
const equal=(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i])
const deforms=d=>d.source||/^(Strut_|Bushings_)/.test(d.id)
const rebuild=id=>/^(F_Gear_[12]$|R_Gear_[12]$|Tabs_|Bus_|Vent_|Battery_Bridges$|Pack_NTC$)/.test(id)

// Extract only parameter-driven channels. Ignore all other hand-edited parts.
function snapshot(p){
  controls.design(p)
  controls.animate(p,0,0,{slow:false,bump:'',rot:null,open:p.open})
  const result=new Map()
  for(const d of db.values()){
    const {o,id}=d
    const flexible=deforms(d)
    const row={pos:xyz(o.position),rot:quat(o.quaternion),scale:[o.scale.x,o.scale.z,o.scale.y]}
    if(flexible)row.vertices=o.geometry.attributes.position.array.slice()
    if(rebuild(id))row.shape=o.geometry
    if(o.userData.path)row.path=o.userData.path.slice()
    if(o.userData.moduleIndex!=null)row.omit=o.userData.omit
    result.set(id,row)
  }
  return result
}
const reference=snapshot(original)

// Collapse split GLB normals into the original position topology. Rebuild only variable
// meshes such as involute gears and terminal strips, never the rest of the vehicle.
function shape(g){
  const coords=g.attributes.position.array, table=new Map(),points=[],faces=[],remap=[]
  for(let i=0;i<coords.length;i+=3){
    const v=xyzAt(coords,i),k=v.join(',')
    if(!table.has(k)){table.set(k,points.length);points.push(v)}
    remap.push(table.get(k))
  }
  const ids=g.index?.array ?? remap.map((_,i)=>i)
  for(let i=0;i<ids.length;i+=3)faces.push([remap[ids[i]],remap[ids[i+1]],remap[ids[i+2]]])
  return {points,faces}
}
function delta(before,after){
  const changes={},shapes={}
  for(const [id,to] of after){
    const d=db.get(id),from=before.get(id),rest=reference.get(id)
    const row={}
    if(!equal(from.pos,to.pos)){
      const native=xyz(d.start)
      row.pos=to.pos.map((x,i)=>x===from.pos[i]?null:x===rest.pos[i]?native[i]:x)
    }
    if(!equal(from.rot,to.rot))row.rot=to.rot
    if(!equal(from.scale,to.scale))row.scale=to.scale.map((x,i)=>x!==from.scale[i]?x:null)
    if(to.path&&!equal(from.path,to.path))row.path=to.path
    if(from.omit!==to.omit)row.omit=to.omit
    if(to.shape!==from.shape){
      if(to.shape===rest.shape)row.mesh=null
      else{
        row.mesh=to.shape.id
        shapes[row.mesh]??=shape(to.shape)
      }
    }
    // kinematics.mjs aligns linkage meshes with their local axle. Bake that alignment
    // in a mesh copy while the link is articulated; restore the exact original on reset.
    if(d.o.userData.inner){
      const active=v=>!equal(v.rot,rest.rot)||!equal(v.scale,rest.scale)
      if(active(from)!==active(to)){
        row.align=active(to)?rest.rot:null
        row.rot=active(to)?to.rot:quat(d.q)
        row.scale=active(to)?to.scale:[d.scale.x,d.scale.z,d.scale.y]
      }
    }
    if(to.vertices&&!equal(from.vertices,to.vertices)){
      if(equal(to.vertices,rest.vertices))row.deform=null
      else{
        const src=d.base.attributes.position.array, points=new Map()
        for(let i=0;i<src.length;i+=3){
          const v=xyzAt(src,i),w=xyzAt(to.vertices,i)
          if(!equal(v,w))points.set(v.join(','),[v,w])
        }
        row.deform=[...points.values()]
      }
    }
    if(Object.keys(row).length)changes[id]=row
  }
  return {changes,shapes}
}
function key(p){return [p.modules,p.layout,p.ratio,p.wheelbase,p.radius,p.trackF,p.trackR,p.clearance,p.steering,p.open].join('/')}
let state=reference,last=key(original)
console.log(JSON.stringify({ready:db.size}))
for await(const line of createInterface({input:process.stdin})){
  try{
    const [prev,next]=JSON.parse(line)
    if(key(prev)!==last)state=snapshot(prev)
    const target=snapshot(next)
    console.log(JSON.stringify(delta(state,target)))
    state=target;last=key(next)
  }catch(e){
    last=''
    console.log(JSON.stringify({error:e.stack}))
  }
}
