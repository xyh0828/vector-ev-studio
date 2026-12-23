import {cycles,runCycle} from './cycles.mjs'
import {compare} from './sim.mjs'
import {mapSource} from './motor-map.mjs'

export function experiment(p,key){
 const r=runCycle(p,cycles[key]),s=r.last
 return {cycle:key,driveModel:p.driveModel,strategy:p.strategy,ratio:p.ratio,frontPct:p.split,
   ambientC:p.ambient,initialSOC:p.soc,regenPct:p.regen,loadKg:p.load,gradePct:p.grade,
   frontKW:p.front,rearKW:p.rear,capacityKWh:p.capacity,radiusM:p.radius,
   feasible:r.feasible,trackingErrorKmh:r.maxTrackingError,km:r.distance/1000,
   netKWh100km:r.consumption,recoveredKWh:r.recovered,driveLossKWh:s.driveLossKWh,
   gearLossKWh:s.gearLossKWh,auxKWh:s.auxKWh,wheelKWh:s.wheelKWh,frictionKWh:s.frictionKWh,
   balanceKWh:s.balanceKWh,endSOC:s.soc,peakPackC:r.maxTemp,
   accelSeconds:compare(p).accel,notices:r.limits.join(' / '),map:mapSource}
}

export function classify(rows){
 const valid=rows.filter(a=>a.feasible&&Number.isFinite(a.accelSeconds)&&Number.isFinite(a.netKWh100km))
 return rows.map(a=>({...a,pareto:valid.includes(a)&&!valid.some(b=>
    b.netKWh100km<=a.netKWh100km&&b.accelSeconds<=a.accelSeconds&&
    (b.netKWh100km<a.netKWh100km||b.accelSeconds<a.accelSeconds))}))
}
export function* scan(p,key){
 for(const ratio of [7.8,9,10.5]){
   for(const split of [20,40,60]){
     yield experiment({...p,ratio,split,strategy:'fixed',driveModel:'map'},key)
   }
   yield experiment({...p,ratio,strategy:'optimal',driveModel:'map'},key)
 }
}
