import {icon,toast} from './ui.mjs'
import {topics,formHTML,request,preview} from './lab-forms.mjs'
import {display,method,printLab} from './lab-results.mjs'
import {experiment,local,status,resume} from './lab-service.mjs'
import {mountValidation} from './validation.mjs'

const tabs=()=>document.querySelectorAll('#researchMenu button')
const name={fixed:'固定比例',rule:'规则分配',optimal:'瞬时最优',dp:'动态规划',mpc:'预测控制',grid:'网格复算'}
export function analysisDesk(get,apply,replay,scan,winter,stop){
 const host=document.createElement('section')
 host.id='labDesk'
 host.hidden=true
 document.querySelector('main').append(host)
 const panels=new Map()
 let active='',running=null
 const area=document.getElementById('experiment'),stage=document.getElementById('stage')
 function close(){
   active='';host.hidden=true;area.inert=stage.inert=false
   document.body.classList.remove('analysisOpen')
 }
 function show(k){
   stop()
   for(const tab of tabs()){
     tab.classList.toggle('on',tab.dataset.lab===k)
     tab.setAttribute('aria-pressed',tab.dataset.lab===k)
   }
   if(k==='replay'){close();return}
   host.parentElement.scrollTop=0
   active=k;area.inert=stage.inert=true
   host.hidden=false;document.body.classList.add('analysisOpen')
   if(!panels.has(k))build(k)
   for(const [key,box] of panels)box.hidden=key!==k
 }
 function busy(){
   for(const tab of tabs())tab.classList.toggle('calculating',tab.dataset.lab===running?.key)
   for(const [k,box] of panels){
     const form=box.querySelector('form.labForm')
     if(!form)continue
     for(const e of form.elements)if(e.dataset.action!=='cancel')e.disabled=!!running||(k==='optimize'&&!local&&e.dataset.action==='run')
     form.querySelector('[data-action="cancel"]').hidden=running?.key!==k
   }
 }
 function build(k){
   const box=document.createElement('section')
   panels.set(k,box)
   host.append(box)
   box.className='labSheet'
   const [title,subtitle]=topics[k]
   const head=`<div class="labTop"><div><h1>${title}</h1><p>${subtitle}</p></div><span>${local?'本地科研服务':'单文件离线版'}</span></div>`
   if(k==='validation'){
     box.classList.add('labValidation')
     box.innerHTML=`<article>${head}<div id="validatePanel"></div></article>`
     box.querySelector('.labTop').insertAdjacentHTML('beforeend','<div id="validationTools"><button disabled>打印报告</button></div>')
     const print=box.querySelector('#validationTools button'),panel=box.querySelector('#validatePanel')
     mountValidation(panel,get(),ready=>print.disabled=!ready)
     print.onclick=()=>printLab(panel,title)
     return
   }
   box.innerHTML=`<section class="labSettings"></section>
     <article>${head}<button class="labToggle" aria-expanded="false">${icon('sliders')} 实验设置</button>
     <div class="labMessage" role="status" aria-live="polite"></div><div class="labOutput"></div></article>`
   let base,form,csv
   const find=s=>box.querySelector(s),out=find('.labOutput'),msg=find('.labMessage')
   const field=key=>form.elements.namedItem(key)
   const btn=key=>find('[data-action="'+key+'"]')
   function mobile(open){
     const wasOpen=box.classList.contains('settingsOpen')
     box.classList.toggle('settingsOpen',open)
     find('.labToggle').setAttribute('aria-expanded',open)
     if(open)find('.labDone').focus()
     else {
       if(wasOpen)find('.labToggle').focus()
       find('article').scrollTop=0
     }
   }
   box.addEventListener('keydown',e=>{
     if(e.key==='Escape'&&box.classList.contains('settingsOpen')){
        e.stopPropagation()
        mobile(false)
     }
   })
   find('.labToggle').onclick=()=>mobile(!box.classList.contains('settingsOpen'))
   function note(t,error=false){
     msg.classList.toggle('error',error)
     msg.textContent=t
   }
   function progress({label,done,total,state}){
     note((name[label]||label||'计算中')+'　'+(total?done+' / '+total:''))
     const bar=document.createElement('progress')
     if(total){bar.max=total;bar.value=done}
     msg.append(bar)
     btn('cancel').disabled=state==='saving'
   }
   function clear(){
     note('')
     out.replaceChildren()
   }
   function start(){
     clear()
     const offline=k==='optimize'&&!local
     out.innerHTML=`<div class="labBand"><h3>工况预览</h3><span>输入数据</span></div>${preview(field('key').value,csv)}
     <div class="labIntro"><h3>${offline?'多目标求解需要本地计算服务':'实验方法'}</h3>
     ${offline?'<p>双击 07_Engineering 中的「启动科研版.cmd」运行 NSGA-II。离线页面可直接做 12 组离散扫描。</p>':''}
     ${method(k)}</div>`
   }
   function record(report){
     const q=report.request
     clear()
     display(out,report,{
       title,
       replay(x){
         const run={...q,strategy:k==='control'||k==='winter'?x.id:'fixed',options:{...q.options,repeat:false}}
         if(k==='cell')run.options.order=Number(x.id.slice(2))
         if(k==='optimize')run.p={...q.p,...x.design}
         replay(run,x.label||x.id)
       },
       verify(x){return submit({...q,kind:'verify',p:{...q.p,...x.design}})},
       apply(x){
         const {open,...p}=q.p
         apply({...p,...x.design,driveModel:'map',strategy:'fixed'})
         toast(x.id+' 已应用至工程。Blender 连接时按自动推送设置同步。')
       }
     })
   }
   async function submit(q,id){
     if(running)throw Error('请等待当前实验结束或取消后再运行。')
     const verify=q.kind==='verify'
     if(!verify){mobile(false);clear()}
     const work=id?resume(id,progress):experiment(q,progress)
     running={key:k,...work}
     btn('cancel').disabled=false
     busy();note('正在提交实验…')
     try{
       const report=await work.result
       note('')
       if(verify)return report
       if(report){
         if(id){
           const q=report.request
           reset(q.p);csv=q.csv
           for(const input of form.elements){
              const key=input.name
              if(!key||key==='csv')continue
              const value=key==='key'?q.key:q.options[key]??q.search?.[key]??q.p[key]
              if(input.type==='checkbox')input.checked=value
              else input.value=value
           }
           find('.labFile').hidden=q.key!=='CSV'
           if(q.key==='CSV')find('.labFile').firstChild.textContent='已载入归档中的时间车速数据'
         }
         record(report)
       }
       else note('任务已取消，未生成本次实验结果。')
       if(active!==k)toast(title+(report?'已完成':'已取消'))
     }finally{running=null;busy()}
   }
   function error(e){clear();note('实验未完成　'+e.message,true);mobile(false)}
   function reset(snapshot=get()){
     base={...snapshot};csv=null
     find('.labSettings').innerHTML=`<button class="labDone" aria-label="收起实验设置">${icon('down')} 收起</button>${formHTML(k,base)}`
     find('.labDone').onclick=()=>mobile(false)
     form=find('form')
     btn('restore').onclick=()=>reset()
     form.onsubmit=e=>{
       e.preventDefault()
       try{submit(request(form,k,base,csv)).catch(error)}catch(e){error(e)}
     }
     form.oninput=e=>{
       if(e.target===field('csv'))return
       clear()
       if(e.target===field('key')){
          find('.labFile').hidden=field('key').value!=='CSV'
          csv=null;field('csv').value=''
          start()
       }else note('设置已修改，重新运行以计算当前方案。')
     }
     field('csv').onchange=async()=>{
       try{
         const file=field('csv').files[0]
         if(!file)return
         csv=await file.text()
         start()
       }catch(e){error(e)}
     }
     btn('cancel').onclick=async()=>{
        try{await running.cancel()}catch(e){note(e.message,true)}
     }
     if(btn('legacy'))btn('legacy').onclick=()=>{
       if(!form.reportValidity())return
       if(field('key').value==='CSV'){note('原版对照仅支持 WLTC 与 CLTC-P。',true);mobile(false);return}
       const p={...base,mode:'speed',driveModel:'map',strategy:'fixed',ambient:+field('ambient').value,
         soc:+field('soc').value,regen:+field('regen').value}
       if(field('split'))p.split=+field('split').value
       if(k==='optimize')scan(p,field('key').value)
       else winter(p,field('key').value)
     }
     start();busy()
   }
   reset()
   if(local)status().then(job=>{
     if(job.kind!==k||running||job.state==='cancelled'||job.state==='error')return
     if(job.state==='done'){
       const b=document.createElement('button')
       b.textContent='载入本机最近结果　'+job.id.slice(0,15)
       b.onclick=()=>submit({kind:k},job.id).catch(error)
       msg.append(b)
     }else submit({kind:k},job.id).catch(error)
   }).catch(e=>note(e.message,true))
 }
 for(const b of tabs())b.onclick=()=>show(b.dataset.lab)
 window.addEventListener('ev-disconnected',()=>{
   for(const box of panels.values())for(const el of box.querySelectorAll('.labForm button'))el.disabled=true
 })
 return {show,close,get active(){return active!==''}}
}
