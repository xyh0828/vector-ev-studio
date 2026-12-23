import test from 'node:test'
import assert from 'node:assert/strict'
import {create,step,defaults,motor,spec} from '../../03_Web/Source/sim.mjs'
import {driveLoss,driveLossAt} from '../../03_Web/Source/motor-map.mjs'
import {cycles,runCycle} from '../../03_Web/Source/cycles.mjs'

const config=opts=>({...defaults,driveModel:'map',strategy:'optimal',...opts})
const close=(a,b,tol=1e-9)=>assert.ok(Math.abs(a-b)<=tol,'实际 '+a+'，期望 '+b+'，绝对误差上限 '+tol)
function sample(options,initialSpeed) {
  const p=config(options),s=create(p)
  if (initialSpeed!==undefined) s.speed=initialSpeed
  return step(s,p,.05)
}

test('固定效率保留原基线，图外工况、未知配置明确报错',()=>{
  const p={...defaults,driveModel:'fixed',strategy:'fixed'}
  const a=step(create(defaults),defaults,5), b=step(create(p),p,5)
  assert.deepEqual(a,b)
  close(a.tractionPower,a.driveForce*60/3600/(.965*.945*.978))
  close(a.balanceKWh,0)
  assert.throws(()=>sample({driveModel:'typo'}),/电驱模型/)
  assert.throws(()=>sample({strategy:'typo'}),/分配策略/)
  assert.throws(()=>driveLossAt(18001,0,150),RangeError)
  assert.throws(()=>driveLossAt(0,-1.001,150),RangeError)
  assert.throws(()=>driveLoss(12000,300,300,150),RangeError)
})

test('正反向图谱均按轴核对，最优分配不劣于固定比例和 0.1% 间隔枚举',()=>{
  for(const cfg of [{grade:10,target:90},{grade:-10,target:120},{grade:5,target:70,split:25},
                    {grade:-16,target:58,regen:100,split:22},{grade:18,target:180,front:105,rear:240}]){
    const p=config(cfg), s=sample(cfg)
    const caps=motor(p,s.mapRPM)
    const fixed=sample({...cfg,strategy:'fixed'})
    close(fixed.speed,s.speed)
    close(fixed.torque,s.torque)
    close(fixed.actualSplit,p.split)
    close(s.frontTorque+s.rearTorque,s.torque)
    close(s.actualSplit,s.frontTorque/s.torque*100)
    close(s.frontLossKW,driveLoss(s.mapRPM,s.frontTorque,300,p.front))
    close(s.rearLossKW,driveLoss(s.mapRPM,s.rearTorque,420,p.rear))
    assert.ok(s.driveLossKW<=fixed.driveLossKW)
    assert.ok(s.driveLossKW>0)
    for(let i=0;i<=1000;i++) {
      const f=s.torque*i/1000,r=s.torque-f
      if (Math.abs(f)>caps.front||Math.abs(r)>caps.rear) continue
      const kw=driveLoss(s.mapRPM,f,300,p.front)+driveLoss(s.mapRPM,r,420,p.rear)
      assert.ok(s.driveLossKW-kw<=1e-10)
    }
  }
  const coast=sample({mode:'drive',throttle:0},80)
  assert.equal(coast.actualSplit,null)
  assert.equal(coast.driveLossKW,0)
  const one=sample({strategy:'fixed',split:0})
  assert.equal(one.frontTorque,0)
  assert.ok(one.frontLossKW>0)
  close(one.frontLossKW,driveLossAt(one.mapRPM,0,150))
})

test('热源等于两轴电驱损耗和电池内阻热，冷却按节点温差带走能量',()=>{
  for(const grade of [10,-10]) {
    const p=config({grade,target:85}),s=create(p)
    for(let i=0;i<20;i++){
      const before={...s}
      step(s,p,.05)
      close(s.current*s.voltage/1000,s.power)
      close(s.power,s.frontPower+s.rearPower+s.driveLossKW+s.auxPower)
      close(s.driveLossKW,s.frontLossKW+s.rearLossKW)
      close(s.generated,s.driveLossKW+s.current**2*s.resistance/1000)
      const stored=4.5*p.capacity*(s.temp-before.temp)+72*(s.motorTemp-before.motorTemp)+24*(s.inverterTemp-before.inverterTemp)
      close(stored,.05*(s.generated-s.removed))
      close(s.balanceKWh,0)
    }
  }
})

test('低 SOC、极低电量、限放功率与安秒耗尽边界',()=>{
  for(const strategy of ['fixed','optimal']){
    const options={strategy,mode:'drive',throttle:100}
    const stalled=sample({...options,soc:.00002})
    assert.equal(stalled.driveForce,0)
    assert.equal(stalled.driveLossKW,0)
    assert.equal(stalled.speed,0)
    assert.ok(stalled.soc>0)
    const p=config({...options,soc:2,modules:8,capacity:48})
    const s=sample(p,160)
    assert.match(s.limit,/放电/)
    close(s.current,4.8*spec(p).ah)
    close(s.balanceKWh,0)
  }
  // 曾触发耗尽时通过二次方程反算电流后得到负 SOC 的输入。
  const depleted=sample({target:52.40241172723472,grade:14.318773988634348,ambient:26.75326337805018,
    soc:.0007133867330849171,split:14.127100561745465,ratio:7.8,capacity:66.57108840843041,
    modules:8,front:178.73992448672652,rear:220.44640122214332,radius:.3302074048575014})
  assert.equal(depleted.soc,0)
  close(depleted.balanceKWh,0)
})

test('满电、低温、净发电不足或充电功率封顶时，机械制动补足',()=>{
  for(const strategy of ['fixed','optimal']){
    const brake={strategy,mode:'drive',throttle:0,regen:100,brake:90}
    for(const [opts,v] of [[{soc:100},90],[{ambient:-15},90],[{},1]]) {
      const s=sample({...brake,...opts},v)
      assert.equal(s.regenPower,0)
      assert.equal(s.driveLossKW,0)
      assert.ok(s.frictionKWh>0)
      close(s.frictionForce,s.brakeForce)
      close(s.balanceKWh,0)
    }
    const p=config({...brake,soc:99,modules:8,capacity:48})
    const s=sample(p,170)
    close(-s.current,2.4*spec(p).ah*.1)
    assert.ok(s.frictionForce>0&&s.regenPower>0)
    close(s.regenForce+s.frictionForce,s.brakeForce)
    close(s.balanceKWh,0)
    const parked=sample({strategy,mode:'charge',soc:40})
    close(parked.driveLossKW,0)
    close(parked.power,-120)
    close(parked.balanceKWh,0)
  }
})

test('长下坡转速保护和制动补偿，轴转矩在步平均转速包络内',()=>{
  for(const strategy of ['optimal','fixed']){
    const p=config({strategy,mode:'drive',throttle:100,radius:.33,ratio:10.5,grade:-20,regen:100})
    const s=create(p)
    for(let i=0;i<900;i++){
      step(s,p,.05)
      if(s.mapRPM===null)continue
      const caps=motor(p,s.mapRPM)
      assert.ok(s.mapRPM>=0&&s.mapRPM<=18000)
      assert.ok(Math.abs(s.frontTorque)<=caps.front&&Math.abs(s.rearTorque)<=caps.rear)
    }
    close(s.rpm,18000)
    assert.ok(s.regenPower>0)
    close(s.balanceKWh,0)
  }
})

test('WLTC 与 CLTC 同轨迹比较两种策略，单独核对净轮端、摩擦和电池端能量',()=>{
  for(const rows of Object.values(cycles)){
    const a=runCycle(config({strategy:'fixed'}),rows)
    const b=runCycle(config({strategy:'optimal'}),rows)
    assert.ok(a.feasible&&b.feasible)
    assert.ok(b.consumption<a.consumption)
    close(a.last.wheelKWh-a.last.frictionKWh,b.last.wheelKWh-b.last.frictionKWh)
    for(const {last:s} of [a,b]){
      assert.ok(s.frictionKWh>0&&s.driveLossKWh>0&&s.gearLossKWh>0&&s.recovered>0)
      close(s.balanceKWh,0)
      close(s.used-s.recovered,s.driveLossKWh+s.gearLossKWh+s.wheelKWh+s.auxKWh)
      close(s.auxKWh,(.45+.009*12+.002*70)*s.t/3600)
    }
  }
})
