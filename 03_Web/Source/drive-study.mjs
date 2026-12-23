// Same-car identification. Every source interval enters exactly one integration bin.
import {solveQR} from './regression.mjs'
function windows(rows){
  const out=[]
  let start=0,net=0,charge=0,km=0,temp=0
  for(let j=1;j<rows.length;j++){
    const a=rows[j-1],b=rows[j],dt=b.time_s-a.time_s
    if(dt>1)throw RangeError('时间缺口超过 1 s，不能作为连续同车试验。位置 '+a.time_s+' s')
    if(Math.abs(b.speed_kmh-a.speed_kmh)>dt*3.6*9.81)throw RangeError('车速跳变超过 1 g，需核查原始行程。位置 '+a.time_s+' s')
    const x=a.pack_kw,y=b.pack_kw
    net+=dt*(x+y)/2
    charge+=dt*(x<=0&&y<=0?-(x+y)/2:x>=0&&y>=0?0:Math.min(x,y)**2/(2*Math.abs(y-x)))
    km+=(a.speed_kmh+b.speed_kmh)*dt/7200
    if('ambient_c' in b)temp+=dt*(a.ambient_c+b.ambient_c)/2
    const from=rows[start],h=b.time_s-from.time_s
    if(h<1&&j!==rows.length-1)continue
    const v0=from.speed_kmh/3.6,v1=b.speed_kmh/3.6,v=(v1+v0)/2
    const ke=(v1*v1-v0*v0)/(2*h)
    out.push({end:b,h,v,features:[1,v,v**3,Math.max(ke,0),Math.min(ke,0)],
      power:net/h,net,charge,km,ambient:temp/h})
    start=j;net=charge=km=temp=0
  }
  return out
}
const sum=(xs,f)=>xs.reduce((v,r)=>v+f(r),0)
const predict=(w,coef)=>w.features.reduce((s,x,j)=>s+x*coef[j],0)

export function calibrateDrive(rows){
  const w=windows(rows)
  if(w.length<6)throw RangeError('整车功率标定需要超过 5 个独立时间窗。')
  const X=w[0].features.map((_,i)=>Float64Array.from(w,r=>Math.sqrt(r.h)*r.features[i]))
  const coef=solveQR(X,Float64Array.from(w,r=>r.power*Math.sqrt(r.h)))
  if(!coef.every(Number.isFinite)||coef[3]<=0||coef[4]<0)throw Error('标定的驱动或回收系数不满足功率方向约束。')
  const trainEnergy=sum(w,r=>r.net)/3600
  let kWh=null,thermal=null
  if('soc_pct' in rows[0]){
    const delta=rows[0].soc_pct-rows.at(-1).soc_pct
    if(delta===0||trainEnergy/delta<=0)throw Error('标定 SOC 变化与净电量不匹配，无法估计有效容量。')
    kWh=100*trainEnergy/delta
  }
  if('pack_c' in rows[0]&&'ambient_c' in rows[0]){
    // Integrated heat balance on the training trip. No temperatures from the test trip enter the fit.
    let a=0,b=0,prev=rows[0].pack_c
    const design=[[],[]],y=[]
    for(const r of w){
      a+=r.h*r.power**2
      b+=r.h*(r.ambient-(r.end.pack_c+prev)/2)
      design[0].push(a);design[1].push(b);y.push(r.end.pack_c-rows[0].pack_c)
      prev=r.end.pack_c
    }
    thermal=solveQR(design,y)
    if(!thermal.every(x=>Number.isFinite(x)&&x>0))throw Error('热平衡标定得到非正参数，需补充温度激励和外部热源信息。')
  }
  return {coef,kWh,thermal,windows:w.length,seconds:rows.at(-1).time_s,trainEnergy}
}

export function checkDrive(model,rows){
  const windowsTest=windows(rows),first=rows[0],last=rows.at(-1),duration=last.time_s
  let net=0,measured=0,recovered=0,measuredCharge=0,sae=0,sse=0,peak=1,km=0,temp=first.pack_c
  const useTemp=model.thermal&&'pack_c' in first&&'ambient_c' in first,useSOC=model.kWh!==null&&'soc_pct' in first
  const samples=[{time_s:0,measured_interval_kw:null,sim_interval_kw:null,error_kw:null,speed_kmh:first.speed_kmh,sim_speed_kmh:first.speed_kmh,
    measured_kwh:0,sim_kwh:0,limit:'',...(useSOC?{soc_pct:first.soc_pct,sim_soc_pct:first.soc_pct}:{}),...(useTemp?{pack_c:temp,sim_pack_c:temp}:{})}]
  for(const w of windowsTest){
    const p=predict(w,model.coef),err=p-w.power
    sae+=Math.abs(err)*w.h;sse+=err**2*w.h
    net+=p*w.h/3600;measured+=w.net/3600;km+=w.km
    recovered+=Math.max(0,-p)*w.h/3600;measuredCharge+=w.charge/3600
    const r={time_s:w.end.time_s,speed_kmh:w.end.speed_kmh,sim_speed_kmh:w.end.speed_kmh,measured_interval_kw:w.power,
      sim_interval_kw:p,error_kw:err,measured_kwh:measured,sim_kwh:net,limit:''}
    if(useSOC){
      r.soc_pct=w.end.soc_pct;r.sim_soc_pct=first.soc_pct-100*net/model.kWh
      if(r.sim_soc_pct<0||r.sim_soc_pct>100)throw Error('预测 SOC 越界于 '+r.time_s+' s，标定模型不适用。')
    }
    if(useTemp){
      const [alpha,beta]=model.thermal
      temp+=(alpha*p*p+beta*(w.ambient-temp))*(-Math.expm1(-beta*w.h))/beta
      r.pack_c=w.end.pack_c;r.sim_pack_c=temp
    }
    samples.push(r)
    if(Math.abs(err)>Math.abs(samples[peak].error_kw))peak=samples.length-1
  }
  const end=samples.at(-1)
  if(km===0)throw RangeError('留出行程没有行驶里程。')
  return {rows:samples,peak,metrics:{duration_s:duration,km,windows:windowsTest.length,rmse_kw:Math.sqrt(sse/duration),mae_kw:sae/duration,
    measured_kwh:measured,sim_kwh:net,relative_pct:measured===0?null:100*(net-measured)/Math.abs(measured),
    measured_kwh100km:100*measured/km,sim_kwh100km:100*net/km,measured_recovered_kwh:measuredCharge,sim_recovered_kwh:recovered,
    recovery_error_kwh:recovered-measuredCharge,end_soc_error_pp:useSOC?end.sim_soc_pct-last.soc_pct:null,end_pack_error_c:useTemp?temp-last.pack_c:null}}
}

export function independentTrips(train,test){
  if(train.length===test.length&&train.every((r,i)=>r.time_s===test[i].time_s&&r.speed_kmh===test[i].speed_kmh&&r.pack_kw===test[i].pack_kw))
    throw RangeError('请选用同车另一趟行程，不可重复使用标定数据。')
  const model=calibrateDrive(train)
  return {model,result:checkDrive(model,test)}
}
