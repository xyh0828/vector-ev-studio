// Reproduce the numerical sensitivity table from the same inputs as the research workspace.
import { writeFileSync } from 'node:fs'
import { defaults } from '../../03_Web/Source/sim.mjs'
import { settings, inputs, simulate, controlStudy } from '../../03_Web/Source/runs.mjs'
const req={p:defaults,options:settings,key:'WLTC'}
const {model,path}=inputs(req)
const steps=[.2,.1,.05,.025].map(step=>{
  const options={...settings,step}
  const {summary:s}=simulate({...model,cell:{...model.cell,step}},path,options,{keep:false})
  return {step,kWh:s.netKWh,endC:s.endC,moduleSpread:s.peakDelta,endSOC:s.endSOC,
    electricalResidual:s.electricalResidual,thermalResidual:s.thermalResidual,vehicleResidual:s.balance}
})
const grids=[]
for(const grid of [5,10,20]){
  const {rows}=controlStudy({...req,options:{...settings,grid}},()=>{})
  for(const {id,kWh100,peakRate,violations,plannerCost,computeMs} of rows){
    grids.push({grid,id,kWh100,peakRate,violations,plannerCost,computeMs})
  }
}
const data={request:req,steps,grids}
console.table(steps)
console.table(grids)
writeFileSync(new URL('../../10_Studio/验收/步长与分配网格.json',import.meta.url),JSON.stringify(data,null,2)+'\n')
