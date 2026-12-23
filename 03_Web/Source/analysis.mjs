import {modelTitle} from './areas.mjs'
import {create,step,compare} from './sim.mjs'
import {parseCSV,cycles,runCycle} from './cycles.mjs'
import {metrics,num,plot} from './charts.mjs'
import {$,button,fill,modal,saveCSV,designControls,designChange,sliders,setupChoices,setupSliders} from './ui.mjs'

const color=['#53e0df','#ffb771']
const style=`<style>
#lab h3 {font-size:14px}
#lab .warn {color:#ffbc87;margin:6px 0}
#lab .hint {font-size:12px;color:var(--weak);margin-top:7px;line-height:1.7}
#lab .actions {margin:0 0 10px}
#lab .actions button.end {margin-left:auto}
#lab .compare {gap:16px;align-items:start;grid-template-columns:repeat(2,minmax(0,1fr))}
#lab .plate {border:1px solid var(--line);background:#101a25;padding:12px 15px;border-radius:10px;min-width:0}
#lab .plate img {display:block;object-fit:cover;object-position:50% 70%;aspect-ratio:2.45;margin:8px 0}
#lab .plate button {font-size:12px;padding:5px 10px;border:1px solid #3a4a60}
#lab summary {padding:5px 0;color:#d5e3ee;cursor:pointer}
#lab .pair {grid-template-columns:repeat(2,minmax(0,1fr))}
#lab .control {margin:8px 0}
#lab .control select {width:100%;display:block;margin-top:5px}
#lab .plate strong {color:var(--tone)}
#lab .readout {display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:1px;background:var(--line);border:1px solid var(--line);border-radius:9px;overflow:hidden;margin:10px 0 14px}
#lab .readout div {background:#182635;padding:9px 13px}
#lab .readout strong {font-size:20px;font-weight:550;display:block}
#lab .readout small {margin-left:5px}
#lab .readout span {font-size:12px;color:#adbdcf}
#lab .plots {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
#lab .plots svg,#lab #abPlot svg {display:block;width:100%;height:auto;margin-top:5px}
#lab .plots text,#lab #abPlot text {fill:#a4b9cf;font-size:11px}
#lab .line {stroke-linejoin:round;stroke-width:1.9;fill:none}
#lab td,#lab th {padding:5px 9px}
#metricsCompare {table-layout:fixed}
#metricsCompare th:first-child {width:35%}
#metricsCompare th:last-child {width:15%}
#cycleCursor {margin-top:10px;font-size:13px}
#cycleCursor output {color:var(--c)}
#lab td i {height:7px;margin-right:10px;border-radius:2px}
#lab td b {display:inline-block;min-width:60px;font-weight:550}
#lab #abPlot {margin-top:14px}
#lab .row {flex-wrap:wrap}
#lab .mini {font-size:12px;font-weight:400}
@media(max-width:820px){#lab .pair,#lab .plots {grid-template-columns:minmax(0,1fr)}#lab .readout {grid-template-columns:repeat(2,minmax(0,1fr))}#lab td i{display:none}#lab td b {min-width:0}#lab .plate {padding:8px}}
</style>`
const label=(i,text)=>`<span style="color:${color[i]}">${text}</span>`
const chart=(history,p,key,title,legend,w,id)=>`<section class="plate"><h3>${title}<span class="mini">${legend}</span></h3><svg role="img" aria-label="${title}" viewBox="0 0 ${w} 130">${plot(history,p,key,color[0],w,130,id)}</svg></section>`

export function cycleDialog(p){
  modal('工况分析　<small>'+modelTitle(p)+' · 非车辆认证结果</small>',style+`<section id="lab">
    <div class="actions">${button('cycleWLTC','WLTC · Class 3b')+button('cycleCLTC','CLTC-P')+button('cycleImport','导入 CSV','file')}<input id="cycleFile" type="file" accept=".csv,text/csv" hidden>${button('cycleExport','导出仿真 CSV','down','class="end"')}</div>
    <p class="note">时间与车速两列，单位为 s、km/h。首行可写 time_s,speed_kmh，首个时间为 0，随后严格递增。</p>
    <p id="cycleError" role="alert" class="warn"></p>
    <div class="row"><h3 id="cycleName"></h3><span id="cycleStatus" class="mini"></span></div>
    <div id="cycleSummary" class="readout"></div>
    <label class="control" id="cycleCursor"><div class="row"><span>采样点读数</span><output id="cycleSample"></output></div><input id="cycleSeek" aria-label="工况采样点" type="range" min="0" step="1"></label>
    <div class="plots" id="cyclePlot"></div>
    <p class="hint">使用当前方案的初始电量、环境与载荷。时间轴按采样点显示，里程与电量按积分子步累计。计算结果仅供方案分析，不用于车辆认证。数据出处与校验和见《数学模型与假设》第 7 节。</p>
  </section>`)
  const file=$('cycleFile'),out=$('cycleExport'),error=$('cycleError')
  function solve(key,rows){
    const r=runCycle(p,rows)
    const title=({WLTC:'WLTC Class 3b',CLTC:'CLTC-P',CSV:'自定义 CSV'})[key]
    const cells=[
      ['行驶距离',r.distance/1000,3,'km'],['净能耗',r.consumption,2,'kWh/100 km'],
      ['回收电量',r.recovered,3,'kWh'],['放电量',r.used,3,'kWh'],
      ['终点 SOC',r.last.soc,2,'%'],['电池最高温度',r.maxTemp,3,'℃'],
      ['峰值放电功率',r.peakPower,1,'kW'],['最大车速偏差',r.maxTrackingError,3,'km/h']
    ]
    $('cycleSummary').innerHTML=cells.map(([name,x,d,u])=>`<div><span>${name}</span><strong>${num(x,d)}<small>${u}</small></strong></div>`).join('')
    $('cycleName').textContent=title+'　'+num(r.duration,2)+' s　'+rows.length+' 点'
    $('cycleStatus').textContent=(r.limits.length?r.limits.join(' · '):'目标轨迹可达')+'　初始 SOC '+p.soc+'%　'+p.ambient+' ℃　'+p.load+' kg　坡度 '+p.grade+'%'
    $('cycleStatus').style.color=r.limits.length?color[1]:color[0]
    const seek=$('cycleSeek')
    seek.max=rows.length-1
    seek.value=seek.max
    $('cyclePlot').innerHTML=['target','power','soc','temp'].map(k=>{
      const legend=k==='target'?label(0,'目标')+'　'+label(1,'实际'):''
      return chart(r.history,p,k,metrics[k].join(' · '),legend,476,'cycle'+k)
    }).join('')
    const markers=[...$('cyclePlot').querySelectorAll('svg')].map(svg=>{
      const line=document.createElementNS(svg.namespaceURI,'path')
      line.setAttribute('stroke','#a7c1dd')
      line.setAttribute('stroke-dasharray','4 3')
      svg.append(line)
      return line
    })
    seek.oninput=()=>{
      fill(seek)
      const s=r.history[+seek.value]
      $('cycleSample').textContent=num(s.t,2)+' s　目标 '+num(s.target)+' / 实际 '+num(s.speed)+' km/h　'+num(s.power,2)+' kW　SOC '+num(s.soc,2)+'%　'+num(s.temp,3)+' ℃'
      for(const marker of markers)marker.setAttribute('d','M'+(49+418*s.t/r.duration)+' 12V107')
    }
    seek.oninput()
    for(const id of ['WLTC','CLTC','Import'])$('cycle'+id).classList.toggle('on',id===(key==='CSV'?'Import':key))
    error.textContent=''
    $('cycleSeek').disabled=out.disabled=false
    out.onclick=()=>saveCSV(r.history,'EV01_'+key)
  }
  for(const key of ['WLTC','CLTC'])$('cycle'+key).onclick=()=>solve(key,cycles[key])
  $('cycleImport').onclick=()=>file.click()
  file.onchange=async()=>{
    if(!file.files.length)return
    const csv=file.files[0]
    file.value=''
    try{
      const text=await csv.text()
      if(!file.isConnected)return
      solve('CSV',parseCSV(text))
    }catch(e){
      error.textContent='导入失败。'+e.message
      for(const id of ['cycleName','cycleStatus','cycleSummary','cycleSample','cyclePlot'])$(id).replaceChildren()
      for(const id of ['WLTC','CLTC','Import'])$('cycle'+id).classList.remove('on')
      $('cycleSeek').disabled=out.disabled=true
      $('cycleSeek').oninput=out.onclick=null
    }
  }
  solve('WLTC',cycles.WLTC)
}

const fields=[
  ['mass','整备质量','kg',0],['capacity','可用容量','kWh',2],
  ['power','电机峰值之和','kW',0],['accel','0–100 km/h','s',2],
  ['grade','20 km/h 短时坡度上界','%',2],['consumption','匀速净能耗','kWh/100 km',2],
  ['range','匀速续航估算','km',1],['temp','充电 10 min 电池温度','℃',2]
]
function bars(a,b){
  return fields.map(([key,name,unit,d])=>{
    const left=a[key],right=b[key]
    const high=Math.max(Math.abs(left),Math.abs(right))
    const cell=(x,i)=>`<td><i style="width:${high?50*Math.abs(x)/high:0}%;background:${color[i]}"></i><b>${num(x,d)}</b></td>`
    const delta=Number(num(right-left,d))
    const diff=left===null||right===null?'—':(delta>0?'+':'')+num(delta,d)
    return `<tr data-metric="${key}"><td>${name} <small>${unit}</small></td>${cell(left,0)+cell(right,1)}<td>${diff}</td></tr>`
  }).join('')
}
function launch(p){
  const config={...p,mode:'drive',throttle:100,brake:0,grade:0,steering:0,soc:80}
  const s=create(config),speeds=[s.speed]
  for(let i=0;i<160;i++)speeds.push(step(s,config,.05).speed)
  return speeds
}
export function compareDialog(p,preview,apply){
  const plans=[{...p},{...p,front:120,rear:185,ratio:7.8,radius:.34,wheelbase:2.9,modules:10,capacity:100*10/12}]
  const names=['A','B']
  modal('方案对比',style+`<section id="lab">
    <div class="actions"><select id="abMode" aria-label="对照系统"><option value="0">整车外观</option><option value="3">底盘</option><option value="4">动力电池</option><option value="5">电驱总成</option></select><select id="abCamera" aria-label="同步视角"><option value="0">等轴视图</option><option value="3">左视图</option><option value="5">俯视图</option></select>
    <button id="abCopy">复制 A 到 B</button><button id="abWLTC">对照 WLTC</button><button id="abCLTC">对照 CLTC</button></div>
    <div id="abEnergy" class="hint"></div>
    <div class="compare">${names.map((name,i)=>`<article class="plate" style="--tone:${color[i]}">
      <div class="row"><h3><strong>方案 ${name}</strong><span class="mini" id="line${name}"></span></h3>${button('apply'+name,'应用 '+name)}</div>
      <img id="preview${name}" alt="方案 ${name} 整车预览">
      <details id="config${name}"><summary>调整方案 ${name} 的设计参数</summary><div class="pair"></div></details>
    </article>`).join('')}</div>
    <p id="abDiff" class="hint"></p><p class="hint">两车同步视角。复制 A 到 B 后可只改一个参数，再运行同工况对照。横条按该行最大绝对值归一化。电驱模型 · ${modelTitle(p)}</p>
    <table id="metricsCompare"><thead><tr><th>性能指标</th><th>${label(0,'方案 A')}</th><th>${label(1,'方案 B')}</th><th>B − A</th></tr></thead><tbody></tbody></table>
    <p class="warn" id="abLimit"></p>
    <div id="abPlot"></div>
    <p class="hint">直行初始 SOC 80%，加速使用全踏板。60 km/h 平路匀速 10 分钟后估算能耗与满电续航。坡度为附着和峰值牵引力的理论上界。热管理采用 40% SOC 开始的直流充电。若受限，实际充入功率会下降。空值表示该条件下无法完成。</p>
  </section>`)
  const results=[],curves=[],setups=[]
  const previewOf=i=>preview(plans[i],+$('abMode').value,+$('abCamera').value)
  const renderBoth=()=>names.forEach((n,i)=>$('preview'+n).src=previewOf(i))
  $('abMode').onchange=$('abCamera').onchange=renderBoth
  $('abCopy').onclick=()=>{Object.assign(plans[1],plans[0]);setups[1]();refresh(1);renderBoth()}
  for(const key of ['WLTC','CLTC'])$('ab'+key).onclick=()=>{
    const [a,b]=plans.map(q=>runCycle(q,cycles[key]))
    $('abEnergy').textContent=key+' · 净能耗 A '+num(a.consumption,4)+'　B '+num(b.consumption,4)+' kWh/100 km　'+(a.feasible&&b.feasible?'B − A '+num(b.consumption-a.consumption,4)+' kWh/100 km':'跟速超限，所列为实际轨迹结果')
  }
  const namesCN={wheelbase:'轴距',trackF:'前轮距',trackR:'后轮距',radius:'半径',clearance:'离地间隙',front:'前电机',rear:'后电机',ratio:'速比',modules:'模组',capacity:'容量',layout:'布局',load:'载荷',split:'前轴占比',ambient:'环境温度',flow:'流量',fan:'风扇',charge:'充电请求',pump:'水泵'}
  const display=x=>typeof x==='number'?+x.toFixed(3):typeof x==='boolean'?(x?'开':'关'):x==='single'?'单列':'双列'
  function refresh(i){
    const config=plans[i],name=names[i]
    const r=results[i]=compare(config)
    curves[i]=launch(config)
    $('line'+name).textContent=config.modules+' 模组 · '+num(config.capacity,1)+' kWh · '+r.power+' kW'
    if(!results[1])return
    $('abEnergy').textContent=''
    const changed=Object.keys(namesCN).filter(k=>plans[0][k]!==plans[1][k])
    $('abDiff').textContent=changed.length?'差异 '+changed.length+' 项　'+changed.map(k=>namesCN[k]+' '+display(plans[0][k])+' → '+display(plans[1][k])).join('　·　'):'A 与 B 参数一致'
    $('metricsCompare').tBodies[0].innerHTML=bars(...results)
    const rows=curves[0].map((v,j)=>({t:j*.05,target:v,speed:curves[1][j]}))
    $('abPlot').innerHTML=chart(rows,p,'target','全踏板加速 · km/h',label(0,'方案 A')+'　'+label(1,'方案 B'),970,'ab')
    $('abLimit').textContent=results.map((r,j)=>r.chargeLimit?'方案 '+names[j]+' '+r.chargeLimit:'').filter(Boolean).join(' · ')
  }
  names.forEach((name,i)=>{
    const plan=plans[i],box=$('config'+name).querySelector('.pair'),image=$('preview'+name)
    let redraw
    function edit(k,v){
      designChange(plan,k,v)
      if(k==='modules')controls()
      refresh(i)
      if(['wheelbase','radius','trackF','trackR','clearance','modules','layout','ratio'].includes(k)){
        clearTimeout(redraw)
        redraw=setTimeout(()=>{if(image.isConnected)image.src=previewOf(i)},120)
      }
    }
    function controls(){
      box.innerHTML=designControls(plan)+sliders(plan,'load split ambient flow fan charge')+'<label class="control"><input type="checkbox" data-pump> 启用水泵</label>'
      const pump=box.querySelector('[data-pump]')
      pump.checked=plan.pump
      pump.onchange=()=>edit('pump',pump.checked)
      setupSliders(box,edit)
      setupChoices(box,edit)
    }
    $('apply'+name).onclick=()=>{$('modal').close();apply({...plan})}
    setups[i]=controls
    controls()
    image.src=previewOf(i)
    refresh(i)
  })
}
