// Run by compare_geometry.py. Calculate reference boxes in Blender coordinates.
import {readFileSync} from 'node:fs'
import {GLTFLoader} from '../../03_Web/Source/node_modules/three/examples/jsm/loaders/GLTFLoader.js'
import {mechanics} from '../../03_Web/Source/kinematics.mjs'
import {Vector3} from '../../03_Web/Source/node_modules/three/build/three.module.js'
import {defaults} from '../../03_Web/Source/sim.mjs'
const glb=await new GLTFLoader().parseAsync(readFileSync(new URL('../../02_Models/EV_Optimized.glb',import.meta.url)).buffer,'')
const root=glb.scene.getObjectByName('EV_ROOT')
const db=new Map()
for(const group of root.children)group.traverse(o=>{
  const id=o.userData.part_id
  db.set(id,{o,id,sys:group.name,start:o.position.clone(),q:o.quaternion.clone(),scale:o.scale.clone(),base:o.geometry})
})
const mechanicsDriver=mechanics(db)
const result=[]
for(const p of [
{...defaults,layout:'single',open:0},
{...defaults,wheelbase:3.01,trackF:1.59,trackR:1.66,radius:.36,clearance:.12,modules:8,ratio:10.5,layout:'dual',capacity:65,open:.75,steering:-540,front:165,rear:240},
{...defaults,wheelbase:2.89,trackF:1.65,trackR:1.60,radius:.33,clearance:.17,modules:10,ratio:7.8,layout:'single',open:.2,steering:540},
{...defaults,layout:'single',open:0}]){
  mechanicsDriver.design(p);mechanicsDriver.animate(p,0,0,{slow:false,bump:'',rot:null,open:p.open});root.updateMatrixWorld(true)
  const bounds={}
  for(const d of db.values())if(d.o.geometry){
    const v=new Vector3(),lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity]
    const positions=d.o.geometry.attributes.position
    for(let i=0;i<positions.count;i++){
      v.fromBufferAttribute(positions,i).applyMatrix4(d.o.matrixWorld)
      for(const [j,x] of [v.x,-v.z,v.y].entries()){lo[j]=Math.min(lo[j],x);hi[j]=Math.max(hi[j],x)}
    }
    bounds[d.id]=[lo.concat(hi),Boolean(d.o.parent.userData.omit)]
  }
  result.push([p,bounds])
}
console.log(JSON.stringify(result))
