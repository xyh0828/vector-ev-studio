import {torqueNm,limitNm,lossW} from './mg2-data.mjs'

export const mapSource='US EPA ALPHA · 2010 Prius MG2 EMOT 650 V / 60 kW · 2023-04 · 归一化代理图'
export const mapURL='https://www.epa.gov/vehicle-and-fuel-emissions-testing/combining-data-complete-emotor-alpha-maps'
export const maxSpeed=18000
export function envelope(rpm,maxTorque,peakKW){
  return rpm===0 ? maxTorque : Math.min(maxTorque,peakKW*1000/(rpm*Math.PI/30))
}

// Bilinear on speed and the original nonuniform signed torque grid.
// The feasible source domain is the intersection of its torque and table limits.
const usable=limitNm.map(t=>Math.min(t,torqueNm.at(-1)))
export {torqueNm}
export function referenceLimit(rpm){
  if(!Number.isFinite(rpm)||rpm<0||rpm>maxSpeed)throw RangeError('电驱图转速越界 '+rpm)
  const x=rpm*13/maxSpeed,i=x===13?12:Math.floor(x),u=x-i
  return usable[i]+u*(usable[i+1]-usable[i])
}
export function driveLossAt(rpm,load,peakKW){
  if(!(Number.isFinite(rpm)&&rpm>=0&&rpm<=maxSpeed&&Number.isFinite(load)&&Math.abs(load)<=1&&Number.isFinite(peakKW)&&peakKW>0))
    throw RangeError('电驱图超出定义域，转速 '+rpm+' r/min，负载 '+load+'，峰值 '+peakKW+' kW')
  const x=rpm*13/maxSpeed,i=x===13?12:Math.floor(x),u=x-i
  const t=(usable[i]+u*(usable[i+1]-usable[i]))*load
  let a=0,b=torqueNm.length-1
  while(b-a>1){
    const m=(a+b)>>1
    if(torqueNm[m]<=t)a=m
    else b=m
  }
  const v=(t-torqueNm[a])/(torqueNm[b]-torqueNm[a])
  const left=lossW[i],right=lossW[i+1]
  const lo=left[a]+v*(left[b]-left[a]),hi=right[a]+v*(right[b]-right[a])
  return (lo+u*(hi-lo))*peakKW/60000
}
export function driveLoss(rpm,torque,maxTorque,peakKW){
  if(!Number.isFinite(maxTorque)||maxTorque<=0)throw RangeError('电机峰值转矩应为正数')
  return driveLossAt(rpm,torque/envelope(rpm,maxTorque,peakKW),peakKW)
}
