import * as T from 'three'

function notify(detail){
 window.dispatchEvent(new CustomEvent('ev-surfaces',{detail}))
}

export function surfaceBase(d,m){
 const mat=d.mat
 mat.name=m.name
 d.surfaceBase={...m}
 if(d.atlas)return
 d.native.color.setRGB(...m.rgb)
 d.native.opacity=m.opacity
 d.native.transparent=m.opacity<1
 mat.metalness=m.metalness
 mat.roughness=m.roughness
 mat.needsUpdate=true
}

function detach(v){
 if(!v.atlas)return
 for(const d of v.atlas.parts){
   const mat=d.mat
   d.atlas=null
   mat.map=mat.metalnessMap=mat.roughnessMap=mat.normalMap=mat.emissiveMap=null
   d.native.emissive.copy(d.savedLight)
   mat.emissiveIntensity=1
   surfaceBase(d,d.surfaceBase)
 }
 for(const tex of Object.values(v.atlas.maps))tex.dispose()
 v.atlas=null
}

async function textures(data){
 const loader=new T.TextureLoader(),maps={}
 const loaded=await Promise.allSettled(Object.entries(data).map(async ([key,value])=>{
   const tex=await loader.loadAsync('data:image/png;base64,'+value)
   tex.colorSpace=['color','emissive'].includes(key)?T.SRGBColorSpace:T.NoColorSpace
   tex.anisotropy=4
   maps[key]=tex
 }))
 if(loaded.some(s=>s.status==='rejected')){
   for(const t of Object.values(maps))t.dispose()
   throw Error('无法解码 Blender 材质图集')
 }
 return maps
}

export async function applySurfaces(v,patch,geometry,unpack){
 const event=patch.surface
 if(!event)return
 const batch=patch.atlases?.[0]
 v.requestedAtlas=batch?.id
 if(!batch){
   if(event.status==='clear')detach(v)
   notify(event)
   return
 }
 const {id,uvs}=batch
 let maps,parts=[]
 try{
   if(v.atlas?.id===id && v.atlas.parts.every(d=>d.o.geometry.getAttribute('uv')))return
   maps=await textures(batch.maps)
   if(v.requestedAtlas!==id){
     for(const t of Object.values(maps))t.dispose()
     return
   }
   for(const [key,uv] of Object.entries(uvs)){
     const d=v.db.get(key)
     if(!d?.mat)throw Error('烘焙零件不存在 '+key)
     const g=geometry(batch.geometry[key])
     const attr=new T.BufferAttribute(unpack(uv,Float32Array),2)
     if(g.getAttribute('position').count!==attr.count)throw Error('贴图 UV 长度异常 '+key)
     g.setAttribute('uv',attr)
     parts.push({d,g})
   }
 }catch(e){
   if(maps)for(const t of Object.values(maps))t.dispose()
   for(const {g} of parts)g.dispose()
   notify({status:'error',message:e.message,count:0})
   return
 }
 detach(v)
 for(const {d,g} of parts){
   d.liveGeometry?.dispose()
   d.o.geometry=d.liveGeometry=g
   d.liveMesh=true
   const mat=d.mat
   d.surfaceBase??={name:mat.name,rgb:d.native.color.toArray(),roughness:mat.roughness,
                    metalness:mat.metalness,opacity:d.native.opacity}
   d.savedLight=d.native.emissive.clone()
   d.atlas=id
   d.native.color.setRGB(1,1,1)
   d.native.opacity=1
   d.native.transparent=batch.transparent
   mat.map=maps.color
   mat.metalnessMap=mat.roughnessMap=maps.pbr
   mat.metalness=mat.roughness=1
   mat.normalMap=maps.normal??null
   mat.emissiveMap=maps.emissive??null
   d.native.emissive.set(maps.emissive?0xffffff:0)
   mat.emissiveIntensity=batch.intensity??1
   mat.needsUpdate=true
 }
 v.atlas={id,maps,parts:parts.map(p=>p.d)}
 v.refresh()
 notify(event)
}
