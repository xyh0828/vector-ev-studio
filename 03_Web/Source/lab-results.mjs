import {fmt as n,curves,scatter,difference} from './lab-figures.mjs'
import {label} from './lab-forms.mjs'
import {icon,saveCSV,download} from './ui.mjs'

const kpi=(title,x,u='')=>`<div>${title}<b>${x} <small>${u}</small></b></div>`
const info=(a,b)=>`<div><span>${a}</span><b>${b}</b></div>`
const details=(title,body,open=false)=>`<details ${open?'open':''}><summary>${title}</summary>${body}</details>`
const figure=svg=>svg?`<div class="labFigure">${svg}</div>`:''
const table=(head,rows)=>`<div class="labTable" tabindex="0"><table><thead><tr>${head.map(k=>'<th>'+k+'</th>').join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`
const line=(id,values,selected)=>`<tr data-id="${id}" ${selected?'class="selected"':''}><td><button aria-pressed="${selected}">${values[0]}</button></td>${values.slice(1).map(x=>'<td>'+x+'</td>').join('')}</tr>`
const picker=(items,value)=>`<select data-action="signal" aria-label="选择图表通道">${Object.entries(items).map(([k,v])=>`<option value="${k}" ${value===k?'selected':''}>${v[0]} · ${v[1]}</option>`).join('')}</select>`
const links=`<a href="https://www.epa.gov/vehicle-and-fuel-emissions-testing/combining-data-complete-emotor-alpha-maps" target="_blank" rel="noopener">EPA ALPHA 电机图</a>`
export const methods={
 control:`固定策略按前轴设定分配。规则分配在制动时给前轴 55%，驱动总转矩超过 280 N·m 时为 42%，其余按 5,000 rpm 分段给 30% 或 45%。瞬时最优逐步最小化两轴损耗。DP 在瞬时参考轨迹的采样点上规划，代价为电驱损耗积分与加权两轴转矩变化平方和（按 100 N·m 和时间间隔归一）。MPC 每次只预览设定步数并执行首步。规划约束基于轴转矩采样差分，不保证子步斜率。最终能耗由完整电热模型从头复算，可能高于其他策略。各项计时含所需参考求解，不含进程启动。`,
 cell:`Rint 仅含欧姆内阻，一阶与二阶模型逐次加入 14 s 与 125 s 极化支路。逐步用功率和区间平均电压解电流，支路按恒流解析更新。电流正值放电。SOH 缩减容量并提高内阻。模组节点按热容量、邻接导热和液冷入口至出口换热梯度耦合。泵与风扇计入附件。温差是仿真量。`,
 winter:`同组共用座舱目标与环境热损失，热泵 COP 随环境分段变化。PTC 与热泵仅供暖，不模拟夏季制冷、除霜或充电器损耗。低于目标的温差时间积分用 ℃·min 表示。驻车预热同时加热座舱与电池，电池加热到 10 ℃ 后停止。行驶净能耗扣除驻车段，总能耗含车载与外接预热。外接电量按负载端计。电池回充是扣除附件后真正入包的电量。续航默认按首轮 SOC 下降外推，可选重复工况至截止；不含二次预热。`,
 optimize:`种群使用二元锦标赛、均匀交叉、每基因 1/7 变异率、约束优先的非支配排序和拥挤距离保留。不同种子独立搜索，重复车型仅求解一次。目标是最小化行驶净能耗、平路 80% SOC 全踏板加速时间，最大化至截止 SOC 的单程外推续航。未能跟速、无有效续航、超出质量、加速或模组温度限制的候选单列。种群中未被支配不代表全局最优。模组采用已建模托盘位置，检查轮罩、轴间净空与齿数，未进行全车碰撞或强度分析。`
}

const channels={
 cell:{voltage:['端电压','V'],current:['电流','A'],soc:['荷电状态','%'],temp:['平均温度','℃'],heat:['产热','kW'],polarization:['极化电压','V'],moduleSpread:['模组温差','℃'],acceptKW:['允许充电功率','kW']},
 winter:{1:['包温','℃'],2:['舱温','℃'],3:['累计回充','kWh'],4:['荷电状态','%']},
 optimize:{energy:['历代最低能耗','kWh/100 km'],accel:['历代最快加速','s'],range:['历代最长续航','km'],valid:['累计可行率','%']}
}
export function method(k){
 return `<p>${methods[k]}</p><p>EV 01 为参数化研究车型，电驱以 ${links} 中的 Prius MG2 归一化缩放。开路电压、极化、热参数及限值为设计假设。工况轨迹误差达到 0.01 km/h 时标为未跟速。结果仅用于方案研究。</p>`
}

function summary(k,data,r){
 const a=data.rows
 if(k==='control'){
   const dp=a[3]
   return kpi('固定分配',n(a[0].kWh100,4),'kWh/100 km')+kpi('动态规划',n(dp.kWh100,4),'kWh/100 km')+kpi('预测控制',n(a[4].kWh100,4),'kWh/100 km')+kpi('完成轨迹',a.filter(x=>x.feasible).length+' / 5')
 }
 if(k==='cell')return kpi('电池模型',r.label)+kpi('终点 SOC',n(r.endSOC,3),'%')+kpi('模组最高温',n(r.peakModule,3),'℃')+kpi('最大温差',n(r.peakDelta,4),'℃')
 if(k==='winter')return kpi('行驶净能耗',n(r.kWh100,2),'kWh/100 km')+kpi('含预热能耗',n(r.total100,2),'kWh/100 km')+kpi('电池回充',n(r.recovered,3),'kWh')+kpi(data.repeat?'逐轮续航':'估算续航',n(r.rangeKm,1),'km')
 return kpi('方案评价次数',data.evaluations)+kpi('不重复设计',a.length)+kpi('可行率',n(a.filter(x=>x.admissible).length/a.length*100,1),'%')+kpi('非支配解',data.front,'个')
}
function historyPlot(k,d,r,signal,cross){
 if(k==='control')return difference(d.rows)
 const select=channels[k][signal]
 if(k==='optimize'){
   const seeds=[...new Set(d.trace.map(x=>x.seed))]
   const series=seeds.map(seed=>({label:'种子 '+seed,pts:d.trace.filter(x=>x.seed===seed).map(x=>[x.generation,signal==='valid'?100*x.valid/x.count:x[signal]])}))
   return series.some(s=>s.pts.some(p=>p[1]!==null))?curves(series,...select,'代数'):''
 }
 if(k==='cell')return curves(d.series.map((rows,i)=>({label:d.rows[i].label,pts:rows.map(x=>[x.t,x[signal]])})),...select)
 if(cross){
   const group=d.rows.filter(x=>x.soc===r.soc&&x.label===r.label)
   return curves(group.map(x=>({label:x.ambient+' ℃',pts:d.series[d.rows.indexOf(x)].map(s=>[s[0],s[signal]])})),...select)
 }
 const base=Math.floor(d.rows.indexOf(r)/5)*5
 return curves(d.series.slice(base,base+5).map((rows,i)=>({label:['PTC','热泵','无回收','外接预热','车载预热'][i],pts:rows.map(x=>[x[0],x[+signal]])})),...select)
}

function matrix(k,d,r){
 const rows=d.rows
 let head,body
 const ok=x=>x.feasible?'完成':'跟速失败'
 if(k==='control'){
   head=['策略','净能耗¹','电驱损耗 kWh','回充 kWh','峰值 N·m/s','超限点','规划代价','求解 ms','跟速']
   body=rows.map(x=>line(x.id,[x.label,n(x.kWh100,5),n(x.loss,5),n(x.recovered,4),n(x.peakRate,2),x.violations,n(x.plannerCost,4),n(x.computeMs,1),ok(x)],x===r))
 }else if(k==='cell'){
   head=['支路','净能耗¹','焦耳热 kWh','极化储能 Wh','冷却用电 kWh','终点温度 ℃','温差峰值 ℃','跟速']
   body=rows.map(x=>line(x.id,[x.label,n(x.kWh100,4),n(x.heat,5),n(1000*x.polar,5),n(x.cooling,4),n(x.endC,4),n(x.peakDelta,5),ok(x)],x===r))
 }else if(k==='winter'){
   head=['温度 / 电量 / 策略','净能耗¹','含预热¹','发电 kWh','回充 kWh','摩擦 kWh','外接 kWh','车载预热 kWh',d.repeat?'逐轮 km':'续航 km','℃·min','跟速']
   body=rows.map(x=>line(x.id,[x.ambient+'℃　'+x.soc+'%　'+x.label,...[x.kWh100,x.total100,x.regenElectric,x.recovered,x.friction,x.grid,x.parkedKWh].map(a=>n(a,3)),n(x.rangeKm,1),n(x.comfort,1),ok(x)],x===r))
 }else{
   head=['方案','结果','净能耗¹','零百 s','续航 km','质量 kg','损耗 kWh','温升 ℃','模组','kWh','前 / 后 kW','速比','液冷 L/min','前轴 %']
   const rank=a=>a.pareto?0:a.admissible?1:2
   body=[...rows].sort((a,b)=>rank(a)-rank(b)).map(x=>line(x.id,[x.id,x.pareto?'前沿':x.admissible?'可行':x.rejected.join('、'),n(x.kWh100,4),n(x.accel,3),n(x.rangeKm,1),n(x.mass,1),n(x.loss+x.gearLoss,4),n(x.peakModule-x.initialC,3),x.design.modules,n(x.design.capacity,2),x.design.front+' / '+x.design.rear,x.design.ratio,x.design.flow,x.design.split],x===r))
 }
 return table(head,body)+'<p class="labNote">¹ 能耗单位为 kWh/100 km。选择任意一行查看对应的计算明细。</p>'
}
function detail(req,d,r){
 const k=req.kind
 let line=info('放电 / 回充',n(r.used,4)+' / '+n(r.recovered,4)+' kWh')+info('轮端净机械功',n(r.wheel,4)+' kWh')+info('附件用电',n(r.aux,4)+' kWh')
 let extra=''
 if(k==='control'){
   const x=d.gridCheck
   extra=`<p>DP 网格复算　${req.options.grid} 份与 ${x.intervals} 份，规划代价 ${n(d.rows[3].plannerCost,5)} / ${n(x.plannerCost,5)}，净能耗 ${n(d.rows[3].kWh100,5)} / ${n(x.kWh100,5)} kWh/100 km。${x.firstError}</p>`
 }
 if(k==='cell'){
   const s=d.series[d.rows.indexOf(r)].at(-1)
   line+=info('终点 OCV / 端电压',n(s.ocv,2)+' / '+n(s.voltage,2)+' V')+info('热输入 / 热输出',n(r.thermalIn,5)+' / '+n(r.thermalOut,5)+' kWh')+info('蓄热',n(r.thermalStored,5)+' kWh')
   extra=details('终点各模组温度 · ℃',`<div class="labRead">${s.modulesC.map((v,i)=>info('M'+String(i+1).padStart(2,'0'),n(v,4))).join('')}</div>`)
 }
 if(k==='winter'){
   line+=info('起步 / 终点包温',n(r.initialC,1)+' / '+n(r.endC,1)+' ℃')+info('起步 / 终点舱温',n(r.initialCabin,1)+' / '+n(r.endCabin,1)+' ℃')+info('座舱 / 电池供热',n(r.cabin,3)+' / '+n(r.heater,3)+' kWh')
   const peer=d.rows.find(x=>x.soc===r.soc&&x.label===r.label&&x.ambient!==r.ambient)
   const comparison=req.options.repeat?info('首轮外推 / 逐轮续航',n(r.rangeEstimateKm,1)+' / '+n(r.rangeKm,1)+' km'):''
   line+=comparison
   extra=`<p>同组对照　${r.ambient} / ${peer.ambient} ℃　·　行驶净能耗 ${n(r.kWh100,3)} / ${n(peer.kWh100,3)} kWh/100 km　·　回充 ${n(r.recovered,3)} / ${n(peer.recovered,3)} kWh　·　终点包温 ${n(r.endC,2)} / ${n(peer.endC,2)} ℃</p><p>${r.rangeStatus}　·　行驶净耗 ${n(r.driveKWh,3)} kWh　·　制动机械能 ${n(r.braking,3)} kWh　·　外接驻车 ${n(r.grid,3)} kWh　·　车载驻车 ${n(r.parkedKWh,3)} kWh</p>`
 }
 if(k==='optimize'){
   const x=r.design,g=r.geometry
   line=info('模组 / 可用电量',x.modules+' 组 / '+n(x.capacity,2)+' kWh')+info('前后电机 / 前轴',x.front+' + '+x.rear+' kW / '+x.split+'%')+info('减速器',g.teeth.join(' / ')+' 齿')+info('轮罩 / 轴间余量',g.archGapMm+' / '+g.trayGapMm+' mm')+info('最高模组温度',n(r.peakModule,2)+' ℃')+info('流量 / 传动损耗',x.flow+' L/min / '+n(r.loss+r.gearLoss,4)+' kWh')
   extra=`<p>${r.admissible?r.rangeStatus:'未通过 '+r.rejected.join('、')}　·　${r.origins.map(([seed,gen])=>'种子 '+seed+' 第 '+gen+' 代').join('，')}</p>`
 }
 const residual=Math.max(...Object.values(r.checkKWh||{dc:r.balance,pack:r.electricalResidual,heat:r.thermalResidual}).map(Math.abs))
 return `<div class="labRead">${line}</div>${extra}<p>${r.firstError?'未能跟速　'+r.firstError+'　':''}${r.firstLimit?'首次限制　'+r.firstLimit+'　·　':''}能量收支最大绝对残差 ${residual.toExponential(2)} kWh</p>`
}

function flat(row){
 return Object.fromEntries(Object.entries(row).map(([k,x])=>[k,x&&typeof x==='object'?JSON.stringify(x):x]))
}
export function saveResults(record){
 const {request:q,result:d}=record
 const name=record.id||'EV01_'+q.key+'_'+q.kind
 saveCSV(d.rows.map(x=>({cycle:q.key,ambientC:x.ambient??q.p.ambient,initialSOC:x.soc??q.p.soc,...flat(x)})),name)
}
function seriesCSV(record){
 const {request:q,result:d}=record
 const name=(record.id||'EV01_'+q.key+'_'+q.kind)+'_series'
 if(q.kind==='optimize')saveCSV(d.trace,name)
 else if(q.kind==='winter')saveCSV(d.series.flatMap((group,i)=>group.map(x=>({id:d.rows[i].id,...Object.fromEntries(d.channels.map((k,j)=>[k,x[j]]))}))),name)
 else saveCSV(d.series.flatMap((group,i)=>group.map(x=>({order:i,...flat(x)}))),name)
}
export function exportSVG(el,name){
 const svg=el.querySelector('svg').cloneNode(true)
 svg.setAttribute('xmlns','http://www.w3.org/2000/svg')
 download(name+'.svg',new XMLSerializer().serializeToString(svg),'image/svg+xml')
}
function parameterTable({request:q,id,inputSHA256}){
 const {p,options:o,search:s}=q
 const values=[
   ['工况',label(q.key)],['载荷',p.load+' kg'],['坡度',p.grade+' %'],
   ['初始 SOC',p.soc+' %'],['环境温度',p.ambient+' ℃'],['回收请求',p.regen+' %'],
   ['积分步长上限',o.step+' s'],['SOH',o.soh+' %'],['电池模型',q.kind==='cell'?'三种电路':o.order?o.order+' 阶 RC':'Rint']
 ]
 if(s)values.push(['每代方案数',s.size],['代数',s.generations],['随机种子',s.seeds.join(', ')],['加速上限',s.accel+' s'],['质量上限',s.mass+' kg'],['温度上限',s.temperature+' ℃'])
 else values.push(['前 / 后电机',p.front+' / '+p.rear+' kW'],['固定前轴',p.split+' %'],['传动比',p.ratio],['电池模组',p.modules+' 组'],['容量',n(p.capacity,2)+' kWh'],['冷却流量',p.pump?p.flow+' L/min':'关'])
 if(q.kind==='control')values.push(['分配网格',o.grid+' 份'],['变化上限',o.rate+' N·m/s'],['平顺权重',o.penalty],['预测窗口',o.horizon+' 步'])
 if(q.kind==='winter')values.push(['座舱目标',o.cabin+' ℃'],['预热时间',o.warm+' min'],['电池加热',o.heater+' kW'],['续航计算',o.repeat?'逐轮至截止':'首轮外推'])
 if(q.kind==='winter'||s)values.push(['截止 SOC',o.reserve+' %'])
 return `<section class="reportInputs"><h3>实验输入</h3><div>${values.map(([key,v])=>info(key,v)).join('')}</div>
 <p>${id?'实验归档　'+id:'单文件离线计算'}　·　完整输入、求解参数与原始结果见实验 JSON。</p>${inputSHA256?'<p>输入 SHA-256　'+inputSHA256+'</p>':''}</section>`
}
export function printLab(el,title,record){
 const report=document.getElementById('report')
 const copy=el.cloneNode(true)
 copy.removeAttribute('id')
 const field=el.querySelector('[data-v=channel]')
 if(field)copy.querySelector('[data-v=channel]').replaceWith(field.selectedOptions[0].textContent)
 for(const n of copy.querySelectorAll('select,input,label,progress,button:not(td button),.labActions,.labNoPrint,form,pre,canvas,[data-v=help]'))n.remove()
 for(const n of copy.querySelectorAll('details'))n.open=true
 for(const n of copy.querySelectorAll('[id]'))n.removeAttribute('id')
 for(const n of copy.querySelectorAll('td button'))n.replaceWith(n.textContent)
 for(const n of copy.querySelectorAll('.ev-val-bar'))if(!n.textContent.trim())n.remove()
 const note=copy.querySelector('.labTable+.labNote')
 if(note)note.textContent='¹ 能耗单位为 kWh/100 km。高亮行对应所选方案。'
 report.innerHTML='<h1>'+title+'</h1>'
 report.append(copy)
 if(record)copy.insertAdjacentHTML('beforeend',parameterTable(record))
 window.print()
}

export function display(el,record,action){
 const {request:req,result:d}=record,k=req.kind,rows=d.rows
 let selected=k==='control'?rows[3]:k==='cell'?rows[2]:k==='winter'?rows[1]:rows.find(x=>x.pareto)||rows[0]
 let cross=k==='winter'
 let field=k==='cell'?'voltage':k==='winter'?'1':'energy'
 const name=record.id||'EV01_'+req.key+'_'+k
 const p=req.p,o=req.options
 const origin=`${label(req.key)}　·　${p.ambient} ℃　·　初始 SOC ${p.soc}%　·　SOH ${o.soh}%　·　步长 ≤ ${o.step} s　·　${n(record.seconds,2)} s 完成`
 let notice=''
 if(k==='optimize'){
   const excluded=Object.entries(d.excluded).map(([reason,count])=>reason+' '+count+' 项')
   notice=`<p class="labNote">${d.front?'非支配解按三个目标判定。':'没有同时满足限制的候选，请检查约束及工况。'}${excluded.length?'淘汰原因（可重叠）　'+excluded.join('　'):''}</p>`
 }
 const advance=k==='optimize'?`<button data-action="verify">从头复算</button><button data-action="apply" class="labPrimary" disabled>应用到工程</button>`:''
 el.innerHTML=`<div class="labActions">
   <span>${record.id?'本地已归档':'离线计算'}</span>
   <button data-action="csv">${icon('download')} 对照 CSV</button>
   ${k==='control'?'':`<button data-action="series">${k==='optimize'?'收敛':'时序'} CSV</button>`}
   <button data-action="json">实验 JSON</button><button data-action="svg">${k==='optimize'?'前沿':'图表'} SVG</button>${k==='optimize'?'<button data-action="trend">收敛 SVG</button>':''}<button data-action="print">打印报告</button></div>
   <p class="labNote labOrigin">${origin.split('　·　').map(t=>'<span>'+t+'</span>').join('')}</p>
   <div class="labKpis"></div>
   ${k==='optimize'?'<div class="labPareto"></div>':'<div class="labPlot"></div>'}${notice}
   <div class="labBand"><h3></h3>${advance}<button data-action="replay">三维回放 ${icon('next')}</button></div>
   <div class="labVerify" role="status"></div>
   <div class="labDetail"></div>
   ${matrix(k,d,selected)}
   ${k==='optimize'?'<div class="labPlot"></div>':''}
   ${details('方法、参数与适用范围',method(k)+`<pre>${JSON.stringify({vehicle:p,settings:o,search:req.search,solverSHA256:record.hashes,inputSHA256:record.inputSHA256},null,2)}</pre>`)}
   `
 const find=s=>el.querySelector(s),btn=a=>find('[data-action="'+a+'"]')
 function plot(){
   const svg=historyPlot(k,d,selected,field,cross)
   const group=k==='winter'?`<select aria-label="低温对照分组" data-action="group"><option value="ambient" ${cross?'selected':''}>对比环境温度</option><option value="heating" ${cross?'':'selected'}>对比供热策略</option></select>`:''
   find('.labPlot').innerHTML=`<div class="labBand"><h3>${({control:'策略能耗差',cell:'电热响应',winter:(cross?selected.label:selected.ambient+' ℃')+' · '+selected.soc+'% SOC',optimize:'多种子收敛记录'})[k]}</h3>${group}${k==='control'?'':picker(channels[k],field)}</div>${svg?figure(svg):'<p>无可用的曲线数据。</p>'}`
   if(btn('group'))btn('group').onchange=e=>{cross=e.target.value==='ambient';plot();btn('group').focus()}
   if(btn('signal'))btn('signal').onchange=e=>{field=e.target.value;plot();btn('signal').focus()}
   btn('svg').disabled=!find(k==='optimize'?'.labPareto .labFigure':'.labFigure')
   if(btn('trend'))btn('trend').disabled=!svg
 }
 function choose(x){
   selected=x
   find('.labVerify').textContent=''
   find('.labKpis').innerHTML=summary(k,d,x)
   find('.labBand h3').textContent=(k==='winter'?x.ambient+' ℃ · '+x.soc+'% · ':'')+(x.label||x.id)
   find('.labDetail').innerHTML=detail(req,d,x)
   for(const tr of el.querySelectorAll('tr[data-id]')){
     tr.classList.toggle('selected',tr.dataset.id===x.id)
     tr.querySelector('button').setAttribute('aria-pressed',tr.dataset.id===x.id)
   }
   if(k==='optimize'){
     find('.labPareto').innerHTML=figure(scatter(rows,x))
     for(const pt of el.querySelectorAll('g[data-id]'))pt.onclick=()=>{
       choose(rows.find(x=>x.id===pt.dataset.id))
       const table=find('.labTable')
       const tr=find('tr.selected')
       table.scrollTop=tr.offsetTop-table.querySelector('thead').offsetHeight
     }
     btn('verify').disabled=!x.admissible
     btn('apply').disabled=true
   }
   btn('replay').disabled=!x.feasible
   plot()
 }
 for(const tr of el.querySelectorAll('tr[data-id]'))tr.onclick=()=>choose(rows.find(x=>x.id===tr.dataset.id))
 btn('replay').onclick=()=>action.replay(selected)
 if(k==='optimize'){
   btn('verify').onclick=async()=>{
     const x=selected
     btn('verify').disabled=btn('apply').disabled=true
     find('.labVerify').textContent='正在用独立进程复算原模型…'
     try{
       const verification=await action.verify(x)
       if(x!==selected)return
       if(!verification){find('.labVerify').textContent='复算已取消';return}
       const check=verification.result.rows[0]
       for(const key of ['accel','mass','rangeKm','kWh100','loss','peakModule','geometry'])
         if(JSON.stringify(x[key])!==JSON.stringify(check[key]))throw Error('复算不一致 · '+key)
       if(!check.admissible)throw Error('复算未通过约束')
       x.verification=verification.id
       find('.labVerify').textContent='复算一致　·　加速 '+n(x.accel,3)+' s　·　续航 '+n(x.rangeKm,1)+' km　·　可应用至工程'
       btn('apply').disabled=false
     }catch(e){if(x===selected)find('.labVerify').textContent=e.message}
     finally{if(x===selected)btn('verify').disabled=false}
   }
   btn('apply').onclick=()=>action.apply(selected)
 }
 btn('csv').onclick=()=>saveResults(record)
 if(btn('series'))btn('series').onclick=()=>seriesCSV(record)
 btn('json').onclick=()=>download(name+'.json',JSON.stringify({...record,selected:selected.id}),'application/json')
 btn('svg').onclick=()=>exportSVG(find(k==='optimize'?'.labPareto':'.labPlot'),name)
 if(btn('trend'))btn('trend').onclick=()=>exportSVG(find('.labPlot'),name+'_trend')
 btn('print').onclick=()=>printLab(el,action.title,record)
 choose(selected)
}
