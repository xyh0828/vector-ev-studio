import * as T from 'three'
import {surfaceBase,applySurfaces} from './surfaces.mjs'

// Local edits are applied after kinematics computes each mesh's current pose.
function transform(d,values){
 const m=new T.Matrix4().set(...values)
 if(d.livePart){
   m.decompose(d.o.position,d.o.quaternion,d.o.scale)
   d.start.copy(d.o.position);d.q.copy(d.o.quaternion);d.scale.copy(d.o.scale)
 }else{
   d.o.updateMatrix=function(){
     T.Object3D.prototype.updateMatrix.call(this)
     this.matrix.premultiply(m)
   }
 }
 d.o.updateMatrix()
}

function unpack(t,Type){
 const raw=atob(t),bytes=new Uint8Array(raw.length)
 for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i)
 return new Type(bytes.buffer)
}
function geometry(data){
 const geo=new T.BufferGeometry()
 geo.setAttribute('position',new T.BufferAttribute(unpack(data.position,Float32Array),3))
 geo.setAttribute('normal',new T.BufferAttribute(unpack(data.normal,Float32Array),3))
 geo.setIndex(new T.BufferAttribute(unpack(data.index,Uint32Array),1))
 geo.computeBoundingBox();geo.computeBoundingSphere()
 return geo
}

// The original tree uses HTML labels, so Blender object names are text only.
const safeName=s=>s.replace(/[<>"'&]/g,c=>({'<':'＜','>':'＞','"':'＂',"'":'＇','&':'＆'}[c]))

export function applyChanges(v,patch){
 const updates=new Map(patch.parts.map(p=>[p.id,p]))
 function apply(item){
   const {id,parent,zh,name}=item
   if(!updates.delete(id))return
   if(updates.has(parent))apply(updates.get(parent))
   let d=v.db.get(id)
   if(!d){
     if(!id.startsWith('Live_'))throw Error('工程版基础模型缺少节点 '+id)
     const owner=v.db.get(parent)
     if(!owner)throw Error('找不到新零件的父级 '+parent)
     const o=new T.Mesh(geometry(item.geometry),new T.MeshStandardMaterial())
     o.userData={part_id:id,zh:safeName(zh),desc:'Blender 工程新增网格，形状及表面参数取自当前工作场景。'}
     o.name=id
     v.addObject(o,owner.sys,parent)
     d=v.db.get(id)
     d.livePart=true
     d.liveGeometry=d.o.geometry
   }else if(item.geometry){
     const next=geometry(item.geometry)
     d.liveGeometry?.dispose()
     d.liveGeometry=next
     d.o.geometry=next
   }
   if(d.livePart&&d.par.id!==parent){
      d.par.children.splice(d.par.children.indexOf(d),1)
      d.par=v.db.get(parent)
      d.par.children.push(d)
      d.par.o.add(d.o)
      d.sys=d.par.sys
   }
   d.o.userData.liveName=name
   d.zh=safeName(zh)
   d.deleted=item.hidden===true
   if(item.transform)transform(d,item.transform)
   const m=item.material
   if(m&&d.mat)surfaceBase(d,m)
   if(id.startsWith('Battery_Cell_')&&(item.geometry||m))d.liveMesh=true
 }
 for(const p of patch.parts)apply(p)
 const removed=new Set(patch.removed)
 if(patch.full){
    const present=new Set(patch.parts.map(p=>p.id))
    for(const [id,d] of v.db)if(d.livePart&&!present.has(id))removed.add(id)
 }
 for(const id of removed){
    const rec=v.db.get(id)
    if(!rec)continue
    if(rec.livePart)v.removeObject(id)
    else rec.deleted=true
 }
 applySurfaces(v,patch,geometry,unpack)
 v.refresh()
}
