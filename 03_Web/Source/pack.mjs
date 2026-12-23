// EV 01 design assumptions. Temperature in °C, time in s, power in kW, currents discharge-positive.
// OCV knots are symmetric around 3.7 V, so their SOC integral matches the rated energy.
const curve=[[0,3.2],[.1,3.44],[.25,3.56],[.5,3.7],[.75,3.84],[.9,3.96],[1,4.2]]
function interp(points,x){
  const j=points.findIndex(([u])=>u>=x)
  if(j<0||x<points[0][0])throw RangeError('查表参数超出范围 '+x)
  if(!j)return points[0][1]
  const [a,y]=points[j-1],[b,z]=points[j]
  return y+(z-y)*(x-a)/(b-a)
}
export const cellV=x=>interp(curve,x)
export function remainingKWh(soc,capacity){
  const x=soc/100
  let sum=0
  for(let j=1;j<curve.length;j++){
    const [a,v]=curve[j-1],b=Math.min(x,curve[j][0])
    if(x<=a)break
    sum+=(v+cellV(b))*(b-a)/2
  }
  return capacity*sum/3.7
}

export function preparePack(s,p,q){
  const {order,soh,step}=p.cell
  if(![0,1,2].includes(order)||!Number.isFinite(soh)||soh<60||soh>100||![.025,.05,.1,.2].includes(step))
    throw RangeError('电池模型需 0–2 阶、SOH 60–100% 和指定积分步长。')
  if(p.heating)throw RangeError('同一实验不可叠加旧版恒功率供热。')
  if(p.climate){
    const {target,system,packKW}=p.climate
    if(!['ptc','hp'].includes(system)||!Number.isFinite(target)||target<16||target>26||!Number.isFinite(packKW)||packKW<0||packKW>8)
      throw RangeError('座舱目标 16–26 ℃，电池加热功率 0–8 kW，热源为 PTC 或热泵。')
  }
  const k=q.cells*(135/q.ah)
  s.rc=[[.000095*k,14],[.000061*k,125]].slice(0,order).map(([r,tau])=>({r,tau,u:0}))
  s.modulesC=Array(p.modules).fill(p.ambient)
  Object.assign(s,{cabinC:p.ambient,gridKWh:0,polarKWh:0,jouleKWh:0,thermalInKWh:0,thermalOutKWh:0,
    thermalStorageKWh:0,sourceKWh:0,regenElectricKWh:0,brakingKWh:0,coolingKWh:0,comfortDegMin:0,
    ratedAh:q.ah*soh/100,usableKWh:q.capacity*soh/100})
}

export function packLimit(s,p,q,h){
  const x=s.soc/100,ocv=cellV(x)*q.cells
  const qC=s.usableKWh*3.6e6/q.voltage,remaining=x*qC
  const r0=q.cells*.00025*(135/s.ratedAh)*Math.exp(.021*(25-s.temp))
  // For constant I, Vrc(t) = IR + (Vrc0 − IR) exp(−t/τ).
  // Solve against interval-mean terminal power. Check both endpoint voltages.
  let meanU=ocv,meanR=r0,startU=ocv,endU=ocv,endR=r0
  for(const branch of s.rc){
    const fraction=-Math.expm1(-h/branch.tau)
    const a=h===0?1:fraction*branch.tau/h
    branch.mean=a;branch.fraction=fraction
    meanU-=branch.u*a
    meanR+=branch.r*(1-a)
    startU-=branch.u
    endU-=branch.u*(1-fraction)
    endR+=branch.r*fraction
  }
  const cold=Math.min(...s.modulesC),hot=Math.max(...s.modulesC)
  const accept=Math.max(0,Math.min(1,(cold+10)/20,(55-hot)/10,(1-x)*10))
  const output=Math.max(0,Math.min(1,(65-hot)/15))
  const depletion=x===0?0:h===0?Infinity:remaining/h
  const voltageMin=q.cells*2.9,voltageMax=q.cells*4.22
  const discharge=Math.min(4.8*s.ratedAh*output,meanU/(2*meanR),depletion,(startU-voltageMin)/r0,(endU-voltageMin)/endR)
  const charge=Math.min(2.4*s.ratedAh*accept,h===0?Infinity:(1-x)*qC/h,(voltageMax-startU)/r0,(voltageMax-endU)/endR)
  if(!(discharge>=0&&charge>=0))throw RangeError('开路与极化状态超出电池电压窗口，时刻 '+s.t+' s')
  return {ocv:meanU,resistance:meanR,raw:ocv,r0,Q:qC,remaining,depletion,discharge,
    maxOut:discharge*(meanU-discharge*meanR)/1000,maxIn:charge*(meanU+charge*meanR)/1000}
}

export function polarize(s,b,i,h){
  let heat=i*i*b.r0,stored=0,polar=0
  for(const branch of s.rc){
    const {u,r,tau,mean,fraction}=branch
    const steady=i*r,d=u-steady
    const meanSquared=steady**2+2*steady*d*mean+d*d*mean*(1-fraction/2)
    heat+=meanSquared/r
    branch.u=u+(steady-u)*fraction
    polar+=branch.u
    stored+=.5*tau/r*branch.u**2
  }
  s.polarization=polar
  s.polarKWh=stored/3.6e6
  s.jouleKWh+=heat*h/3.6e6
  s.sourceKWh+=i*b.raw*h/3.6e6
  s.acceptKW=b.maxIn;s.availableKW=b.maxOut
  s.terminalV=b.raw-i*b.r0-polar
  return heat/1000
}

export function climateLoads(s,p,b,h){
  const cooling=(p.pump?p.flow*.009:0)+p.fan*.002
  const external=p.climate?.external
  if(external&&(s.speed!==0||p.target!==0||p.mode!=='speed'))throw RangeError('外接预热须在驻车状态进行')
  let cap=external?Infinity:b.maxOut
  const base=Math.min(.45,cap)
  s.coolingKW=Math.min(cooling,cap-base)
  let load=base+s.coolingKW
  s.cop=1
  if(p.climate){
    const {system,target,packKW}=p.climate
    // Cabin heating only; staged steady COP assumed, not a measured performance map.
    s.cop=system==='ptc'?1:interp([[-20,1.15],[-10,1.65],[0,2.25],[10,2.9],[25,3.35],[50,3.35]],p.ambient)
    const loss=.116*(s.cabinC-p.ambient)
    const demand=Math.max(0,1.5*(target-s.cabinC)+loss)
    s.cabinElectricKW=Math.min(8/s.cop,demand/s.cop,cap-load)
    load+=s.cabinElectricKW
    s.packHeaterKW=Math.min(packKW,Math.max(0,(10-s.temp)*2),cap-load)
    load+=s.packHeaterKW
    s.cabinC+=(s.cabinElectricKW*s.cop-loss)*h/86
    s.comfortDegMin+=Math.max(0,target-s.cabinC)*h/60
    s.unmetHeatKWh+=(demand-s.cabinElectricKW*s.cop)*h/3600
  }
  s.cabinKWh+=s.cabinElectricKW*h/3600
  s.packHeaterKWh+=s.packHeaterKW*h/3600
  s.coolingKWh+=s.coolingKW*h/3600
  if(external){s.gridKWh+=load*h/3600;return 0}
  return load
}

export function packHeat(s,p,q,h){
  const n=p.modules,C=q.capacity*4.5/n,t=s.modulesC
  const heat=s.heat+s.packHeaterKW
  const request=(p.pump?p.flow*.009:0)+p.fan*.002
  const factor=request===0?0:s.coolingKW/request
  const cooling=p.pump?factor*Math.min(1,p.flow/24)*(.3+.7*p.fan/100):0
  let out=0
  const next=t.map((temp,j)=>{
    const u=j/(n-1)
    const conduct=.04*((j?t[j-1]-temp:0)+(j+1<n?t[j+1]-temp:0))
    // Inlet-to-outlet conductance gradient, no cell-level CFD.
    const removed=(.016*(temp-p.ambient)+.65*cooling*(1.35-.70*u)*Math.max(0,temp-Math.max(25,p.ambient)))/n
    out+=removed
    return temp+h*(heat/n+conduct-removed)/C
  })
  s.modulesC=next
  s.temp=next.reduce((a,x)=>a+x,0)/n
  s.moduleSpread=Math.max(...next)-Math.min(...next)
  s.thermalInKWh+=heat*h/3600
  s.thermalOutKWh+=out*h/3600
  s.thermalStorageKWh=C*next.reduce((a,x)=>a+(x-p.ambient),0)/3600
  s.removed+=out
  return cooling
}
