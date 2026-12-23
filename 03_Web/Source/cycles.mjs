import {create,step} from './sim.mjs'
import {CLTC,WLTC} from './cycle-data.mjs'

export const cycles={WLTC,CLTC}

function validateRows(rows) {
  if (rows.length<2) throw RangeError('工况至少需要两个采样点')
  if (rows[0][0]!==0) throw RangeError('工况的首个时间必须是 0 秒')
  for (let i=0;i<rows.length;i++) {
    const [t,v]=rows[i]
    if (!Number.isFinite(t)||i>0&&t<=rows[i-1][0]) throw RangeError('第 '+(i+1)+' 个采样点时间无效，秒数须严格递增')
    if (!Number.isFinite(v)||v<0||v>200) throw RangeError('第 '+(i+1)+' 个采样点的车速应在 0 至 200 km/h 之间')
    if (t>86400) throw RangeError('离线单次工况最长支持 24 小时')
  }
}

export function parseCSV(text) {
  const rows=text.trim().split(/\r?\n/).map((line,i)=>{
    const columns=line.split(',').map(x=>x.trim().replace(/^"(.*)"$/,'$1'))
    if (columns.length!==2||columns.includes('')) throw SyntaxError('CSV 第 '+(i+1)+' 行需提供秒、km/h 两列数字')
    return columns
  })
  if (/^(?:时间|time|t)(?:[ _/（(]*(?:s|秒)[）)]?)?$/i.test(rows[0][0])
    && /^(?:车速|速度|speed|v)(?:[ _/（(]*km\/?h[）)]?)?$/i.test(rows[0][1])) rows.shift()
  const points=rows.map(([t,v])=>[Number(t),Number(v)])
  validateRows(points)
  return points
}

// 目标车速以折线插值，轮端驱动力或制动力不足时保留实际速度误差。
export function runCycle(p,rows,initialPackTemp=p.ambient) {
  validateRows(rows)
  const config={...p,mode:'speed',target:rows[0][1]}
  if(!Number.isFinite(initialPackTemp))throw RangeError('初始包温必须为有限数')
  const s=create(config)
  if(initialPackTemp!==p.ambient){
    s.temp=initialPackTemp
    step(s,config,0)
  }
  const history=[{...s}],warnings=new Set()
  let peakPower=Math.max(0,s.power),maxTemp=s.temp,maxTrackingError=0
  for (let i=1;i<rows.length;i++) {
    const [t,target]=rows[i]
    step(s,config,t-rows[i-1][0],target)
    if (s.limit) warnings.add(s.limit)
    peakPower=Math.max(peakPower,s.power)
    maxTemp=Math.max(maxTemp,s.temp)
    maxTrackingError=Math.max(maxTrackingError,Math.abs(s.speed-target))
    history.push({...s})
  }
  const feasible=maxTrackingError<.01
  if (!feasible) warnings.add('超出车辆能力，结果按实际轨迹统计')
  return {history,last:s,duration:s.t,distance:s.distance,used:s.used,
    recovered:s.recovered,consumption:s.consumption,peakPower,maxTemp,maxTrackingError,
    feasible,limits:[...warnings]}
}
