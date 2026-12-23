import {motor} from './sim.mjs'
import {driveLossAt} from './motor-map.mjs'

// The reference is the causal instantaneous allocator evaluated on the requested cycle.
// We optimize a finite set of axle commands in this reference, then re-simulate from t=0.
export function stages(p,history,intervals){
  if(!Number.isInteger(intervals)||intervals<2||intervals>40)throw RangeError('分配网格需在 2–40 份之间')
  return history.slice(1).map((s,index)=>{
    const dt=s.t-history[index].t
    const states=[]
    if(s.torque===0)states.push({split:p.split,f:0,r:0,loss:0})
    else {
      const rpm=s.mapRPM,{front,rear}=motor(p,rpm)
      for(let j=0;j<=intervals;j++){
        const f=s.torque*j/intervals,r=s.torque-f
        if(Math.abs(f)>front||Math.abs(r)>rear)continue
        const loss=driveLossAt(rpm,f/front,p.front)+driveLossAt(rpm,r/rear,p.rear)
        states.push({split:100*j/intervals,f,r,loss})
      }
    }
    if(!states.length)throw RangeError(s.t+' s 分配网格没有可行点，检查转矩包络与网格分辨率。')
    return {states,dt,t:s.t}
  })
}
const rest={f:0,r:0}
function edge(a,b,dt,rate,penalty){
  const df=a.f-b.f,dr=a.r-b.r
  if(Math.max(Math.abs(df),Math.abs(dr))>rate*dt)return Infinity
  return b.loss*dt+penalty*(df*df+dr*dr)/(1e4*dt)
}

// Layered shortest path. The predecessor is the actual previous axle command.
export function solveWindow(graph,start,end,initial,rate,penalty){
  let prev=[initial],cost=[0]
  const trace=[]
  for(let k=start;k<end;k++){
    const {states,dt,t}=graph[k],parents=[],next=[]
    for(const b of states){
      let best=Infinity,ix=-1
      for(let j=0;j<prev.length;j++){
        const v=cost[j]+edge(prev[j],b,dt,rate,penalty)
        if(v<best){best=v;ix=j}
      }
      next.push(best);parents.push(ix)
    }
    if(!next.some(Number.isFinite))throw RangeError(t+' s 前后轴转矩变化率约束不可行，请检查限值和工况。')
    trace.push(parents);prev=states;cost=next
  }
  const total=Math.min(...cost),path=[]
  let ix=cost.indexOf(total)
  for(let k=end-1;k>=start;k--){
    path[k-start]=graph[k].states[ix]
    ix=trace[k-start][ix]
  }
  return {path,total}
}

export function plan(graph,{rate,penalty,horizon},mpc=false){
  if(!Number.isFinite(rate)||rate<=0||!Number.isFinite(penalty)||penalty<0||
     !Number.isInteger(horizon)||horizon<1||horizon>30)throw RangeError('转矩变化率须为正，平顺代价非负，预测步数为 1–30。')
  if(!mpc)return solveWindow(graph,0,graph.length,rest,rate,penalty)
  let prev=rest,total=0
  const path=[]
  for(let k=0;k<graph.length;k++){
    const {path:[first]}=solveWindow(graph,k,Math.min(graph.length,k+horizon),prev,rate,penalty)
    total+=edge(prev,first,graph[k].dt,rate,penalty)
    path.push(first)
    prev=first
  }
  return {path,total}
}

export function axleRule(s,p){
  if(!s.torque)return p.split
  if(s.torque<0)return 55
  if(s.torque>280)return 42
  return s.mapRPM<5000?30:45
}
