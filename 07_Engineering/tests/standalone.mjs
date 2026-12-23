import {serviceURL} from './service-url.mjs'
// Run against the local service started with --research --test.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {settings,controlStudy} from '../../03_Web/Source/runs.mjs'
import {setTimeout as pause} from 'node:timers/promises'
const host=serviceURL()
const token=(await (await fetch(host)).text()).match(/name="ev-session" content="([^"]+)"/)[1]
const headers={'X-EV-Session':token,'Content-Type':'application/json'}
const p={...JSON.parse(readFileSync(new URL('../../04_Simulation/Parameters/defaults.json',import.meta.url))),open:0}
const original={kind:'control',key:'WLTC',p,options:settings,search:{size:8,generations:3,seeds:[11,47],temperature:48,mass:2160,accel:4.5}}
async function message(endpoint,body,status=200){
  const res=await fetch(host+'/research/'+endpoint,{headers,...(body?{method:'POST',body:JSON.stringify(body)}:{})})
  const obj=await res.json()
  assert.equal(res.status,status,obj.error)
  return obj
}
async function submit(req,error){
  const {id}=await message('jobs',req)
  const start=Date.now()
  for(;;){
    const r=await message('job?id='+id)
    if(!['running','saving'].includes(r.state)){
      if(error){assert.equal(r.state,'error');assert.match(r.error,error);return}
      assert.equal(r.state,'done',r.error)
      const archived=JSON.parse(readFileSync(new URL('../experiments/'+id+'.json',import.meta.url),'utf8'))
      assert.deepEqual(r.report,archived)
      assert.deepEqual(archived.request,req)
      const rows=archived.result.rows
      const max=Math.max(...rows.flatMap(r=>Object.values(r.checkKWh).map(Math.abs)))
      assert.ok(max<1e-8)
      console.log(id,rows.length,'行，最大能量残差',max,'kWh')
      return archived.result
    }
    if(Date.now()-start>180000)throw Error(id+' timeout')
    await pause(100)
  }
}
assert.equal((await fetch(host+'/research/job')).status,403)
await message('jobs',{...original,p:{...p,capacity:111}},400)
await message('jobs',{...original,kind:'optimize',search:{...original.search,seeds:[1,1]}},400)
const cancelled=await message('jobs',{...original,kind:'optimize'})
await message('jobs',original,409)
assert.equal((await message('cancel/'+cancelled.id,{})).state,'cancelled')
assert.equal((await message('job?id='+cancelled.id)).state,'cancelled')
await submit({...original,key:'CSV',csv:'0,1\n1,3\n1,8'},/采样点时间/)
const control=await submit(original)
const local=controlStudy(original,()=>{})
for(let i=0;i<5;i++)for(const key of ['kWh100','endSOC','loss','recovered','peakModule','plannerCost'])
  assert.equal(control.rows[i][key],local.rows[i][key])
const cell=await submit({...original,kind:'cell'})
assert.equal(cell.series[2].length,1801)
const winter=await submit({...original,kind:'winter',p:{...p,ambient:-10}})
assert.equal(winter.series.length,20)
const opt=await submit({...original,kind:'optimize'})
assert.ok(opt.front>1)
const valid=opt.rows.filter(r=>r.admissible)
for(const x of valid){
  const dominated=valid.some(y=>y.kWh100<=x.kWh100&&y.accel<=x.accel&&y.rangeKm>=x.rangeKm&&
    (y.kWh100<x.kWh100||y.accel<x.accel||y.rangeKm>x.rangeKm))
  assert.equal(x.pareto,!dominated)
}
const row=opt.rows.find(r=>r.pareto)
const {rows:[retest]}=await submit({...original,kind:'verify',p:{...p,...row.design}})
for(const k of ['kWh100','rangeKm','accel','mass','loss','geometry','peakModule','checkKWh'])assert.deepEqual(retest[k],row[k])
console.log('通过 · 权限、冲突、取消、错误、JS 一致性、多轴能量、非支配穷举与选定方案复算',row.id,row.geometry)
