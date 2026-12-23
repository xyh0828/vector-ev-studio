import {$,icon,saveCSV,modal,download,fill,toast} from './ui.mjs'
import {mapChart,timeChart,frontier,nearestSample} from './lab-charts.mjs'
import {mapSource,mapURL} from './motor-map.mjs'
import {winterDialog} from './winter.mjs'
import {curves} from './lab-figures.mjs'
import {analysisDesk} from './lab-ui.mjs'
import {parseCSV} from './cycles.mjs'
import {strategies,winterModels} from './runs.mjs'

const fmt=(x,d=2)=>Number.isFinite(x)?x.toFixed(d):'—'
const metric=(name,value,unit)=>`<div><span>${name}</span><strong>${value} <small>${unit}</small></strong></div>`
const ctrl=(id,title,value,min,max,unit)=>`<label class="lx-field"><span>${title} · ${unit}</span><input type="number" id="${id}" min="${min}" max="${max}" step="any" required value="${value}"></label>`
const pair=(k,v)=>`<div class="row"><span>${k}</span><b>${v}</b></div>`

export function installResearch(v,get,apply,seek3D){
 const root=document.createElement('div')
 root.id='experiment'
 document.querySelector('main').append(root)
 const overlay=document.createElement('div')
 overlay.id='eventOverlay'
 $('stage').append(overlay)
 const frameInfo=$('frameInfo')
 let task,current,results,config,cycle,point,paintMap,paintCursor,scanRows,timer,advanced,sourceCSV
 let scanP,scanKey
 let names={fixed:'固定',optimal:'动态'}
 const chartSize=new ResizeObserver(()=>{if(results)series()})
 const desk=analysisDesk(get,apply,advancedRun,(p,key)=>{scanP=p;scanKey=key;scanRows=null;compareScan()},winterDialog,stop)
 function sync(){
   if(current){v.design(config);seek(point)}
 }
 const filename=()=>`EV01_${cycle}_${config.ambient}C_${config.strategy}`
 function stop(){
   cancelAnimationFrame(timer);timer=null
   if($('lxPlay'))$('lxPlay').innerHTML=icon('play')
 }
 function close(){
   stop()
   chartSize.disconnect()
   task?.terminate()
   current=results=scanRows=null
   if(frameInfo)overlay.before(frameInfo)
   root.replaceChildren();overlay.replaceChildren()
   paintMap=paintCursor=null
   desk.close();document.body.classList.remove('research')
 }
 function open(part){
   const p=get()
   document.body.classList.add('research')
   root.innerHTML=`<div class="lx-controls lx-side">
   <div class="lx-sub">EV 01　 /　 工况设置</div><h2>驱动与回收</h2>
   <p class="lx-copy">前 ${p.front} / 后 ${p.rear} kW　·　速比 ${p.ratio}<br>${fmt(p.capacity,1)} kWh · 载荷 ${p.load} kg · 坡度 ${p.grade}%</p>
   <form id="lxForm"><label class="lx-field">行驶工况<select id="lxCycle"><option value="WLTC">WLTC 3b</option><option value="CLTC">CLTC-P</option><option value="CSV">时间车速 CSV</option></select></label><label hidden id="lxFileRow">时间 s 与车速 km/h<input id="lxFile" type="file" accept=".csv,text/csv"></label>
   ${ctrl('lxAmbient','起始温度',''+p.ambient,-20,50,'℃')+ctrl('lxSoc','初始 SOC',p.soc,0,100,'%')+ctrl('lxSplit','固定前轴',p.split,0,100,'%')+ctrl('lxRegen','回收请求',p.regen,0,100,'%')}
   <button class="lx-primary" type="submit" id="lxRun">${icon('activity')} 运行对照</button></form>
   <div id="lxMsg" role="status"></div><div id="lxTotals"></div>
   <button id="lxMethod">${icon('info')} 模型来源与边界</button></div>
   <div class="lx-analysis lx-side"><div class="row"><div><div class="lx-sub">工作点　 /　 电驱动</div><h2>电驱效率</h2></div><select id="lxAxle"><option value="front">前电机</option><option value="rear">后电机</option></select></div>
   <div id="lxMap"></div><div id="lxPoint" class="lx-metrics"></div>
   <div id="lxLoss"></div><p class="lx-copy">白点为步内平均转速下的工作点。EPA MG2 缩放图，未经 EV 01 实车标定。</p></div>
   <section class="lx-timeline"><div class="lx-strip"><button id="lxPlay" title="按秒回放采样点">${icon('play')}</button><button id="lxFirst" title="首点">${icon('back')}</button><output id="lxTime">— s</output><button id="lxLast" title="末点">${icon('next')}</button>
   <select id="lxRate" title="回放速度"><option value="1">1×</option><option value="4" selected>4×</option><option value="10">10×</option><option value="30">30×</option></select>
   <select id="lxField"><option value="power">电池功率 · kW</option><option value="driveLossKW">电驱损耗 · kW</option><option value="actualSplit">前轴占比 · %</option><option value="speed">实际车速 · km/h</option><option value="current">电池电流 · A</option><option value="temp">电池均温 · ℃</option><option value="soc">电量 · %</option><option value="regenPower">再生功率 · kW</option></select>
   <span class="lx-fixed">┄ 固定</span><span class="lx-opt">━ 动态</span>
   <button id="lxDischarge">峰值放电</button><button id="lxCharge">最强回充</button>
   <button id="lxData">${icon('download')} 时序 CSV</button><button id="lxJSON">实验 JSON</button><button id="lxSVG">曲线 SVG</button></div>
   <div id="lxSeries"></div><input id="lxSeek" type="range" min="0" max="1800" step="1" value="0" aria-label="时间轴采样点"></section>`
   overlay.innerHTML=`<div class="lx-large"><div id="lxEvent"></div><div class="lx-toggle"><button data-strat="fixed">固定</button><button data-strat="optimal">动态</button></div></div>
   <div class="lx-foot"><span id="lxFlow"></span><div><button id="lxEnergy">能量流</button><button id="lxHeat">热管理</button><button id="lxHighlight" aria-pressed="false">高亮电机</button><button id="lxHome" title="恢复视角">${icon('home')}</button></div></div>`
   if(frameInfo)overlay.firstElementChild.after(frameInfo)
   $('lxAxle').value=part?.startsWith('R_')||v.db.get(part)?.sys==='Rear_Drive_Unit'?'rear':'front'
   function highlight(on){
     $('lxHighlight').setAttribute('aria-pressed',on)
     v.select(on?($('lxAxle').value==='front'?'Front_Drive_Unit':'Rear_Drive_Unit'):'')
   }
   $('lxEnergy').onclick=()=>{v.modeChange(11);highlight(false)}
   $('lxHeat').onclick=()=>{v.modeChange(7);highlight(false)}
   $('lxHighlight').onclick=()=>highlight($('lxHighlight').getAttribute('aria-pressed')!=='true')
   $('lxCycle').onchange=()=>{$('lxFileRow').hidden=$('lxCycle').value!=='CSV'}
   $('lxFirst').onclick=()=>{stop();seek(0)}
   $('lxLast').onclick=()=>{stop();seek(result().history.length-1)}
   $('lxHome').onclick=()=>v.home()
   $('lxForm').onsubmit=e=>{e.preventDefault();run()}
   $('lxForm').oninput=()=>{clearResult();$('lxMsg').textContent='设置已变更，点击运行对照'}
   $('lxAxle').onchange=()=>{if(results){map();highlight(true)}}
   chartSize.observe($('lxSeries'))
   $('lxField').onchange=()=>{if(results)series()}
   $('lxSeek').oninput=e=>{stop();seek(+e.target.value)}
   $('lxDischarge').onclick=()=>peak(1)
   $('lxCharge').onclick=()=>peak(-1)
   $('lxPlay').onclick=()=>{
     if(timer){stop();return}
     const rows=result().history
     if(point===rows.length-1)seek(0)
     $('lxPlay').innerHTML=icon('pause')
     let clock=rows[point].t,last=performance.now()
     function next(now){
       clock+=(now-last)*Number($('lxRate').value)/1000;last=now
       const i=nearestSample(rows,clock)
       if(i!==point)seek(i)
       if(point===rows.length-1)stop()
       else timer=requestAnimationFrame(next)
     }
     timer=requestAnimationFrame(next)
   }
   overlay.querySelectorAll('[data-strat]').forEach(b=>b.onclick=()=>{if(results){pick(b.dataset.strat);seek(point)}})
   $('lxData').onclick=()=>{
     const head={cycle,ambientC:config.ambient,initialSOC:config.soc,ratio:config.ratio,fixedFrontPct:config.split,regenPct:config.regen,map:mapSource}
     saveCSV(['fixed','optimal'].flatMap(strategy=>results[strategy].history.map(s=>({...head,...s,modulesC:s.modulesC?.join('|'),strategy:names[strategy],frame24:1+Math.round(s.t*24)}))),filename())
   }
   $('lxSVG').onclick=()=>{
     const field=$('lxField'),[title,unit]=field.selectedOptions[0].textContent.split(' · ')
     const data=['fixed','optimal'].map(k=>({label:names[k],pts:results[k].history.map(s=>[s.t,s[field.value]])}))
     download(filename()+'_'+field.value+'.svg',curves(data,title,unit),'image/svg+xml')
   }
   $('lxJSON').onclick=()=>download(filename()+'.json',JSON.stringify({model:mapSource,source:mapURL,cycle,config,point,time_s:current.s.t,frame24:1+Math.round(current.s.t*24),advanced,sourceCSV,names,results}),'application/json')
   $('lxMethod').onclick=()=>modal('计算依据与适用范围',`<div class="lx-method">
     <h3>${mapSource}</h3><p>公开图表给出电机及逆变器电功率。取电功率减轴功率得到损耗，保留正负转矩差异。转速 0–18,000 按比例映射到原表 0–13,000 r/min，按两台电机各自可用转矩比例查表，损耗按峰值功率与 60 kW 的比值缩放。单独计入 96.5% 齿轮效率。</p>
     <p><a href="${mapURL}" target="_blank" rel="noopener">查看 US EPA 原始数据说明 ↗</a>　2010 Toyota Prius MG2 EMOT · 2023-04。缩放仅用于探索，不代表真实的 800 V 电驱标定。</p>
     <h3>基础回放的两种策略</h3><p>固定分配遵循指定的前轴占比。动态策略按当前转速、总转矩在可行分配中寻找较低的电驱损耗，未预测未来工况。净能耗按电池端放电减回充除以实际里程。跟速超限的结果不用于比较优劣。</p>
     <p>基础回放中初始电池与环境同温，热图表示总成平均温度，未模拟座舱空调。专题回放保留所选模型与供热配置，选中模组使用各自的温度。电池充电能力来自简化的温度与 SOC 约束。功率为采样区间末步值。查效率图使用末子步内的平均转速，前后轴读数为子步结束时的电机转速。能量按全部积分子步累计。研究回放按采样时刻定位，开启逐帧驱动时可将所选时刻对应到 Blender。</p></div>`)
   desk.show('replay')
   run()
 }
 function clearResult(){
   stop();task?.terminate()
   current=results=scanRows=null
   for(const id of ['lxTotals','lxPoint','lxLoss','lxEvent','lxFlow','lxMap','lxSeries'])$(id).replaceChildren()
   $('lxTime').textContent='— s'
   root.querySelectorAll('.lx-timeline button,.lx-timeline input').forEach(e=>e.disabled=true)
   overlay.querySelectorAll('[data-strat]').forEach(b=>b.disabled=true)
 }
 function work(mode,cb,fail,extra={}){
   const url=URL.createObjectURL(new Blob([__LAB_WORKER__],{type:'text/javascript'}))
   task=new Worker(url)
   URL.revokeObjectURL(url)
   task.onmessage=({data})=>{
      if(!data.progress)task.terminate()
      if(data.error)fail(data.error)
      else cb(data)
   }
   task.onerror=e=>fail(e.message)
   task.postMessage({mode,p:config,key:cycle,...extra})
 }
 async function run(){
   clearResult()
   cycle=$('lxCycle').value;sourceCSV=advanced=null
   names={fixed:'固定',optimal:'动态'}
   config={...get(),steering:0,mode:'speed',driveModel:'map',strategy:'optimal',ambient:+$('lxAmbient').value,soc:+$('lxSoc').value,split:+$('lxSplit').value,regen:+$('lxRegen').value}
   v.design(config)
   let rows
   if(cycle==='CSV'){
     const file=$('lxFile').files[0]
     if(!file){$('lxMsg').textContent='请先选择时间与车速 CSV 文件。';return}
     try{
       sourceCSV=await file.text()
       rows=parseCSV(sourceCSV)
     }catch(e){$('lxMsg').textContent=e.message;return}
   }
   $('lxMsg').textContent='正在复算两组时间轨迹…'
   work('cycle',loaded,failed,{rows})
 }
 function advancedRun(req,label){
   desk.show('replay')
   clearResult();advanced=req;cycle=req.key;sourceCSV=req.csv
   config={...req.p,driveModel:'map',strategy:'optimal',mode:'speed',steering:0}
   delete config.open
   let compare=req.strategy==='fixed'?'optimal':'fixed'
   names={fixed:strategies[compare],optimal:label}
   if(req.strategy.startsWith('winter')){
     const options=winterModels(req.p,req.options),ix=options.findIndex(x=>x.meta.id===req.strategy)
     const base=options[ix%5?ix-ix%5:ix+1]
     compare=base.meta.id;names.fixed=base.meta.label
     const {soc,ambient,regen}=options[ix].p
     Object.assign(config,{soc,ambient,regen})
   }
   for(const [id,k] of [['lxAmbient','ambient'],['lxSoc','soc'],['lxSplit','split'],['lxRegen','regen']])$(id).value=config[k]
   $('lxCycle').value=cycle
   $('lxFileRow').hidden=cycle!=='CSV'
   $('lxMsg').textContent='按专题输入重新积分…'
   v.design(config)
   work('replay',loaded,failed,{req,compare})
 }
 function failed(error){$('lxMsg').textContent='计算失败 · '+error}
 function loaded(r){
   results=r
   root.querySelectorAll('.lx-timeline button,.lx-timeline input').forEach(e=>e.disabled=false)
   overlay.querySelectorAll('[data-strat]').forEach(b=>{b.disabled=false;b.textContent=names[b.dataset.strat]})
   root.querySelector('.lx-fixed').textContent='┄ '+names.fixed
   root.querySelector('.lx-opt').textContent='━ '+names.optimal
   const f=r.fixed,o=r.optimal,delta=f.consumption-o.consumption
   const comparable=f.feasible&&o.feasible&&f.consumption!==null&&o.consumption!==null
   $('lxSeek').max=f.history.length-1
   $('lxMsg').textContent=(advanced?'专题回放 · '+advanced.options.order+' 阶电池 · ':'')+(comparable?'两组均可跟速 · '+f.history.length.toLocaleString()+' 点':
     o.firstError||f.firstError||(f.consumption===null?'无行驶里程，无法比较':'跟速超限 · 最大偏差 '+fmt(Math.max(f.maxTrackingError,o.maxTrackingError))+' km/h，不计收益'))
   $('lxTotals').innerHTML=`<div class="lx-sub">行驶净能耗　 ·　 kWh/100 km</div>
   ${pair(names.fixed,fmt(f.consumption,3))+pair(names.optimal,fmt(o.consumption,3))}
   <div class="lx-diff">${comparable?'第二组 − 第一组　'+fmt(-delta,4):'仅显示实际轨迹结果'}</div>
   <details><summary>能量平衡 · kWh</summary><div id="lxBalance"></div></details>`
   point=0;pick('optimal');series();peak(1)
 }
 const result=()=>results[config.strategy]
 function pick(strategy){
    config.strategy=strategy
    overlay.querySelectorAll('[data-strat]').forEach(b=>b.classList.toggle('on',b.dataset.strat===strategy))
    const r=result(),s=r.last
    $('lxBalance').innerHTML=pair('电池端净用电',fmt(r.used-r.recovered,4))+pair('轮端净电驱功',fmt(s.wheelKWh,4))+pair('电驱损耗',fmt(s.driveLossKWh,4))+pair('齿轮损耗',fmt(s.gearLossKWh,4))+pair('附件用电',fmt(s.auxKWh,4))+pair('平衡残差',s.balanceKWh.toExponential(2))+pair('摩擦制动（另计）',fmt(s.frictionKWh,4))
    map()
 }
 function map(){
    paintMap=mapChart($('lxMap'),config,result().history,$('lxAxle').value==='front')
    if(current)seek(point)
 }
 function series(){
    const key=$('lxField').value
    $('lxSVG').disabled=![results.fixed,results.optimal].some(r=>r.history.some(x=>Number.isFinite(x[key])))
    paintCursor=timeChart($('lxSeries'),results.fixed,results.optimal,$('lxField').value,i=>{stop();seek(i)})
    paintCursor(point)
 }
 function peak(sign){
    stop()
    const j=result().history.reduce((j,s,i,a)=>sign*s.power>sign*a[j].power?i:j,0)
    if(sign<0&&result().history[j].power>=0){toast('此方案没有电池端净回充');return}
    seek(j)
 }
 function seek(i){
   point=i
   const s=result().history[i],front=$('lxAxle').value==='front'
   current={p:config,s}
   $('lxSeek').value=i;fill($('lxSeek'));$('lxTime').textContent=+s.t.toFixed(4)+' s'
   $('lxSeek').setAttribute('aria-valuetext',s.t+' 秒')
   paintCursor(i)
   $('lxEvent').innerHTML=`<small>${cycle==='WLTC'?'WLTC 3b':cycle==='CLTC'?'CLTC-P':'CSV'}　 /　${s.status}　·　${fmt(s.speed,1)} km/h</small><strong>${fmt(s.power,1)} <small>kW</small></strong>`
   $('lxFlow').textContent=s.regenPower>0?(s.power<0?'车轮 → 电机 → 电池':'车轮 → 电机 → 附件'):s.tractionPower>0?'电池 → 双电机 → 车轮':s.brakeForce>0?'机械制动 → 摩擦热':'电池 → 附件'
   $('lxPoint').innerHTML=metric('步内转速',fmt(s.mapRPM,0),'rpm')+metric('转矩',fmt(front?s.frontTorque:s.rearTorque,1),'N·m')+metric('效率',paintMap(s),'')
   $('lxLoss').innerHTML=pair('前 / 后轴末速',fmt(s.rpm,0)+' / '+fmt(s.rpm,0)+' rpm')+pair('前 / 后轴转矩',fmt(s.frontTorque,1)+' / '+fmt(s.rearTorque,1)+' N·m')+pair('电池端电流',fmt(s.current,1)+' A')+pair('电量 / 均温',fmt(s.soc,1)+'% / '+fmt(s.temp,2)+' ℃')+pair('前 / 后轴电驱损耗',fmt(s.frontLossKW)+' / '+fmt(s.rearLossKW)+' kW')+pair('实际前轴占比',s.torque===0?'无转矩':fmt(s.actualSplit,1)+'%')+pair('全程回充',fmt(result().recovered,3)+' kWh')+pair('限制原因',s.limit||'未触发')+pair('对应帧 · 24 fps',1+Math.round(s.t*24))
   seek3D(config,s)
 }
 function compareScan(){
   stop()
   modal('参数寻优　<small>同工况 · 12 组离散方案</small>',`<section id="scanStudy"><p id="scanState">计算中…</p><div id="scanBody"></div></section>`)
   if(scanRows){renderScan();return}
   const host=$('scanState')
   work('scan',r=>{
     if(r.progress){host.textContent='已完成 '+r.progress+' / 12';return}
     scanRows=r.rows
     if(host.isConnected)renderScan()
   },e=>host.textContent='计算失败 · '+e,{key:scanKey,p:scanP})
   const pending=task
   $('modal').addEventListener('close',()=>pending.terminate(),{once:true})
 }
 function renderScan(){
   const rows=scanRows,config=scanP,cycle=scanKey
   $('scanState').textContent=`${cycle}　·　${config.ambient} ℃　·　初始 SOC ${config.soc}%　·　回收请求 ${config.regen}%　·　前 / 后电机 ${config.front} / ${config.rear} kW`
   $('scanBody').innerHTML=`<div><div id="pareto"></div>
   <p class="lx-copy">绿色为本次候选集的 Pareto 前沿。向左表示加速更快，向下表示电池端净能耗更低。独立加速测试为平路、初始 SOC 80%、全踏板。无法跟速或未完成加速的方案单列。</p>
   <p id="scanInfo"></p><div class="actions"><button id="scanApply" class="lx-primary">应用到工程</button><button id="scanCSV">导出 CSV</button></div></div>
   <div class="lx-table"><table><thead><tr><th>速比</th><th>前轴</th><th>kWh/100 km</th><th>0–100 s</th><th>结果</th></tr></thead><tbody>
   ${rows.map((r,i)=>`<tr data-run="${i}"><td>${r.ratio}</td><td><button>${r.strategy==='optimal'?'动态':r.frontPct+'%'}</button></td><td>${fmt(r.netKWh100km,4)}</td><td>${fmt(r.accelSeconds,2)}</td><td>${!r.feasible?'跟速超限':r.accelSeconds===null?'未达标':r.pareto?'前沿':'可行'}</td></tr>`).join('')}</tbody></table></div>`
   function choose(i){
     const r=rows[i]
     $('scanBody').querySelectorAll('[data-run]').forEach(el=>el.classList.toggle('selected',+el.dataset.run===i))
     $('scanInfo').textContent=`速比 ${r.ratio}　·　${r.strategy==='optimal'?'动态分配':'前轴 '+r.frontPct+'%'}　·　回充 ${fmt(r.recoveredKWh,3)} kWh　·　电驱损耗 ${fmt(r.driveLossKWh,3)} kWh　·　最大跟速偏差 ${fmt(r.trackingErrorKmh,3)} km/h`
     $('scanApply').onclick=()=>{$('modal').close();apply({...config,ratio:r.ratio,strategy:r.strategy,split:r.frontPct})}
   }
   frontier($('pareto'),rows,choose)
   $('scanBody').querySelectorAll('[data-run]').forEach(el=>el.onclick=()=>choose(+el.dataset.run))
   $('scanCSV').onclick=()=>saveCSV(rows,'EV01_'+cycle+'_scan')
   const first=rows.findIndex(a=>a.pareto)
   choose(first<0?0:first)
 }
 return {open,close,stop,sync,get desk(){return desk.active},get current(){return current}}
}
