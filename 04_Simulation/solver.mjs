// One process per local experiment. stdin/stdout carry line-delimited JSON only.
import {createInterface} from 'node:readline'
import {inputs,simulate,controlStudy,cellStudy,winterStudy,replay} from '../03_Web/Source/runs.mjs'
import {launchTime} from '../03_Web/Source/sim.mjs'

const send=msg=>process.stdout.write(JSON.stringify(msg,(k,v)=>{
  if(typeof v==='number'&&!Number.isFinite(v))throw RangeError('无效计算结果 '+k)
  return v
})+'\n')
const progress=(label,done,total)=>send({progress:{label,done,total}})
let req,base
for await(const line of createInterface({input:process.stdin})){
  try{
    const msg=JSON.parse(line)
    if(msg.op==='init'){
      req=msg.request
      if(req.kind==='optimize'){base=inputs(req);send({result:{ready:true}})}
      else{
        const fn={control:controlStudy,cell:cellStudy,winter:winterStudy,replay:replay}[req.kind]
        if(!fn)throw RangeError('未知实验')
        send({result:fn(req,progress)})
      }
    }else if(msg.op==='evaluate'){
      const p={...base.model,...msg.design}
      const {summary}=simulate(p,base.path,req.options,{keep:false})
      send({result:{...summary,accel:launchTime(p)}})
    }else throw RangeError('未知计算命令')
  }catch(e){send({error:e.message,details:e.stack})}
}
