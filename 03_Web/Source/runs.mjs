import {create,step,spec} from './sim.mjs'
import {cycles,parseCSV} from './cycles.mjs'
import {stages,plan,axleRule} from './control.mjs'

export const settings=Object.freeze({order:2,soh:100,step:.1,grid:10,rate:200,penalty:.08,horizon:8,
   cabin:21,warm:15,heater:6,reserve:10,repeat:false})
export const strategies={fixed:'固定比例',rule:'规则分配',optimal:'瞬时最优',dp:'动态规划',mpc:'预测控制'}
export function inputs(req){
  const {p,options:o,key}=req
  if(!p||!o)throw RangeError('缺少实验车辆或设置')
  const path=key==='CSV'?parseCSV(req.csv):cycles[key]
  if(!path)throw RangeError('未知工况 '+key)
  const model={...p,driveModel:'map',strategy:'fixed',mode:'speed',target:path[0][1],steering:0,
     cell:{order:o.order,soh:o.soh,step:o.step}}
  return {path,model}
}

// Export only sampled state. Integrate all physical balances at the configured substep.
function sample(s){
  const {rc,...data}=s
  return data
}
function precondition(s,p,minutes){
  if(!Number.isInteger(minutes)||minutes<1||minutes>60)throw RangeError('预热时长须为 1–60 整分钟')
  if(s.speed!==0)throw RangeError('预热对照要求工况从停车状态开始。')
  step(s,p,minutes*60,0)
  const pre={soc:s.soc,temp:s.temp,cabin:s.cabinC,grid:s.gridKWh,pack:s.used,cabinKWh:s.cabinKWh,
    packHeaterKWh:s.packHeaterKWh,comfort:s.comfortDegMin}
  if(s.soc===0)throw RangeError('驻车预热已耗尽电量。')
  p.climate={...p.climate,external:false}
  s.t=0
  step(s,p,0,0)
  return pre
}

function repeatedRange(state,p,rows,cutoff){
  if(rows[0][1]!==0||rows.at(-1)[1]!==0)throw RangeError('循环续航需要首尾为停车状态。')
  const s=structuredClone(state)
  while(s.soc>cutoff){
    const start=s.soc
    for(let j=1;j<rows.length;j++){
      const [t,v]=rows[j],q=s.soc,d=s.distance
      step(s,p,t-rows[j-1][0],v)
      if(Math.abs(s.speed-v)>=.01)return {rangeKm:null,rangeStatus:'后续循环无法跟速，发生于 '+s.t+' s'}
      if(s.soc<=cutoff)return {rangeKm:(d+(s.distance-d)*(q-cutoff)/(q-s.soc))/1000,rangeStatus:'重复工况至 '+cutoff+'% SOC'}
    }
    if(s.soc>=start)return {rangeKm:null,rangeStatus:'本轮 SOC 未下降，无法推算耗尽距离'}
  }
  return {rangeKm:0,rangeStatus:'已达到截止电量'}
}

export function simulate(input,rows,opt,{path,keep=true,preheat=false}={}){
  const p={...input}
  const s=create(p),start=preheat?precondition(s,p,opt.warm):
    {soc:s.soc,temp:s.temp,cabin:s.cabinC,grid:0,pack:0,cabinKWh:0,packHeaterKWh:0,comfort:0}
  const history=keep?[sample(s)]:[]
  let maxError=0,peakRate=0,violations=0,peakTemp=s.temp,peakDelta=s.moduleSpread,peakModule=s.temp
  let firstLimit='',firstError='',tempFloor=s.temp,minimum=s.soc,range=null
  for(let i=1;i<rows.length;i++){
    const [t,target]=rows[i],dt=t-rows[i-1][0]
    if(path)p.split=path[i-1].split
    const f0=s.frontTorque,r0=s.rearTorque,soc0=s.soc,d0=s.distance
    step(s,p,dt,target)
    const rate=Math.max(Math.abs(s.frontTorque-f0),Math.abs(s.rearTorque-r0))/dt
    if(rate>opt.rate)violations++
    peakRate=Math.max(peakRate,rate)
    const err=Math.abs(s.speed-target)
    if(err>=.01&&!firstError)firstError=t+' s · '+(s.limit||'速度偏差')+'（目标 '+target.toFixed(2)+' / 实际 '+s.speed.toFixed(2)+' km/h）'
    if(s.limit&&!firstLimit)firstLimit=t+' s · '+s.limit
    maxError=Math.max(maxError,err)
    peakTemp=Math.max(peakTemp,s.temp)
    peakModule=Math.max(peakModule,...s.modulesC)
    peakDelta=Math.max(peakDelta,s.moduleSpread)
    tempFloor=Math.min(tempFloor,s.temp)
    minimum=Math.min(minimum,s.soc)
    if(range===null&&soc0>opt.reserve&&s.soc<=opt.reserve)range=(d0+(s.distance-d0)*(soc0-opt.reserve)/(soc0-s.soc))/1000
    if(keep)history.push(sample(s))
  }
  const terminal=s.used-s.recovered,drive=terminal-start.pack,km=s.distance/1000
  const result={feasible:maxError<.01&&km>0,maxError,peakRate,violations,firstLimit,firstError,km,peakTemp,peakModule,peakDelta,tempFloor,
    kWh100:km>0?drive*100/km:null,total100:km>0?(terminal+start.grid)*100/km:null,
    netKWh:terminal,driveKWh:drive,used:s.used,recovered:s.recovered,regenElectric:s.regenElectricKWh,
    friction:s.frictionKWh,braking:s.brakingKWh,loss:s.driveLossKWh,gearLoss:s.gearLossKWh,aux:s.auxKWh,wheel:s.wheelKWh,
    heater:s.packHeaterKWh,cabin:s.cabinKWh,cooling:s.coolingKWh,grid:start.grid,parkedKWh:start.pack,
    initialC:start.temp,startSOC:start.soc,initialCabin:start.cabin,endCabin:s.cabinC,comfort:s.comfortDegMin-start.comfort,
    minSOC:minimum,endSOC:s.soc,endC:s.temp,heat:s.jouleKWh,polar:s.polarKWh,source:s.sourceKWh,
    thermalIn:s.thermalInKWh,thermalOut:s.thermalOutKWh,thermalStored:s.thermalStorageKWh,
    electricalResidual:s.sourceKWh-terminal-s.jouleKWh-s.polarKWh,
    thermalResidual:s.thermalInKWh-s.thermalOutKWh-s.thermalStorageKWh,balance:s.balanceKWh,
    mass:spec(p).mass}
  result.rangeEstimateKm=result.feasible&&start.soc>opt.reserve&&start.soc>s.soc?km*(start.soc-opt.reserve)/(start.soc-s.soc):null
  if(!result.feasible||start.soc<=opt.reserve)Object.assign(result,{rangeKm:null,rangeStatus:!result.feasible?'轨迹无法完成':'起始电量已达截止值'})
  else if(range!==null)Object.assign(result,{rangeKm:range,rangeStatus:'首轮达到截止电量'})
  else if(opt.repeat)Object.assign(result,repeatedRange(s,p,rows,opt.reserve))
  else Object.assign(result,{rangeKm:result.rangeEstimateKm,
     rangeStatus:start.soc>s.soc?'按本趟 SOC 降幅外推至 '+opt.reserve+'%':'净 SOC 未下降，无法外推'})
  return {summary:result,history}
}

export function controlStudy(req,progress){
  const {model,path}=inputs(req),o=req.options
  const times=performance.now(),instant=simulate({...model,strategy:'optimal'},path,o)
  const instantMs=performance.now()-times
  const graphStart=performance.now(),graph=stages(model,instant.history,o.grid),output=[]
  const prepMs=performance.now()-graphStart+instantMs
  for(const id of Object.keys(strategies)){
    const t=performance.now()
    let result,command
    if(id==='optimal')result=instant
    else{
      if(id==='rule')command={path:instant.history.slice(1).map(s=>({split:axleRule(s,model)}))}
      if(id==='dp'||id==='mpc')command=plan(graph,o,id==='mpc')
      result=simulate(model,path,o,{path:command?.path})
    }
    const ms=id==='optimal'?instantMs:performance.now()-t+(id==='rule'?instantMs:id==='fixed'?0:prepMs)
    output.push({id,label:strategies[id],...result.summary,plannerCost:command?.total??null,computeMs:ms})
    progress(id,output.length,6)
  }
  const intervals=o.grid<=20?2*o.grid:Math.floor(o.grid/2)
  const variant=plan(stages(model,instant.history,intervals),o)
  const check=simulate(model,path,o,{path:variant.path,keep:false}).summary
  progress('grid',6,6)
  return {rows:output,gridCheck:{intervals,plannerCost:variant.total,...check}}
}

export function cellStudy(req,progress){
  const {model,path}=inputs(req),rows=[],series=[]
  for(const order of [0,1,2]){
    const p={...model,cell:{...model.cell,order}}
    const {summary,history}=simulate(p,path,req.options)
    rows.push({id:'rc'+order,label:['Rint','一阶 RC','二阶 RC'][order],...summary})
    series.push(history.map(s=>({t:s.t,voltage:s.terminalV,current:s.current,soc:s.soc,temp:s.temp,heat:s.heat,ocv:s.ocv,polarization:s.polarization,acceptKW:s.acceptKW,moduleSpread:s.moduleSpread,modulesC:s.modulesC})))
    progress('rc'+order,order+1,3)
  }
  return {rows,series}
}

export function winterModels(model,o){
  const list=[]
  if(!Number.isFinite(o.reserve)||o.reserve<1||o.reserve>=model.soc)throw RangeError('截止 SOC 必须至少为 1%，且低于初始 SOC。')
  const scenarios=[['PTC','ptc','off',model.regen],['热泵','hp','off',model.regen],['热泵 · 无回收','hp','off',0],
    ['热泵 · 外接预热','hp','grid',model.regen],['热泵 · 车载预热','hp','battery',model.regen]]
  for(const ambient of [model.ambient,model.ambient===25?-10:25]){
    for(const soc of [model.soc,model.soc===98?80:98]){
      for(const [label,system,pre,regen] of scenarios){
        const climate={target:o.cabin,packKW:o.heater,system,external:pre==='grid'}
        const p={...model,soc,ambient,regen,climate}
        list.push({p,meta:{id:'winter'+list.length,ambient,soc,label,regen,pre}})
      }
    }
  }
  return list
}
export function winterStudy(req,progress){
  const {model,path}=inputs(req),o=req.options,rows=[],series=[]
  for(const {p,meta} of winterModels(model,o)){
    const {summary,history}=simulate(p,path,o,{preheat:meta.pre!=='off'})
    rows.push({...meta,...summary})
    series.push(history.map(s=>[s.t,s.temp,s.cabinC,s.recovered,s.soc]))
    progress(meta.label,rows.length,20)
  }
  return {rows,series,repeat:o.repeat,channels:['time_s','pack_c','cabin_c','recovered_kwh','soc_pct']}
}

export function replay(req){
  const {model,path}=inputs(req),o=req.options
  const id=req.strategy
  if(id?.startsWith('winter')){
    const scenario=winterModels(model,o).find(x=>x.meta.id===id)
    if(!scenario)throw RangeError('未找到低温方案 '+id)
    return simulate(scenario.p,path,o,{preheat:scenario.meta.pre!=='off'})
  }
  if(!Object.hasOwn(strategies,id))throw RangeError('未知回放策略')
  let command
  if(['rule','dp','mpc'].includes(id)){
    const ref=simulate({...model,strategy:'optimal'},path,o)
    command=id==='rule'?ref.history.slice(1).map(s=>({split:axleRule(s,model)})):plan(stages(model,ref.history,o.grid),o,id==='mpc').path
  }
  return simulate({...model,strategy:id==='optimal'?'optimal':'fixed'},path,o,{path:command})
}
