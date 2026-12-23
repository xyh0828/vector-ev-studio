import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {defaults,create,step,motor,spec,steer,compare,currentForPower} from '../../03_Web/Source/sim.mjs'
import {cycles,parseCSV,runCycle} from '../../03_Web/Source/cycles.mjs'

const config=options=>({...defaults,...options})
const near=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<=tol,'实际 '+a+'，期望 '+b+'，允许绝对误差 '+tol)
function run(options,duration,v0) {
  const p=config(options)
  const s=create(p)
  if(v0!==undefined) s.speed=v0
  return step(s,p,duration)
}

test('72 km/h 直行，基于独立换算核对轮速、转速与机械功率',()=>{
  const s=run({target:72},2)
  near(s.speed/3.6,20)
  near(s.wheelRPM*Math.PI/30,57.14285714285714)
  near(s.wheelRPM,545.674090600784)
  near(s.rpm,4911.066815407055)
  near(s.distance,40)
  near(s.frontPower+s.rearPower,s.torque*s.rpm*Math.PI/30000)
  near(s.frontTorque*.6,s.rearTorque*.4)
  near(s.power,s.current*s.voltage/1000)
})
test('恒转矩与恒功率范围、最高转速和附着力约束',()=>{
  assert.deepEqual(motor(defaults,0),{front:300,rear:420,torque:720,power:0})
  near(motor(defaults,13000).power,370)
  near(motor(defaults,18000).power,370)
  near(motor(defaults,18001).power,0)
  const s=run({mode:'drive',ratio:10.5,throttle:100,split:42,radius:.33},1)
  assert.ok(s.driveForce<=.85*2100*9.81)
  assert.match(s.limit,/附着/)
  const high=run({mode:'drive',ratio:10.5,throttle:100,split:42,radius:.33},90)
  assert.ok(high.rpm<=18000)
})
test('长下坡超速保护同时适用于全油门与滑行，满电时由摩擦制动补偿',()=>{
  const base={mode:'drive',ratio:10.5,radius:.33,grade:-20,regen:100}
  for(const throttle of [0,100]){
    const s=run({...base,throttle},120)
    near(s.rpm,18000)
    near(s.driveForce,0)
    near(s.acc,0)
    near(s.brakeForce+s.rolling+s.slope+s.air,0)
    assert.ok(s.regenForce>0)
    assert.match(s.limit,/转速/)
  }
  const maxSpeed=.33*18000*Math.PI/30/10.5*3.6
  const full=run({...base,soc:100},.05,maxSpeed)
  near(full.rpm,18000)
  near(full.regenPower,0)
  assert.ok(full.frictionForce>0)
})
test('平路匀速力平衡，滑行减速，坡度按 tanθ 换算',()=>{
  const flat=run({},3)
  near(flat.acc,0)
  near(flat.air+flat.rolling+flat.slope,flat.driveForce-flat.brakeForce)
  const up=run({grade:20},3)
  near(up.slope,2100*9.81*Math.sin(Math.atan(.2)))
  assert.ok(up.power>flat.power)
  const coast=run({mode:'drive',throttle:0},2,60)
  assert.ok(coast.acc<0 && coast.speed<60 && coast.speed>0)
  const stopped=run({mode:'drive',throttle:0},60,0)
  near(stopped.speed,0)
  near(stopped.rolling,0)
  near(stopped.brakeForce,0)
  assert.ok(run({mode:'drive',throttle:0,grade:-15},1,0).speed>0)
  assert.match(run({mode:'drive',throttle:1},1,0).limit,/起步/)
})
test('加速与制动的轮端功、回收上限、停车处理',()=>{
  const p=config({mode:'drive',throttle:100,regen:100})
  const s=create(p)
  const kinetic=s=>.5*1.04*2100*(s.speed/3.6)**2
  for(let i=0;i<160;i++){
    const start=kinetic(s), d=s.distance
    step(s,p,.05)
    near(kinetic(s)-start,(s.driveForce-s.air-s.rolling-s.slope)*(s.distance-d),1e-7)
    assert.ok(s.current>0 && s.power>0 && s.frontPower<=p.front+1e-9 && s.rearPower<=p.rear+1e-9)
  }
  assert.ok(s.soc<p.soc && s.energy<create(p).energy)
  const available=kinetic(s)/3.6e6
  p.brake=80
  p.throttle=0
  for(let i=0;i<140;i++){
    const old=kinetic(s)
    step(s,p,.05)
    assert.ok(s.regenPower*.05*1000<=old-kinetic(s)+1e-7)
    near(s.brakeForce,s.regenForce+s.frictionForce)
  }
  assert.ok(s.recovered>0 && s.recovered<available)
  near(s.speed,0)
  near(s.rpm,0)
})
test('再生制动和低温、满电状态限充，电池化学能与端功率分开核对',()=>{
  const roll=run({grade:-12},60)
  assert.ok(roll.power<0 && roll.soc>80 && roll.recovered>0)
  assert.ok(roll.recovered<2100*9.81*Math.sin(Math.atan(.12))*roll.distance/3.6e6)
  const full=run({soc:100,grade:-12},.05)
  near(full.regenPower,0)
  assert.ok(full.frictionForce>0 && full.soc<=100)
  const charged=run({mode:'charge',soc:100},60)
  near(charged.charged,0)
  near(charged.soc,100)
  const cold=run({mode:'charge',ambient:-12},120)
  near(cold.charged,0)
  assert.match(cold.limit,/低温/)
  const s=run({mode:'charge',soc:40},600)
  near(s.charged,20)
  assert.ok(s.temp>25 && s.soc>40 && s.energy-run({soc:40},0).energy<s.charged)
})
test('SOC 用尽的安秒边界，包含极小剩余电量与驱动功率受限状态',()=>{
  for(const soc of [0,1e-11,1e-9,.000038599999999999996,.0001]) {
    const s=run({soc},1)
    near(s.soc,0,0)
    near(s.power,0)
    assert.match(s.limit,/电池/)
    assert.ok(s.speed<60)
  }
  const weak=run({mode:'drive',soc:2,modules:8,capacity:48,throttle:100},.05,160)
  assert.match(weak.limit,/电池放电/)
  near(weak.current,4.8*spec(config({modules:8,capacity:48})).ah)
})
test('温度与环境平衡，无热源时冷却按温差方向',()=>{
  const p=config({mode:'charge',charge:0})
  const s=create(p)
  step(s,p,20)
  near(s.temp,p.ambient)
  near(s.generated,0)
  near(s.removed,0)
  s.temp=40
  s.motorTemp=50
  s.inverterTemp=20
  step(s,p,60)
  assert.ok(s.temp>25&&s.temp<40&&s.motorTemp<50&&s.inverterTemp>20)
})
test('几何转向、模组串联、电芯容量、对比边界',()=>{
  const reference=JSON.parse(readFileSync(new URL('../Parameters/defaults.json',import.meta.url),'utf8'))
  assert.deepEqual(reference,{...defaults,layout:'single'})
  const p=config({steering:350}), l=steer(p),r=steer({...p,steering:-350})
  near(l.left,-r.right)
  near(l.right,-r.left)
  assert.ok(l.left>l.right)
  near(p.wheelbase/Math.tan(l.right)-p.wheelbase/Math.tan(l.left),p.trackF)
  assert.equal(steer(defaults).radius,Infinity)
  const q=spec(p)
  near(q.voltage,799.2)
  near(q.ah,135)
  near(q.nominal,107.892)
  assert.equal(q.cells,216)
  near(spec({...p,modules:10,capacity:100*10/12}).ah,135)
  const m=compare(p)
  assert.equal(m.mass,2100)
  assert.ok(m.grade>0&&m.grade<85&&m.power===370&&m.accel>0&&m.range>0&&m.temp>25)
  assert.ok(compare({...p,load:500}).accel>m.accel)
})
test('无效参数和超出物理解的功率必须报错',()=>{
  assert.throws(()=>currentForPower(200,200,.5),/极限/)
  assert.throws(()=>create(config({radius:0})),/radius/)
  assert.throws(()=>create(config({modules:7})),/模组/)
  assert.throws(()=>run({},-1),/时间步长/)
  assert.throws(()=>run({mode:'unknown'},1),/模式/)
  assert.throws(()=>run({soc:101},1),/SOC/)
})
test('标准工况两份 CSV 和离线内嵌数据相同，核对每段速度和及总里程',()=>{
  for(const [name,points,distance,bounds,sums] of [
    ['WLTC',cycles.WLTC,23266.2777777778,[0,589,1022,1477,1800],[11140.3,17121.2,25782.2,29714.9]],
    ['CLTC',cycles.CLTC,14479.75,[0,674,1367,1800],[8825.7,21259.6,22041.8]]]){
    const csv=readFileSync(new URL('../Parameters/'+name+'.csv',import.meta.url),'utf8')
    assert.deepEqual(parseCSV(csv),points)
    for(let i=0;i<sums.length;i++) near(points.slice(bounds[i],bounds[i+1]+1).reduce((n,pt)=>n+pt[1],0),sums[i])
    const result=runCycle(defaults,points)
    near(result.duration,1800)
    near(result.distance,distance)
    near(result.maxTrackingError,0)
    assert.equal(result.history.length,1801)
    assert.equal(result.feasible,true)
    assert.ok(result.used>result.recovered && result.recovered>0 && result.last.soc<80)
    assert.ok(result.peakPower>0 && result.maxTemp>25)
    assert.ok(runCycle(config({regen:0}),points).consumption>result.consumption)
  }
})
test('导入工况验证单位、时间、车速与不可达目标',()=>{
  const initial=runCycle(defaults,[[0,100],[10,0]])
  near(initial.peakPower,initial.history[0].power)
  const rows=parseCSV('\uFEFF时间(s),车速(km/h)\r\n0,0\r\n1,150\r\n2,0')
  const result=runCycle(defaults,rows)
  assert.equal(result.feasible,false)
  assert.ok(result.history[1].speed<150)
  assert.throws(()=>parseCSV('t,v\n0,10\n1,'),/两列/)
  assert.throws(()=>parseCSV('0,0\n1,3\n1,5'),/严格递增/)
  assert.throws(()=>parseCSV('1,0\n2,10'),/首个/)
  assert.throws(()=>parseCSV('0,0\n1,-40'),/车速/)
  assert.throws(()=>parseCSV('0,0\n1,NaN'),/车速/)
  assert.throws(()=>parseCSV('0,0\n1,220'),/车速/)
})
