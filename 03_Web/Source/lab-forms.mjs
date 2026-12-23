import {settings} from './runs.mjs'
import {parseCSV,cycles} from './cycles.mjs'
import {curves,fmt} from './lab-figures.mjs'
import {local} from './lab-service.mjs'
import {icon} from './ui.mjs'

export const topics={
 control:['双电机转矩分配','在相同速度轨迹上比较固定、规则、瞬时最优、动态规划和有限预览控制。','运行五种策略'],
 cell:['电池电热耦合','同车同工况对比三种等效电路，追踪模组温差、充放电限制与热量收支。','对照三种电路'],
 winter:['低温续航与能量回收','控制座舱目标温度，比较两档环境与初始电量下的五种供热及回收配置。','运行 20 组对照'],
 optimize:['整车参数优化','按净能耗、零百加速和续航搜索非支配方案，检验质量、温度和动力约束。','启动 NSGA-II'],
 validation:['实车数据验证','同车行程标定与留出检验，独立于 EV 01 设计仿真。']
}
export const label=k=>({WLTC:'WLTC 3b',CLTC:'CLTC-P',CSV:'自定义 CSV'})[k]
const field=(k,name,v,lo,hi,unit='',step='any')=>`<label><span>${name}${unit?' <small>'+unit+'</small>':''}</span><input type="number" name="${k}" min="${lo}" max="${hi}" step="${step}" value="${v}" required></label>`
const choice=(k,name,choices,v)=>`<label><span>${name}</span><select name="${k}">${choices.map(([id,title])=>`<option value="${id}" ${v===id?'selected':''}>${title}</option>`).join('')}</select></label>`

export function formHTML(k,p){
 let content=''
 const num=(name,title,lo,hi,unit='',step='any')=>field(name,title,settings[name],lo,hi,unit,step)
 const vehicle=(name,title,lo,hi,unit)=>field(name,title,p[name],lo,hi,unit)
 if(k==='control')content=`<h3>控制器</h3>${num('grid','分配网格',2,40,'份',1)+num('rate','转矩变化上限',1,2000,'N·m/s')+num('penalty','平顺权重',0,50)+num('horizon','预测窗口',1,30,'步',1)}`
 if(k==='winter')content=`<h3>预热与续航</h3>${num('cabin','目标舱温',16,26,'℃')+num('warm','驻车预热',1,60,'min',1)+num('heater','电池加热',0,8,'kW')+num('reserve','截止 SOC',1,50,'%')}
 <label><span>逐轮模拟至截止</span><input type="checkbox" name="repeat"></label>`
 if(k==='optimize')content=`<h3>种群与约束</h3>${field('size','每代方案数',12,4,40,'',1)+field('generations','代数',4,2,30,'',1)}
 <label><span>随机种子</span><input type="text" name="seeds" required value="11,47" title="用英文逗号分隔 2 到 5 个不同的非负整数"></label>
 ${field('accel','零百上限',4.5,2,20,'s')+field('mass','质量上限',2150,1500,3000,'kg')+field('temperature','模组上限',48,1,65,'℃')+num('reserve','截止 SOC',1,50,'%')}`
 if(k==='cell')content=`<h3>热管理</h3>${vehicle('flow','液冷流量',0,30,'L/min')+vehicle('fan','风扇强度',0,100,'%')}
 <label><span>冷却泵</span><input type="checkbox" name="pump" ${p.pump?'checked':''}></label>`
 const compute=k!=='optimize'||local
 return `<form class="labForm">
 <div class="labFormTitle"><h2>实验设置</h2><button type="button" data-action="restore" title="读取当前工程参数">${icon('reset')} 读取工程</button></div>
 <div class="labFormScroll"><p class="labBase">EV 01　·　${p.front} / ${p.rear} kW　·　i = ${p.ratio}<br>${p.modules} 模组　·　${fmt(p.capacity,1)} kWh　·　载荷 ${p.load} kg</p>
 ${choice('key','速度轨迹',[['WLTC','WLTC 3b'],['CLTC','CLTC-P'],['CSV','导入 CSV']],'WLTC')}
 <div hidden class="labFile">时间 s，车速 km/h<input type="file" name="csv" accept=".csv,text/csv"></div>
 ${field('ambient',k==='winter'?'对照温度':'环境温度',k==='winter'?-10:p.ambient,-20,50,'℃')+vehicle('soc','初始 SOC',0,100,'%')+vehicle('regen','回收请求',0,100,'%')+(k==='optimize'?'':vehicle('split','固定前轴',0,100,'%'))}
 ${content}
 <h3>电池模型</h3>
 ${k==='cell'?'':choice('order','极化支路',[[0,'Rint'],[1,'一阶 RC'],[2,'二阶 RC']],2)}
 ${num('soh','健康状态',60,100,'%')+choice('step','最大步长',[.2,.1,.05,.025].map(x=>[x,x+' s']),.1)}
 </div><div class="labRunBox">
 <button type="submit" data-action="run" class="labPrimary" ${compute?'':'disabled'}>${icon('play')} ${topics[k][2]}</button>
 <button type="button" data-action="cancel" hidden>取消任务</button>
 ${['winter','optimize'].includes(k)?`<button type="button" data-action="legacy">${k==='winter'?'恒定供热对照':'12 组离散扫描'}</button>`:''}
 </div></form>`
}

export function request(form,kind,initial,csv){
 const {driveModel,strategy,...p}=initial
 p.open=0;p.steering=0;p.mode='speed'
 const options={...settings},f=new FormData(form),key=f.get('key')
 for(const key of ['ambient','soc','split','regen','flow','fan'])if(f.has(key))p[key]=Number(f.get(key))
 for(const key in options)if(f.has(key)&&key!=='repeat')options[key]=Number(f.get(key))
 options.repeat=f.has('repeat')
 if(kind==='cell')p.pump=f.has('pump')
 const req={kind,key,p,options}
 if(key==='CSV'){
   if(!csv)throw Error('请选择非空的时间车速 CSV 文件。')
   parseCSV(csv)
   req.csv=csv
 }
 if(kind==='optimize'){
   const list=f.get('seeds').split(',').map(t=>t.trim())
   if(list.some(t=>!/^\d+$/.test(t)))throw Error('种子请使用英文逗号分隔非负整数。')
   req.search={seeds:list.map(Number)}
   for(const k of ['size','generations','mass','accel','temperature'])req.search[k]=Number(f.get(k))
 }
 return req
}
export function preview(key,csv){
 if(key==='CSV'&&!csv)return '<p class="labEmpty">请选择两列工况文件。首个时刻为 0 s，后续时间严格递增，允许不等间隔采样。</p>'
 const pts=key==='CSV'?parseCSV(csv):cycles[key]
 let km=0,top=0
 for(let i=0;i<pts.length;i++){
   const [t,v]=pts[i]
   if(i)km+=(v+pts[i-1][1])*(t-pts[i-1][0])/7200
   top=Math.max(top,v)
 }
 return `<div class="labKpis"><div>输入工况<b>${label(key)}</b></div><div>时长<b>${pts.at(-1)[0]} <small>s</small></b></div><div>目标距离<b>${fmt(km,3)} <small>km</small></b></div><div>最高车速<b>${fmt(top,1)} <small>km/h</small></b></div></div>
 <div class="labFigure">${curves([{pts,label:'目标速度'}],'输入轨迹','km/h')}</div>`
}
