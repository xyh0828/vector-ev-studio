import test from 'node:test'
import assert from 'node:assert/strict'
import {spec,defaults,create,step} from '../../03_Web/Source/sim.mjs'
import {packLimit,polarize,remainingKWh} from '../../03_Web/Source/pack.mjs'
import {plan} from '../../03_Web/Source/control.mjs'
import {settings,controlStudy,inputs,simulate,winterStudy,replay} from '../../03_Web/Source/runs.mjs'
import {parseTrip} from '../../03_Web/Source/validation.mjs'
import {calibrateDrive,checkDrive,independentTrips} from '../../03_Web/Source/drive-study.mjs'
import {i3,i3Drive,i3Holdout} from '../Parameters/Validation/i3.mjs'

const near=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<tol,a+' != '+b)
const req={p:defaults,options:settings,key:'WLTC'}
const silent=()=>{}
function balances(x){
  for(const k of ['balance','thermalResidual','electricalResidual'])near(x[k],0)
  near(x.netKWh,x.driveKWh+x.parkedKWh)
  near(x.netKWh,x.wheel+x.loss+x.gearLoss+x.aux)
  near(x.thermalIn,x.heat+x.heater)
}

test('短轨迹逐项穷举与 DP 一致，MPC 单步受限于可见区间',()=>{
  const graph=[[0,.12],[2,0],[3,0]].map(([a,b],i)=>({dt:1,t:i+1,states:[
    {f:0,r:100,loss:a},{f:100,r:0,loss:b}]}))
  const scores=[]
  for(const p of graph[0].states)for(const q of graph[1].states)for(const r of graph[2].states){
    let a={f:0,r:0},cost=0
    for(const b of [p,q,r]){
      cost+=b.loss+.2*((a.f-b.f)**2+(a.r-b.r)**2)/10000;a=b
    }
    scores.push(cost)
  }
  const opt={rate:100,penalty:.2,horizon:1}
  const dp=plan(graph,opt),short=plan(graph,opt,true),full=plan(graph,{...opt,horizon:3},true)
  near(dp.total,Math.min(...scores))
  assert.deepEqual(dp,full)
  assert.equal(short.path[0].f,0)
  assert.equal(dp.path[0].f,100)
  assert.ok(short.total>dp.total)
  assert.throws(()=>plan(graph,{...opt,rate:99}),/1 s.*约束不可行/)
})

test('两条标准工况均复算五种策略，对照不同分配网格和回放结果',()=>{
  for(const key of ['WLTC','CLTC']){
    const x=controlStudy({...req,key},silent)
    assert.equal(x.rows.length,5)
    const dp=x.rows[3],mpc=x.rows[4]
    assert.ok(dp.plannerCost<=mpc.plannerCost)
    assert.ok(x.gridCheck.plannerCost<=dp.plannerCost)
    for(const s of [...x.rows,x.gridCheck]){assert.ok(s.feasible);balances(s)}
    assert.equal(dp.violations,0)
    const trace=replay({...req,key,strategy:'dp'})
    near(trace.summary.netKWh,dp.netKWh)
    assert.equal(trace.history.at(-1).t,1800)
  }
})

test('电流脉冲与开路静置的 RC 解析响应，电荷方向与 SOH',()=>{
  for(const order of [0,1,2]){
    const {model:p}=inputs({...req,options:{...settings,order,soh:80}})
    const s=create(p),q=spec(p),i=100,h=20
    near(remainingKWh(100,p.capacity),p.capacity)
    near(s.usableKWh,80)
    near(s.ratedAh,q.ah*.8)
    const b=packLimit(s,p,q,h)
    polarize(s,b,i,h)
    const expected=s.rc.map(r=>r.r*i*(1-Math.exp(-h/r.tau)))
    near(s.terminalV,b.raw-b.r0*i-expected.reduce((x,y)=>x+y,0))
    const e=s.polarKWh+s.jouleKWh
    polarize(s,packLimit(s,p,q,60),0,60)
    s.rc.forEach((r,j)=>near(r.u,expected[j]*Math.exp(-60/r.tau)))
    near(e,s.polarKWh+s.jouleKWh)
    assert.equal(s.rc.length,order)
    const x=create({...p,soc:0})
    step(x,{...p,soc:0},1,30)
    assert.equal(x.soc,0);assert.equal(x.power,0)
    const full={...p,soc:100,mode:'charge'}
    const f=create(full);step(f,full,3)
    assert.equal(f.soc,100);assert.equal(f.power,0)
  }
})

test('零速驻车无电驱空转损耗，四档积分步长能量与热响应收敛',()=>{
  const results=[]
  for(const h of [.2,.1,.05,.025]){
    const {model,path}=inputs({...req,options:{...settings,step:h}})
    const {summary,history}=simulate(model,path,settings)
    for(const s of history)if(s.target===0&&s.t>0){
      assert.equal(s.speed,0)
      if(history[s.t-1].target===0)assert.equal(s.driveLossKW,0)
    }
    balances(summary)
    assert.ok(summary.peakDelta>0&&summary.peakModule>=summary.peakTemp)
    results.push(summary)
  }
  for(const key of ['netKWh','endSOC','endC']){
    const d=results.slice(1).map((x,i)=>Math.abs(x[key]-results[i][key]))
    assert.ok(d[0]>d[1]&&d[1]>d[2],key+' '+d)
  }
})

test('低温供热矩阵的电网与车载预热分账、无回收以及重放一致',()=>{
  const res=winterStudy({...req,p:{...defaults,ambient:-10}},silent)
  assert.equal(res.rows.length,20)
  for(const s of res.rows){
    balances(s)
    assert.ok(s.recovered<=s.regenElectric&&s.friction<=s.braking)
    if(s.regen===0)assert.equal(s.recovered,0)
  }
  const [ptc,hp,no,grid,pack]=res.rows
  assert.ok(ptc.cabin>hp.cabin)
  near(ptc.comfort,hp.comfort)
  assert.equal(grid.parkedKWh,0);assert.ok(grid.grid>0)
  assert.equal(pack.grid,0);assert.ok(pack.parkedKWh>0)
  assert.ok(no.friction>hp.friction)
  const again=replay({...req,p:{...defaults,ambient:-10},strategy:grid.id})
  near(again.summary.driveKWh,grid.driveKWh)
  assert.ok(again.history[0].temp>-10)
  assert.equal(again.history[0].t,0)
})

test('时间不等间隔、不可跟踪与截止电量均明确标出，保留原因和真实行驶里程',()=>{
  const run=csv=>replay({...req,key:'CSV',csv,strategy:'fixed'})
  assert.deepEqual(run('0,0\n0.2,0\n1.55,5\n3,0').history.map(x=>x.t),[0,.2,1.55,3])
  const s=run('0,0\n1,200\n2,0').summary
  assert.equal(s.feasible,false)
  assert.match(s.firstError,/1 s/)
  assert.equal(s.rangeKm,null)
  const {model,path}=inputs({...req,p:{...defaults,soc:16}})
  const r=simulate(model,path,{...settings,repeat:true},{keep:false}).summary
  assert.ok(r.rangeKm>r.km&&r.rangeKm<2*r.km)
  assert.match(r.rangeStatus,/重复工况/)
  assert.equal(r.rangeEstimateKm,simulate(model,path,settings,{keep:false}).summary.rangeKm)
})

test('B01 标定后 B03 独立验证，修改实测输出不会泄漏到独立预测，B02 跳变拒收',()=>{
  const a=parseTrip(i3),b=parseTrip(i3Drive)
  const model=calibrateDrive(a),res=checkDrive(model,b)
  const m=res.metrics
  near(m.measured_kwh,3.71048,.00001)
  near(m.sim_kwh,3.31018,.00001)
  near(m.rmse_kw,3.2931,.0001)
  near(m.mae_kw,2.3772,.0001)
  near(m.end_soc_error_pp,2.16706,.0001)
  near(m.end_pack_error_c,.76061,.0001)
  assert.throws(()=>independentTrips(a,a),/不可重复/)
  assert.throws(()=>checkDrive(model,parseTrip(i3Holdout)),/车速跳变/)
  assert.throws(()=>checkDrive(model,[b[0],b[30]]),/缺口/)
  const changed=b.map((r,i)=>({...r,pack_kw:2*r.pack_kw,soc_pct:i?1:r.soc_pct,pack_c:i?1:r.pack_c}))
  const other=checkDrive(model,changed)
  near(other.metrics.measured_kwh,2*m.measured_kwh)
  for(const k of ['sim_kwh','sim_soc_pct','sim_pack_c'])near(other.rows.at(-1)[k],res.rows.at(-1)[k])
})
