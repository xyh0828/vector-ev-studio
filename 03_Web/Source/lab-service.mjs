const token=document.querySelector('meta[name="ev-session"]')?.content
export const local=!!token
const pause=ms=>new Promise(done=>setTimeout(done,ms))
async function call(path,req){
 const res=await fetch('/research/'+path,{headers:{'X-EV-Session':token,'Content-Type':'application/json'},
   ...(req?{method:'POST',body:JSON.stringify(req)}:{})})
 if(!res.headers.get('Content-Type')?.includes('application/json'))throw Error('科研服务返回 HTTP '+res.status+'，请检查数据大小和网页会话。')
 const data=await res.json()
 if(!res.ok)throw Error(data.error)
 return data
}

export async function status(){return call('job')}
export async function poll(id,progress){
 for(;;){
   const job=await call('job?id='+id)
   progress(job)
   if(job.state==='cancelled')return null
   if(job.state==='error')throw Error(job.error)
   if(job.state==='done')return job.report
   await pause(220)
 }
}

export function experiment(req,progress){
 if(local){
   const launch=call('jobs',req)
   return {result:launch.then(job=>poll(job.id,progress)),cancel:async()=>call('cancel/'+(await launch).id,{})}
 }
 const url=URL.createObjectURL(new Blob([__LAB_WORKER__],{type:'text/javascript'}))
 const worker=new Worker(url)
 URL.revokeObjectURL(url)
 let cancel
 const start=performance.now()
 const result=new Promise((resolve,reject)=>{
    cancel=()=>resolve(null)
    worker.onmessage=({data})=>{
       if(data.progress)progress(data.progress)
       else if(data.error)reject(Error(data.error))
       else resolve({request:req,result:data.result,seconds:(performance.now()-start)/1000})
    }
    worker.onerror=e=>reject(Error(e.message))
    worker.postMessage({mode:'advanced',req})
 }).finally(()=>worker.terminate())
 return {result,cancel}
}
export const resume=(id,progress)=>({result:poll(id,progress),cancel:()=>call('cancel/'+id,{})})
