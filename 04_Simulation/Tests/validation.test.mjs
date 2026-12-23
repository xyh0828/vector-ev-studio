import {test} from 'node:test'
import assert from 'node:assert/strict'
import {defaults} from '../../03_Web/Source/sim.mjs'
import {parseTrip,validateTrip,batteryStudy} from '../../03_Web/Source/validation.mjs'
import {i3,i3Holdout} from '../Parameters/Validation/i3.mjs'

const head='time_s,speed_kmh,pack_kw\n'
const close=(a,b,abs=1e-10)=>assert.ok(Math.abs(a-b)<abs,`${a} != ${b}`)

test('CSV 导入检查来源、极性与首末行',()=>{
  const rows=parseTrip('\ufeff"speed_kmh",time_s,pack_a,pack_v\r\n10,0,25,400\r\n12,.5,-5e1,420')
  assert.equal(rows[0].pack_kw,10)
  assert.equal(rows[1].pack_kw,-21)
  for(const [bad,why] of [
    [head+'0,0,2',/两个采样点/],
    [head+'0,0,2\n0,1,3',/第 3 行时间/],
    [head+'1,0,2\n2,0,3',/第 2 行时间/],
    [head+'0,0,2\n1,201,3',/车速/],
    [head+'0,0,2\n1,60,',/第 3 行 pack_kw/],
    [head+'0,0,2\n1,60,NaN',/有效数字/],
    [head+'0,0,2\n1,60,3,3',/列数/],
    ['time_s,speed_kmh,pack_v,pack_kw\n0,60,400,2\n1,60,400,4',/只用一种/],
    ['time_s,speed_kmh,pack_v,pack_a\n0,60,400,2\n1,60,0,4',/电压/],
    ['time_s,speed_kmh,pack_kw,pack_kw\n0,60,2,2\n1,60,1,1',/重复/],
    ['time_s,speed_kmh,pack_kw,soc_pct\n0,60,2,101\n1,60,1,1',/SOC/],
    ['time_s,speed_kmh,pack_kw,pack_c\n0,60,2,-274\n1,60,1,1',/温度/]
  ])assert.throws(()=>parseTrip(bad),why)
})

test('不等间隔测量按时间加权，跨零实测回充量按三角形积分',()=>{
  const p={...defaults,mode:'drive',target:30}
  const {metrics:m,rows:r}=validateTrip(head+'0,0,-6\n1,0,2\n4,0,6',p)
  const aux=.45+p.flow*.009+p.fan*.002
  assert.equal(r[0].sim_interval_kw,null)
  close(r[1].measured_interval_kw,-2)
  close(r[2].measured_interval_kw,4)
  close(r[1].sim_interval_kw,aux)
  close(r[2].sim_interval_kw,aux)
  close(m.rmse_kw,Math.sqrt(((aux+2)**2+3*(aux-4)**2)/4))
  close(m.mae_kw,(aux+2+3*(4-aux))/4)
  close(m.measured_kwh,10/3600)
  close(m.sim_kwh,4*aux/3600)
  close(m.measured_recovered_kwh,6*.75/2/3600)
  close(m.delta_kwh,(4*aux-10)/3600)
  assert.equal(m.measured_kwh100km,null)
  assert.equal(m.sim_kwh100km,null)
  assert.equal(m.end_soc_error_pp,null)
  assert.equal(m.end_pack_error_c,null)
  assert.equal(m.peak_error_s,4)
  assert.equal(p.mode,'drive')
  assert.equal(p.target,30)
})

test('不同的初温、环境与 SOC 正确传入，无法跟速时报告实际限制',()=>{
  const {metrics:m,input,rows}=validateTrip('time_s,speed_kmh,pack_kw,soc_pct,pack_c,ambient_c\n0,0,2,65,12,5\n.1,100,-2,64,13,15',defaults)
  assert.equal(m.relative_pct,null)
  assert.equal(input.ambient,10)
  assert.equal(rows[0].sim_pack_c,12)
  assert.equal(rows[0].sim_soc_pct,65)
  assert.equal(m.feasible,false)
  assert.ok(m.tracking_error_kmh>90)
  assert.equal(m.limited_intervals,1)
  assert.ok(m.limits.length>0)
  assert.ok(m.measured_km>m.sim_km)
})

test('IEEE DataPort BMW i3 TripB01 全部采样，与独立梯形积分核对',()=>{
  const {metrics:m,input,pack0,rows}=validateTrip(i3,{...defaults,driveModel:'fixed',strategy:'fixed'})
  assert.equal(m.samples,32518)
  assert.equal(m.duration_s,3251.7)
  assert.equal(input.soc,86.1)
  assert.equal(pack0,7)
  close(input.ambient,9.465389231482481)
  close(m.measured_km,38.7917982861111)
  close(m.measured_kwh,6.404801391976107)
  close(m.measured_kwh100km,640.4801391976107/38.7917982861111)
  close(m.measured_recovered_kwh,1.8578189514722414)
  close(rows[0].pack_a,19.06128)
  assert.ok(rows.every((r,i)=>r.time_s===i/10))
  assert.equal(rows.at(-1).soc_pct,57.4)
  assert.equal(rows.at(-1).pack_c,15)
  close(rows.at(-1).sim_kwh,m.sim_kwh)
  close(m.rmse_kw,8.282367542587961)
  close(m.mae_kw,4.921802923181847)
  assert.equal(m.peak_error_s,2628.4)
})

test('电池辨识拒绝复用行程及无法辨识的信号',()=>{
  const plan=parseTrip(head+'0,30,0\n5,25,3')
  assert.throws(()=>batteryStudy(plan,plan),/pack_v/)
  const flat=parseTrip('time_s,speed_kmh,pack_v,pack_a,soc_pct\n'+Array.from({length:12},(_,i)=>[i,10,360,i,77].join(',')).join('\n'))
  assert.throws(()=>batteryStudy(flat,flat),/独立/)
  assert.throws(()=>batteryStudy(flat,flat.slice(1)),/激励不足/)
})

test('独立留出 BMW i3 B02，误差与 SciPy 信号滤波和 NumPy SVD 结果一致',()=>{
  const train=parseTrip(i3),test=parseTrip(i3Holdout)
  const {holdout,summary}=batteryStudy(train,test)
  assert.equal(summary.test_n,16113)
  assert.equal(summary.outside_n,1)
  assert.equal(holdout.length,test.length)
  const [base,rc]=summary.models
  assert.equal(rc.tau_s,50)
  assert.equal(base.training.rmse_v.toFixed(8),'1.68197606')
  assert.equal(base.holdout.rmse_v.toFixed(8),'2.86787306')
  assert.equal(rc.training.rmse_v.toFixed(8),'0.98577308')
  assert.equal(rc.holdout.rmse_v.toFixed(8),'3.79219509')
  assert.equal(rc.holdout.mae_v.toFixed(8),'3.21958414')
  assert.equal(rc.r0_ohm.toFixed(8),'0.11958167')
  assert.equal(rc.r1_ohm.toFixed(8),'0.10969899')
  assert.ok(rc.training.rmse_v<base.training.rmse_v)
  assert.ok(rc.holdout.rmse_v>base.holdout.rmse_v)
  const shift=test.map(r=>({...r,pack_v:r.pack_v+1}))
  const changed=batteryStudy(train,shift).summary.models[1]
  assert.equal(rc.r1_ohm,changed.r1_ohm)
  assert.deepEqual(rc.training,changed.training)
  close(changed.holdout.bias_v,rc.holdout.bias_v-1)
})
