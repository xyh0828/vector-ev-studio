import {controlStudy,cellStudy,winterStudy,replay} from './runs.mjs'
import {cycles,runCycle} from './cycles.mjs'
import {scan,classify} from './experiments.mjs'
self.onmessage=({data:{mode,p,key,req,compare,rows}})=>{
  try{
    if(mode==='advanced'){
      const fn={control:controlStudy,cell:cellStudy,winter:winterStudy}[req.kind]
      const result=fn(req,(label,done,total)=>postMessage({progress:{label,done,total}}))
      postMessage({result})
    }else if(mode==='replay'){
      function one(strategy){
        const {summary:r,history}=replay({...req,strategy})
        const last=history.at(-1)
        return {history,last,duration:last.t,used:r.used,recovered:r.recovered,consumption:r.kWh100,
          feasible:r.feasible,maxTrackingError:r.maxError,firstError:r.firstError,summary:r}
      }
      postMessage({fixed:one(compare),optimal:one(req.strategy)})
    }else if(mode==='scan'){
      const rows=[]
      for(const row of scan(p,key)){
        rows.push(row)
        postMessage({progress:rows.length})
      }
      postMessage({rows:classify(rows)})
    }else{
      const fixed=runCycle({...p,strategy:'fixed'},rows||cycles[key])
      const optimal=runCycle({...p,strategy:'optimal'},rows||cycles[key])
      postMessage({fixed,optimal})
    }
  }catch(e){postMessage({error:e.message})}
}
