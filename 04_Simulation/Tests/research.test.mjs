import {test} from 'node:test'
import assert from 'node:assert/strict'
import {limitNm,lossW,torqueNm} from '../../03_Web/Source/mg2-data.mjs'
import {driveLoss,driveLossAt,maxSpeed} from '../../03_Web/Source/motor-map.mjs'
import {classify,scan} from '../../03_Web/Source/experiments.mjs'
import {winterStudy} from '../../03_Web/Source/winter.mjs'
import {cycles,runCycle} from '../../03_Web/Source/cycles.mjs'
import {defaults} from '../../03_Web/Source/sim.mjs'

test('EPA 14×39: signed loss nodes inside the reference envelope',()=>{
 let count=0
 assert.equal(lossW.length,14)
 for(let i=0;i<14;i++){
   const top=Math.min(200,limitNm[i])
   assert.equal(lossW[i].length,39)
   for(const [j,t] of torqueNm.entries()){
     assert(lossW[i][j]>=0)
     if(Math.abs(t)>top)continue
     const actual=driveLossAt(i*maxSpeed/13,t/top,60)*1000
     assert(Math.abs(actual-lossW[i][j])<1e-8)
     count++
   }
 }
 assert(count>200)
 assert.equal(driveLoss(0,0,300,60),lossW[0][torqueNm.indexOf(0)]/1000)
 assert.notEqual(driveLoss(3000,-50,300,150),driveLoss(3000,50,300,150))
 for(const x of [[-1,0],[18001,0],[0,301],[17000,-300],[0,NaN]])assert.throws(()=>driveLoss(...x,300,150),RangeError)
})
test('bilinear interpolation and actual nonuniform −15 Nm coordinate',()=>{
 const i=3,j=torqueNm.indexOf(-15)
 const t=-7.5
 const grid=(lossW[i][j]+lossW[i][j+1]+lossW[i+1][j]+lossW[i+1][j+1])/4
 const result=driveLossAt((i+.5)*maxSpeed/13,t/((limitNm[i]+limitNm[i+1])/2),60)
 assert(Math.abs(result-grid/1000)<1e-12)
})
test('Pareto handles equal objectives, missed profiles, and a failed launch',()=>{
 const base={feasible:true,accelSeconds:3,netKWh100km:20}
 const list=[base,{...base,accelSeconds:4,netKWh100km:18},{...base,feasible:false,netKWh100km:17},
   {...base,accelSeconds:null},{...base,accelSeconds:5,netKWh100km:18},base]
 assert.deepEqual(classify(list).map(a=>a.pareto),[true,true,false,false,false,true])
})
test('only initial pack temperature changes when specified independently',()=>{
 const w=runCycle(defaults,[[0,0],[1,0]],-8)
 assert.equal(w.history[0].temp,-8)
 assert.equal(w.history[0].motorTemp,defaults.ambient)
 assert.throws(()=>runCycle(defaults,[[0,0],[1,0]],NaN))
})
test('winter study: thermal sources, electrical boundary, COP and cut-off',()=>{
 const p={...defaults,driveModel:'map',strategy:'optimal',ambient:-10}
 const rows=winterStudy(p,'WLTC',{ambient:-10,cabinKW:3,cop:2.5,packKW:4})
 for(const [i,{r}] of rows.entries()){
   assert(r.feasible)
   assert(Math.abs(r.last.balanceKWh)<1e-8)
   assert(Math.abs(r.last.cabinKWh-[0,1.5,.6,.6][i])<1e-9)
 }
 assert(rows[3].r.last.temp>rows[2].r.last.temp)
 const heating={cabinKW:0,cop:1,packKW:4}
 const hot=runCycle({...p,heating},[[0,0],[.05,0]]).last
 assert(Math.abs(hot.temp-(-10+(.05*(hot.heat+4)/450)))<1e-12)
 const off=runCycle({...p,heating,ambient:12},[[0,0],[1,0]]).last
 assert.equal(off.packHeaterKWh,0)
 const empty=runCycle({...p,soc:0,heating:{...heating,cabinKW:2}},[[0,0],[1,0]]).last
 assert.equal(empty.cabinKWh,0)
 assert.equal(empty.packHeaterKWh,0)
 assert(empty.unmetHeatKWh>0)
 assert.throws(()=>runCycle({...p,heating:{...heating,cop:0}},[[0,0],[1,0]]))
})
test('legacy baseline retained. New feasible map test separates ratios without changing distance',()=>{
 const p={...defaults,strategy:'fixed'}
 for(const [key,value] of [['WLTC',17.46875985317456],['CLTC',16.46619741370879]]){
   const old=runCycle({...p,driveModel:'fixed'},cycles[key])
   assert.equal(old.consumption,value)
   const rows=[...scan(p,key)]
   assert.equal(rows.length,12)
   assert(rows.every(r=>r.feasible&&Math.abs(r.km*1000-old.distance)<1e-6))
   assert.equal(new Set(rows.filter(r=>r.strategy==='fixed'&&r.frontPct===40).map(r=>r.netKWh100km)).size,3)
   assert(rows.every(r=>r.driveLossKWh>0&&Math.abs(r.balanceKWh)<1e-8))
 }
})
