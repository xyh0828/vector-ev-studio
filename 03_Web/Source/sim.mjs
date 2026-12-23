// EV 01. 参数单位见 06_Documentation/数学模型与假设.md。功率均以 kW 表示。
import {driveLossAt,referenceLimit,torqueNm} from './motor-map.mjs'
import {preparePack,packLimit,polarize,climateLoads,packHeat,remainingKWh} from './pack.mjs'
export const defaults = Object.freeze({
  mode:'speed', target:60, throttle:50, brake:0, steering:0, load:0, grade:0,
  ambient:25, soc:80, split:40, regen:70, flow:12, fan:70, pump:true,
  ratio:9, capacity:100, modules:12, front:150, rear:220, radius:.35,
  wheelbase:2.95, trackF:1.63, trackR:1.64, clearance:.14, charge:120
})
const g=9.81, density=1.225, cd=.24, area=2.3, rollingCoeff=.012, mu=.85
const etaGear=.965, etaMotor=.945, etaInv=.978, eta=etaGear*etaMotor*etaInv
const maxRPM=18000, usage=100/(3.7*216*135/1000)
const omega=rpm=>rpm*Math.PI/30

export function spec(p) {
  if (![8,10,12].includes(p.modules)) throw RangeError('电池应采用 8、10 或 12 个模组')
  const cells=18*p.modules, voltage=cells*3.7, nominal=p.capacity/usage
  const power=p.front+p.rear
  // 示意质量标定。固定结构、动力电池、双电机分别计入整备质量。
  const mass=2100+5*(p.capacity-100)+.4*(power-370)
  return {cells,voltage,nominal,capacity:p.capacity,ah:1000*nominal/voltage,mass,power}
}

export function steer(p) {
  if (p.steering===0) return {left:0,right:0,radius:Infinity}
  const radius=p.wheelbase/Math.tan(p.steering/16*Math.PI/180)
  return {left:Math.atan(p.wheelbase/(radius-p.trackF/2)),
          right:Math.atan(p.wheelbase/(radius+p.trackF/2)),radius:Math.abs(radius)}
}

// 两台电机各自的额定峰值功率决定基速以上的转矩上限。
export function motor(p,rpm) {
  if (!Number.isFinite(rpm)||rpm<0) throw RangeError('转速必须为非负有限数')
  const w=omega(rpm)
  const peak=(P,T)=>rpm>maxRPM ? 0 : w===0 ? T : Math.min(T,P*1000/w)
  const front=peak(p.front,300), rear=peak(p.rear,420)
  return {front,rear,torque:front+rear,power:(front+rear)*w/1000}
}

const inRange=(v,lo,hi)=>Number.isFinite(v)&&v>=lo&&v<=hi
function validate(p,s,dt) {
  if (p.driveModel!==undefined&&!['fixed','map'].includes(p.driveModel)) throw RangeError('未定义的电驱模型')
  if (p.strategy!==undefined&&!['fixed','optimal'].includes(p.strategy)) throw RangeError('未定义的分配策略')
  if(p.heating){
    const {cabinKW,cop,packKW}=p.heating
    if(!inRange(cabinKW,0,8)||!inRange(cop,1,5)||!inRange(packKW,0,8))throw RangeError('供热场景超出设定范围')
  }
  if (!Number.isFinite(dt)||dt<0) throw RangeError('时间步长必须为非负有限秒数')
  if (!['speed','drive','charge'].includes(p.mode)) throw RangeError('未定义的运行模式')
  for (const name of ['target','flow','charge','load']) if (!Number.isFinite(p[name])||p[name]<0) throw RangeError(name+' 不能为负数或空值')
  for (const name of ['radius','wheelbase','ratio','capacity','trackF','trackR','front','rear'])
    if (!(Number.isFinite(p[name])&&p[name]>0)) throw RangeError(name+' 必须为正数')
  for (const name of ['throttle','brake','split','regen','fan'])
    if (!inRange(p[name],0,100)) throw RangeError(name+' 必须在 0 到 100 之间')
  if (!inRange(p.steering,-540,540)||!inRange(p.grade,-20,20)||!inRange(p.ambient,-20,50))
    throw RangeError('转向、坡度或环境温度超出样车范围')
  if (!inRange(s.soc,0,100)||!Number.isFinite(s.speed)||s.speed<0) throw RangeError('SOC 或车速不在物理范围内')
}

export function create(p) {
  const s={t:0,distance:0,speed:p.mode==='speed'?p.target:0,soc:p.soc,
    temp:p.ambient,motorTemp:p.ambient,inverterTemp:p.ambient,
    used:0,recovered:0,charged:0,energyDraw:0,driveLossKWh:0,gearLossKWh:0,frictionKWh:0,
    auxKWh:0,wheelKWh:0,balanceKWh:0,cabinKWh:0,packHeaterKWh:0,unmetHeatKWh:0}
  if(p.cell)preparePack(s,p,spec(p))
  return step(s,p,0)
}

export function currentForPower(kW,U,R) {
  if (!Number.isFinite(kW)||!Number.isFinite(U)||!Number.isFinite(R)||U<=0||R<=0)
    throw RangeError('电池电压和内阻必须为正，功率必须为有限值')
  const D=U*U-4000*R*kW
  if (D<0) throw RangeError('要求的放电功率超过电池等效电路极限')
  return 2000*kW/(U+Math.sqrt(D))
}

function battery(s,q,dt) {
  const x=s.soc/100
  const ocv=q.cells*(3.2+x)
  const resistance=q.cells*.00025*(135/q.ah)*(1+.015*Math.max(0,25-s.temp))
  const Q=q.ah*usage*3600
  const remaining=x*Q
  const depletion=x===0?0:dt===0?Infinity:remaining/dt
  const discharge=Math.min(4.8*q.ah,ocv/(2*resistance),depletion)
  const cold=Math.min(1,Math.max(0,(s.temp+10)/20))
  const charge=Math.min(2.4*q.ah*cold*Math.min(1,(1-x)*10),dt===0?Infinity:(1-x)*Q/dt)
  return {ocv,resistance,Q,remaining,depletion,discharge,maxOut:discharge*(ocv-discharge*resistance)/1000,
    maxIn:charge*(ocv+charge*resistance)/1000}
}
function thermal(s,p,q,dt) {
  s.removed=0
  const cooling=p.cell?packHeat(s,p,q,dt):p.pump ? Math.min(1,p.flow/24)*(.3+.7*p.fan/100) : 0
  // 代理图仅给出电机与逆变器合计损耗。按原固定效率模型正/反向损耗比例分热。
  const motorWeight=s.torque>=0 ? (1-etaMotor)*etaInv : 1-etaMotor
  const motorLoss=s.driveLossKW*motorWeight/(1-etaMotor*etaInv)
  const invLoss=s.driveLossKW-motorLoss
  s.generated=s.heat+motorLoss+invLoss+s.packHeaterKW
  function net(key,loss,C,natural,forced) {
    const out=(s[key]-p.ambient)*(natural+forced*cooling)
    s[key]+=(loss-out)*dt/C
    s.removed+=out
  }
  if(!p.cell)net('temp',s.heat+s.packHeaterKW,q.capacity*4.5,.016,.65)
  net('motorTemp',motorLoss,72,.05,1.2)
  net('inverterTemp',invLoss,24,.018,.62)
}

function splitLimit(front,rear,share) {
  if (share===0) return rear
  if (share===1) return front
  return Math.min(front/share,rear/(1-share))
}

// 给定转速和总转矩，查表损耗是前轴转矩的分段线性函数。
// 枚举可行区间端点和前后轴插值折点，另保留原分配以确定平坦区间的优先解。
function allocate(p,rpm,torque) {
  const {front,rear}=motor(p,rpm)
  const t=Math.abs(torque), sign=Math.sign(torque)
  if (t>front+rear) return null
  let best=null
  function consider(f,r) {
    if (f<0||r<0||f>front||r>rear) return
    const a=driveLossAt(rpm,sign*f/front,p.front)
    const b=driveLossAt(rpm,sign*r/rear,p.rear)
    if (!best||a+b<best.loss) best={share:f/t,front:sign*f,rear:sign*r,a,b,loss:a+b}
  }
  const fixed=t*(p.split/100)
  consider(fixed,t-fixed)
  if (p.strategy!=='optimal') return best
  if (t===front+rear) {
    consider(front,rear)
    return best
  }
  if (t>=rear) consider(t-rear,rear)
  else consider(0,t)
  if (t>=front) consider(front,t-front)
  else consider(t,0)
  const ref=referenceLimit(rpm)
  for (const node of torqueNm) {
    const load=sign*node/ref
    if (load<=0||load>=1) continue
    const f=load*front, r=load*rear
    if (f<t&&t-f<rear) consider(f,t-f)
    if (r<t&&t-r<front) consider(t-r,r)
  }
  return best
}

// 求力边界时同时重算步内平均转速、轴端包络及直流功率。回收不足由摩擦制动补偿。
function mappedForce(p,b,aux,v,h,road,meq,force,brake,regen) {
  const braking=brake>0, demand=braking?regen:force
  const vmax=omega(maxRPM)*p.radius/p.ratio
  // 单步最小使能功率取极限 f→0+ 时的双电机空载值。电量不足时不发转矩命令。
  if (!braking) {
    const rpm=(v+Math.max(0,v-h*road/meq))/2/vmax*maxRPM
    if (rpm>maxRPM) return {point:null,limit:'电机转速达上限'}
    const idle=driveLossAt(rpm,0,p.front)+driveLossAt(rpm,0,p.rear)
    if (b.maxOut<=idle+aux) return {point:null,limit:'电池可用功率不足以使能电机'}
  }
  function evaluate(f) {
    const acc=((braking?-brake:f)-road)/meq
    const end=Math.max(0,v+h*acc)
    const rpm=((v+end)/2/vmax)*maxRPM
    const t=(braking?-f*etaGear:f/etaGear)*p.radius/p.ratio
    const axes=allocate(p,rpm,t)
    if (!axes) return null
    const electrical=t*omega(rpm)/1000+axes.loss
    return {f,rpm,axes,electrical,allowed:braking ? electrical+aux>=-b.maxIn : electrical+aux<=b.maxOut}
  }
  let point=evaluate(demand)
  let reason=''
  if (!point?.allowed) {
    let rejected=point
    let lo=0,hi=demand
    point=null
    for (;;) {
      const mid=(lo+hi)/2
      if (mid===lo||mid===hi) break
      const test=evaluate(mid)
      if (test?.allowed) {lo=mid;point=test}
      else {hi=mid;rejected=test}
    }
    if (braking) reason='回收受限，机械补偿'
    else if (!rejected) reason='电机输出受限'
    else {
      reason='电池放电功率受限'
      if (point) point.powerLimited=true
    }
  }
  if (braking&&point&&point.electrical>=0) return {point:null,limit:'回收净发电不足，机械制动'}
  return {point,limit:reason}
}

// 单步。cycleTarget 为速度轨迹反算工况的步末目标，km/h。
function integrate(s,p,q,h,cycleTarget) {
  const cycle=cycleTarget!==undefined, charge=!cycle&&p.mode==='charge'
  const M=q.mass+p.load, meq=M*1.04
  const angle=Math.atan(p.grade/100), normal=M*g*Math.cos(angle)
  const split=p.split/100, v=s.speed/3.6, cmd=cycle?cycleTarget:p.target
  const mapped=p.driveModel==='map', optimize=mapped&&p.strategy==='optimal'
  const dyn=!cycle&&p.mode==='drive'
  let requested
  const b=p.cell?packLimit(s,p,q,h):battery(s,q,h)
  const rolling=rollingCoeff*normal, slope=M*g*Math.sin(angle)
  const air=.5*density*cd*area*v*v, road=air+rolling+slope
  const maxGrip=normal*mu
  let aux=Math.min(b.maxOut,.45+(p.pump ? p.flow*.009 : 0)+p.fan*.002)
  s.packHeaterKW=s.cabinElectricKW=0
  if(p.cell&&!charge)aux=climateLoads(s,p,b,h)
  if(p.cell&&charge)s.coolingKW=0
  if(p.heating&&!charge){
    const {cabinKW,cop,packKW}=p.heating
    // Priority: base loads, cabin, pack. Heater cycles off at the model's full charge-acceptance temperature.
    const withCabin=Math.min(b.maxOut,aux+cabinKW/cop)
    const total=Math.min(b.maxOut,withCabin+(s.temp<10?packKW:0))
    s.cabinElectricKW=withCabin-aux
    s.packHeaterKW=total-withCabin
    if(withCabin<aux+cabinKW/cop)s.unmetHeatKWh+=(cabinKW-s.cabinElectricKW*cop)*h/3600
    s.cabinKWh+=s.cabinElectricKW*h/3600
    s.packHeaterKWh+=s.packHeaterKW*h/3600
    aux=total
  }
  const maxShaft=optimize?q.power:splitLimit(p.front,p.rear,split)
  const batteryShaft=(b.maxOut-aux)*etaMotor*etaInv
  const wheelWatts=1000*etaGear*(mapped?maxShaft:Math.min(maxShaft,batteryShaft))
  const torqueBound=(optimize?720:splitLimit(300,420,split))*p.ratio*etaGear/p.radius
  // 驱动力 F 在一步中的平均轮速所需功率为 F*(u+c*F)。
  const c=h/(2*meq), u=v-c*road
  const powerBound=wheelWatts===0 ? 0 : c===0 ? (v===0?Infinity:wheelWatts/v)
    : u<0 ? (Math.sqrt(u*u+4*c*wheelWatts)-u)/(2*c)
    : 2*wheelWatts/(u+Math.sqrt(u*u+4*c*wheelWatts))
  const vmax=omega(maxRPM)*p.radius/p.ratio
  // 长下坡时，即使完全松开踏板也可能超转。允许限速器请求负轮端力。
  const rpmBound=h===0 ? (v>=vmax?road:Infinity) : road+(vmax-v)*meq/h
  const forward=Math.min(torqueBound,powerBound,maxGrip)
  let force=0, brake=0, regen=0, limit='', parked=charge, point=null
  if (charge) {
    if (p.charge>b.maxIn) limit=s.soc===100?'电池已满':s.temp<=-10?'低温禁充':'电池充电功率受限'
  } else {
    let need
    if (dyn) {
      const pedal= Math.min(torqueBound,v===0?Infinity:1000*maxShaft*etaGear/v)*p.throttle/100
      need=p.brake>0 ? -maxGrip*p.brake/100 : pedal
    } else {
      need=road+(h>0?(cmd/3.6-v)*meq/h:0)
    }
    requested=need
    if (need>rpmBound && rpmBound<=forward) {
      need=rpmBound
      limit='电机转速达上限'
    }
    if (need>0) {
      force=Math.min(need,forward)
      if (need>forward) {
        if (b.maxOut<=aux) limit='电池可用电量不足'
        else if (forward===maxGrip) limit='轮胎附着受限'
        else if (!mapped&&forward===powerBound&&wheelWatts<1000*etaGear*maxShaft) limit='电池放电功率受限'
        else if (!dyn) limit='电机输出受限'
      }
    } else {
      brake=Math.min(-need,maxGrip)
      if (-need>maxGrip) limit='制动力超过附着上限'
    }
    parked=v===0&&(dyn ? force===0&&(brake>0||road>=0) : cmd===0)
    if (parked) {
      force=0
      brake=0
      if (!dyn) limit=''
    }
    if (!limit&&dyn&&v===0&&force>0&&force<=road) limit='驱动力不足以克服起步阻力'
    if (brake>0&&v>0&&v<=vmax) {
      const regenWatts=1000/etaGear*(mapped?maxShaft:Math.min(maxShaft,(b.maxIn+aux)/(etaMotor*etaInv)))
      const requested=brake*p.regen/100*Math.min(1,v/2)
      const permitted=Math.min(torqueBound/(etaGear*etaGear),regenWatts/Math.max(v,u))
      regen=b.maxIn===0 ? 0 : mapped?requested:Math.min(requested,permitted)
      if (!limit&&requested>regen) limit=s.soc===100?'电池已满，机械制动':'回收受限，机械补偿'
    }
  }
  if (mapped&&(force>0||regen>0)) {
    const result=mappedForce(p,b,aux,v,h,road,meq,force,brake,regen)
    point=result.point
    if (result.limit&&!limit) limit=result.limit
    if (brake>0) regen=point?.f??0
    else {
      force=point?.f??0
      if (v===0&&force<=road) {
        parked=true
        point=null
        force=0
        if (!limit) limit='驱动力不足以克服起步阻力'
      }
    }
  }
  const acceleration=parked ? 0 : (force-brake-road)/meq
  // A feasible commanded stop ends exactly at the sample boundary. Reintegrating
  // this constraint leaves a floating residual that incorrectly enables the motors.
  const stop=cycle&&h>0&&cmd===0&&force-brake===requested
  const end=parked||stop ? 0 : Math.max(0,v+h*acceleration)
  const moving=acceleration<0&&end===0&&!stop ? -v/acceleration : h
  const ds=moving*(v+end)/2
  const meanSpeed=h===0?v:ds/h
  const torque=(force/etaGear-regen*etaGear)*p.radius/p.ratio
  const wheelRPM=end*30/(Math.PI*p.radius)
  const rpm=wheelRPM*p.ratio
  const shaft=torque*meanSpeed*p.ratio/p.radius/1000
  const duty=h>0?moving/h:1
  const share=point?point.axes.share:split
  const fixedLoss=shaft>=0 ? shaft*(1/(etaMotor*etaInv)-1) : -shaft*(1-etaMotor*etaInv)
  const frontLossKW=point?point.axes.a*duty:fixedLoss*share
  const rearLossKW=point?point.axes.b*duty:fixedLoss*(1-share)
  const driveLossKW=frontLossKW+rearLossKW
  const tractionPower=point&&force>0?point.electrical*duty:force*meanSpeed/(1000*eta)
  const regenPower=point&&regen>0?-point.electrical*duty:regen*meanSpeed*eta/1000
  const requestedPower=charge ? (b.maxIn===0||p.charge===0?0:-Math.min(p.charge,b.maxIn)):tractionPower-regenPower+aux
  // 如果当前可用安秒数构成功率上限，直接用同一电荷约束确定耗尽事件。
  // 勿将极限点功率反解两次再相减，避免把零电量算成负余量。
  const fullDischarge=force>0 && moving===h && (mapped?point.powerLimited:
    force===powerBound && batteryShaft<=maxShaft)
  const empty=b.depletion===b.discharge && h>0 && (requestedPower===b.maxOut||fullDischarge)
  const power=empty?b.maxOut:requestedPower
  const current=empty?b.depletion:currentForPower(power,b.ocv,b.resistance)
  const voltage=b.ocv-current*b.resistance
  const heat=p.cell?polarize(s,b,current,h):current*current*b.resistance/1000
  if (h>0) s.soc=empty ? 0 : (b.remaining-current*h)/b.Q*100
  if (!inRange(s.soc,0,100)) throw RangeError('积分后 SOC 超出电荷边界 '+s.soc)
  s.t+=h
  s.distance+=ds
  s.used+=Math.max(0,power)*h/3600
  if (charge) s.charged-=power*h/3600
  else {
    s.recovered+=Math.max(0,-power)*h/3600
    s.energyDraw+=(p.cell?current*b.raw/1000:power+heat)*h/3600
    if(p.cell){
      s.regenElectricKWh+=regenPower*h/3600
      s.brakingKWh+=brake*ds/3.6e6
    }
    s.driveLossKWh+=driveLossKW*h/3600
    s.wheelKWh+=(force-regen)*ds/3.6e6
    s.gearLossKWh+=(force*(1/etaGear-1)+regen*(1-etaGear))*ds/3.6e6
    s.frictionKWh+=(brake-regen)*ds/3.6e6
    s.auxKWh+=aux*h/3600
    s.balanceKWh=s.used-s.recovered-(s.wheelKWh+s.driveLossKWh+s.gearLossKWh+s.auxKWh)
  }
  const x=s.soc/100
  const energy=p.cell?remainingKWh(s.soc,s.usableKWh):q.capacity*x*(3.2+.5*x)/3.7
  const consumption=s.distance>0 ? 1e5*(s.used-s.recovered)/s.distance
    : end>0 ? power*100/(end*3.6) : null
  const chemical=s.distance>0 ? 1e5*s.energyDraw/s.distance
    : end>0 ? (power+heat)*100/(end*3.6) : null
  Object.assign(s,{mode:p.mode,target:cmd,speed:end*3.6,acc:h>0?(end-v)/h:v===0?Math.max(0,acceleration):acceleration,
    rpm,wheelRPM,torque,frontTorque:point?point.axes.front:torque*split,rearTorque:point?point.axes.rear:torque*(1-split),
    frontPower:shaft*share,rearPower:shaft*(1-share),mapRPM:point?point.rpm:null,
    actualSplit:torque===0?null:100*share,frontLossKW,rearLossKW,driveLossKW,
    power,auxPower:charge?0:aux,tractionPower,regenPower,voltage,current,
    ocv:p.cell?b.raw:b.ocv,resistance:p.cell?b.r0:b.resistance,heat,energy,consumption,
    range:chemical>0?energy*100/chemical:null,
    air,rolling:parked?0:rolling,slope,driveForce:force,brakeForce:brake,
    regenForce:regen,frictionForce:brake-regen,limit,
    status:charge?'直流充电':regen>0?'制动回收':brake>0?'机械制动':force>0?'驱动':end>0?'滑行':'驻车'})
  thermal(s,p,q,h)
}

// 执行全量 dt，不丢帧。轨迹回放时对单个采样区间做匀加速度插值。
export function step(s,p,dt,target) {
  validate(p,s,dt)
  const q=spec(p)
  const count=Math.max(1,Math.ceil(dt/(p.cell?p.cell.step:.05))), h=dt/count
  const original=s.target
  if (target===undefined) {
    if (p.mode==='charge') s.speed=0
    if (p.mode==='speed'&&(s.mode!==p.mode||p.target!==s.target)) s.speed=p.target
  }
  const endTime=s.t+dt
  let notice=''
  for(let i=1;i<=count;i++) {
    const command=target===undefined?undefined:original+(target-original)*(i/count)
    integrate(s,p,q,h,command)
    if (s.limit) notice=s.limit
  }
  s.t=endTime
  s.limit=notice
  return s
}

export function launchTime(params) {
  const p={...params,soc:80,mode:'drive',throttle:100,brake:0,grade:0,steering:0}
  const launch=create(p)
  let accel=null
  while (launch.t<60 && launch.speed<100) {
    const speed=launch.speed
    step(launch,p,.05)
    if (launch.speed>=100) accel=launch.t-.05+.05*(100-speed)/(launch.speed-speed)
    if (launch.acc<=0) break
  }
  return accel
}

export function compare(params) {
  const accel=launchTime(params)
  const p={...params,soc:80,mode:'speed',target:20,throttle:100,brake:0,grade:0,steering:0}
  const q=spec(p)
  let lo=0,hi=mu
  const v=20/3.6, M=q.mass+p.load
  const tractive=create({...p,mode:'drive'})
  tractive.speed=20
  step(tractive,{...p,mode:'drive'},0)
  for (let i=0;i<30;i++) {
    const mid=(lo+hi)/2
    const normal=M*g/Math.hypot(1,mid)
    const required=(mid+rollingCoeff)*normal+.5*density*cd*area*v*v
    if (required<=Math.min(mu*normal,tractive.driveForce)) lo=mid
    else hi=mid
  }
  p.target=60
  const cruise=create(p)
  step(cruise,p,600)
  const valid=!cruise.limit
  p.mode='charge'
  p.soc=40
  const charging=create(p)
  step(charging,p,600)
  return {mass:q.mass,capacity:q.capacity,power:q.power,accel,
    grade:lo*100,consumption:valid?cruise.consumption:null,
    range:valid ? q.capacity*(cruise.distance/1000)/cruise.energyDraw:null,
    temp:charging.temp,chargeLimit:charging.limit}
}
