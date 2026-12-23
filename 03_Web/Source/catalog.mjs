// Run with node 03_Web/Source/catalog.mjs after exporting the optimized GLB.
import {readFileSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {defaults} from './sim.mjs'
import {getInfo} from './parts.mjs'

const asset=new URL('../../02_Models/EV_Optimized.glb',import.meta.url)
const target=new URL('../../06_Documentation/零部件清单.md',import.meta.url)
const file=readFileSync(asset)
assert.equal(file.toString('ascii',0,4),'glTF')
assert.equal(file.readUInt32LE(4),2)
assert.equal(file.toString('ascii',16,20),'JSON')
const {nodes,meshes,accessors,materials}=JSON.parse(file.subarray(20,20+file.readUInt32LE(12)))
const model=nodes.find(n=>n.name==='EV_ROOT')
const p={...defaults,layout:'single'}
const actions={
 Exterior:'调节舱门开度，检查门窗与后视镜跟随，切换外观和透明视图。',
 Body_Structure:'在白车身视图跟踪纵向载荷路径，测量门槛、车顶和底板跨度。',
 Interior:'切换驾驶员视角，观察转向盘和车门内衬随动。',
 Wheels:'调节车轮半径、前后轮距和转向角，播放滚动，显示轴距及轮距标注。',
 Battery_System:'调节上盖和模组的爆炸距离，切换模组数量和电芯排布，查看电量、功率和温度。',
 Front_Drive_Unit:'拆分电机外壳和转子，切换传动比，慢速观察齿轮与半轴。',
 Rear_Drive_Unit:'改变后电机功率，慢速观察转子、两级减速器与半轴。',
 Front_Suspension:'演示左前单轮跳动、对称跳动和侧倾，观察转向节与叉臂。',
 Rear_Suspension:'演示对称跳动和侧倾，观察轮架、后束杆和弹簧。',
 Steering_System:'调节方向盘角度，观察转向机、横拉杆和左右前轮转角。',
 Brake_System:'对比制动盘与卡钳的运动，调节踏板和再生比例，查看制动力分配。',
 Thermal_System:'查看冷却液流向，调节泵、流量、风扇和环境温度，跟踪温度曲线。',
 Electrical_System:'切换驱动、制动回收与充电工况，观察电功率符号与能量流向。'
}
const ids=new Set(),names=new Set()
const fmt=v=>v.toFixed(1).replace(/\.0$/,'')
const size=b=>[0,2,1].map(i=>fmt(1000*(b.max[i]-b.min[i]))).join(' × ')
const row=fields=>'| '+fields.map(x=>String(x).replaceAll('|','&#124;')).join(' | ')+' |'
function collect(n,parent,sys,entries){
  const id=n.extras.part_id
  assert.equal(id,n.name)
  assert.ok(!ids.has(id),'重复 ID '+id)
  ids.add(id)
  // Union exact axis-aligned glTF accessor bounds. This GLB uses translations only.
  assert.ok(!n.rotation&&!n.matrix&&!n.scale,'需要转换局部包围盒的节点 '+id)
  const primitives=meshes[n.mesh]?.primitives||[]
  const mat=materials[primitives[0]?.material]
  const d={id,sys,o:{userData:n.extras},mat}
  const info=getInfo(d,p)
  for(const field of ['english','desc','params','material','related'])assert.ok(info[field],id+' 缺少 '+field)
  assert.ok(!names.has(info.english),'重复英文名 '+info.english)
  names.add(info.english)
  const item={id,parent,zh:n.extras.zh,...info,mesh:primitives.length>0}
  assert.ok(item.zh,'缺少中文名 '+id)
  entries.push(item)
  const children=(n.children||[]).map(i=>collect(nodes[i],id,sys,entries))
  const boxes=[...primitives.map(a=>accessors[a.attributes.POSITION]),...children]
  const offset=n.translation||[0,0,0]
  const min=offset.map((x,i)=>x+Math.min(...boxes.map(box=>box.min[i])))
  const max=offset.map((x,i)=>x+Math.max(...boxes.map(box=>box.max[i])))
  assert.ok([...min,...max].every(Number.isFinite),'无效包围盒 '+id)
  item.bounds={min,max}
  return item.bounds
}
const sections=Object.entries(actions).map(([id,action])=>{
  const node=model.children.map(i=>nodes[i]).find(g=>g.name===id)
  assert.ok(node,'缺少系统 '+id)
  const parts=[]
  collect(node,model.name,id,parts)
  const first=parts[0]
  return {first,parts,action,count:parts.filter(r=>r.mesh).length}
})
assert.equal(ids.size,nodes.length-1,'结构树包含未编入清单的节点')
const total=sections.reduce((a,b)=>a+b.count,0)
const doc=[
 '# EV 01 零部件清单','',
 '按装配层级收录 '+sections.length+' 个系统、'+ids.size+' 个可查询节点，其中 '+total+' 个带有三维网格，其余 '+(ids.size-total)+' 个用于总成选取、装配或旋转定位。整车根节点 `EV_ROOT` 统一承载这些系统，不计入节点数。','',
 '在网页的结构树中定位对应中文名，可聚焦、独显或隐藏部件。表中的 ID 与 Blender、GLB 和网页共享。同名子件可通过所属系统和父级 ID 区分。','',
 '## 阅读说明','',
 '- 结构及尺寸取自 [优化模型](../02_Models/EV_Optimized.glb) 中的节点、层级和网格。尺寸为基准姿态下轴对齐包围盒的纵向长度 × 横向宽度 × 高度，单位为 mm，保留到 0.1 mm。总成包含下属零件，离散成组零件取整体跨度。斜杆包围盒不等于杆长。',
 '- 参数与原理来自 [网页部件资料](../03_Web/Source/parts.mjs)、[底盘资料](../03_Web/Source/chassisInfo.mjs) 和 [仿真模型](../03_Web/Source/sim.mjs)。各章开头列出全系统适用的参数及操作。行内列出具体部件或相邻构件的设计值。',
 '- 采用默认的 12 组单列模组、216 串电芯和两级 3 × 3 减速器。材料为概念选材，几何和工况为演示设计，不能据此推定量产尺寸、公差、结构强度、碰撞性能或认证结果。详见[数学模型与假设](数学模型与假设.md)。',
 '- 重新导出模型后，在项目目录运行 `node 03_Web/Source/catalog.mjs` 即可重新生成本清单。','',
 '## 系统索引','',
 '| 系统 | 英文名称 | ID | 节点数 | 网格节点 | 包围盒 / mm |',
 '|---|---|---|---:|---:|---|'
]
for(const {first,parts,count} of sections)doc.push(row([first.zh,first.english,first.id,parts.length,count,size(first.bounds)]))
for(const [i,{first,parts,action}] of sections.entries()){
  doc.push('','## '+(i+1)+'　'+first.zh,'',first.desc,'')
  if(first.current)doc.push(first.current.trim(),'')
  doc.push(action,'',
    '| ID | 中文名 / English | 父级 ID | 包围盒 / mm | 主要功能与工作原理 | 设计参数 | 材料 | 关联部件 |',
    '|---|---|---|---|---|---|---|---|')
  for(const d of parts){
    doc.push(row(['`'+d.id+'`',d.zh+'<br>'+d.english,'`'+d.parent+'`',size(d.bounds),d.desc,d.baseline||'见系统参数',d.material,d.related]))
  }
}
writeFileSync(target,doc.join('\n')+'\n','utf8')
console.log(target.pathname,sections.length+' systems, '+ids.size+' nodes, '+total+' mesh nodes.')
