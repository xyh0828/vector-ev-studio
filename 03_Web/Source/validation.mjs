import {independentTrips} from './drive-study.mjs'
import {curves} from './lab-figures.mjs'
import {solveQR} from './regression.mjs'
import {runCycle} from './cycles.mjs'
import {mapSource,mapURL} from './motor-map.mjs'
import {download,fill,saveCSV} from './ui.mjs'
import {i3,i3Holdout,i3Drive} from '../../04_Simulation/Parameters/Validation/i3.mjs'

const source={
  title:'Battery and Heating Data in Real Driving Cycles',
  authors:'Matthias Steinstraeter, Johannes Buberger, Dimitar Trifonov',
  publisher:'IEEE DataPort · 2020',url:'https://doi.org/10.21227/6jr9-5235',
  license:'https://creativecommons.org/licenses/by/4.0/',
  changes:'BMW i3 60 Ah · TripB01、TripB02，选取 7 列，电流反号为放电正，保留全部采样点。'
}
const template='time_s,speed_kmh,pack_kw,soc_pct,pack_c,ambient_c'
const decimal=/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[Ee][+-]?\d+)?$/
const fields=line=>line.split(',').map(s=>s.trim().replace(/^"([^"]*)"$/,'$1'))

export function parseTrip(text){
  const lines=text.trim().split(/\r?\n/)
  const names=fields(lines.shift())
  const has=k=>names.includes(k)
  const allowed=template.split(',').concat('pack_v','pack_a')
  if(!has('time_s')||!has('speed_kmh'))throw SyntaxError('需要 time_s 与 speed_kmh 两列。')
  if(has('pack_kw')?(has('pack_v')||has('pack_a')):!(has('pack_v')&&has('pack_a')))
    throw SyntaxError('功率输入请选择 pack_kw 或 pack_v 与 pack_a 组合，只用一种。')
  if(names.some(k=>!allowed.includes(k))||new Set(names).size!==names.length)
    throw SyntaxError('表头含重复或不支持的字段，请按模板检查列名。')
  if(lines.length<2)throw RangeError('至少需要两个采样点。')
  let prior
  return lines.map((line,i)=>{
    const values=fields(line),at='第 '+(i+2)+' 行'
    if(values.length!==names.length)throw SyntaxError(at+'列数与表头不一致。')
    const row={}
    for(const [j,k] of names.entries()){
      if(!decimal.test(values[j])||!Number.isFinite(+values[j]))throw SyntaxError(at+' '+k+' 需要有效数字。')
      row[k]=+values[j]
    }
    if(i===0?row.time_s!==0:row.time_s<=prior)throw RangeError(at+'时间须从 0 秒开始且严格递增。')
    if(row.time_s>86400)throw RangeError(at+'时间超过 24 小时。')
    if(row.speed_kmh<0||row.speed_kmh>200)throw RangeError(at+'车速须为 0–200 km/h。')
    if(row.soc_pct<0||row.soc_pct>100)throw RangeError(at+' SOC 须为 0–100%。')
    if(row.pack_c<=-273.15||row.ambient_c<=-273.15)throw RangeError(at+'温度低于物理范围。')
    if(has('pack_v')){
      if(row.pack_v<=0)throw RangeError(at+'电池端电压须为正。')
      row.pack_kw=row.pack_v*row.pack_a/1000
      if(!Number.isFinite(row.pack_kw))throw RangeError(at+'电池功率超出数值范围。')
    }
    prior=row.time_s
    return row
  })
}

const mean=(a,b)=>(a+b)/2
// 积分线性插值功率的负值部分。跨零时仅负半段三角形为回充。
function chargeMean(a,b){
  if(a>=0&&b>=0)return 0
  if(a<=0&&b<=0)return -mean(a,b)
  return Math.min(a,b)**2/(2*Math.abs(a-b))
}
export function validateTrip(text,p){
  const rows=parseTrip(text),first=rows[0],last=rows.at(-1),duration=last.time_s
  const input={...p,mode:'speed',target:first.speed_kmh}
  if('soc_pct' in first)input.soc=first.soc_pct
  if('ambient_c' in first){
    let integral=0
    for(let i=1;i<rows.length;i++)integral+=mean(rows[i-1].ambient_c,rows[i].ambient_c)*(rows[i].time_s-rows[i-1].time_s)
    input.ambient=integral/duration
    if(input.ambient< -20||input.ambient>50)throw RangeError('实测平均环境温度超出 EV 01 允许的 −20 至 50 ℃。')
  }
  const pack0=first.pack_c??input.ambient
  const sim=runCycle(input,rows.map(r=>[r.time_s,r.speed_kmh]),pack0)
  let km=0,net=0,recovered=0,sse=0,sae=0,peak=1,limited=0
  for(let i=0;i<rows.length;i++){
    const r=rows[i],s=sim.history[i]
    const energy=s.used-s.recovered
    let power=null,error=null,measured=null
    if(i){
      const prev=rows[i-1],dt=r.time_s-prev.time_s
      km+=mean(prev.speed_kmh,r.speed_kmh)*dt/3600
      net+=mean(prev.pack_kw,r.pack_kw)*dt/3600
      recovered+=chargeMean(prev.pack_kw,r.pack_kw)*dt/3600
      measured=mean(prev.pack_kw,r.pack_kw)
      power=(energy-prev.sim_kwh)*3600/dt
      error=power-measured
      sse+=error**2*dt
      sae+=Math.abs(error)*dt
      if(i>1&&Math.abs(error)>Math.abs(rows[peak].error_kw))peak=i
      if(s.limit)limited++
    }
    Object.assign(r,{measured_interval_kw:measured,sim_interval_kw:power,error_kw:error,
      sim_speed_kmh:s.speed,speed_error_kmh:s.speed-r.speed_kmh,measured_kwh:net,sim_kwh:energy,
      measured_recovered_kwh:recovered,sim_recovered_kwh:s.recovered,
      sim_soc_pct:s.soc,sim_pack_c:s.temp,limit:s.limit})
  }
  const delta=last.sim_kwh-net
  const metrics={duration_s:duration,samples:rows.length,measured_km:km,sim_km:sim.distance/1000,
    measured_kwh:net,sim_kwh:last.sim_kwh,delta_kwh:delta,relative_pct:net===0?null:delta/Math.abs(net)*100,
    measured_kwh100km:km>0?100*net/km:null,sim_kwh100km:sim.distance>0?sim.consumption:null,
    measured_recovered_kwh:recovered,sim_recovered_kwh:sim.recovered,
    rmse_kw:Math.sqrt(sse/duration),mae_kw:sae/duration,peak_error_s:rows[peak].time_s,
    tracking_error_kmh:sim.maxTrackingError,feasible:sim.feasible,limited_intervals:limited,limits:sim.limits,
    end_soc_error_pp:'soc_pct' in last?last.sim_soc_pct-last.soc_pct:null,
    end_pack_error_c:'pack_c' in last?last.sim_pack_c-last.pack_c:null}
  for(const [name,value] of Object.entries(metrics)){
    if(typeof value==='number'&&!Number.isFinite(value))throw RangeError(name+' 超出数值范围，请检查数据与单位。')
  }
  return {rows,peak,input,pack0,metrics}
}

const n=(v,d=2)=>v===null?'—':v.toFixed(d)
const sign=(v,d=2)=>Number(n(v,d))===0?n(0,d):(v>0?'+':'')+n(v,d)
const method='电池端放电为正。按实测时间戳逐段回放，车速线性插值，实测功率取端点均值，仿真功率取各段电池净电量差除以时长。误差为仿真减实测，RMSE、MAE 按时长加权。'
const channels=[
  ['电池功率','kW','measured_interval_kw','sim_interval_kw'],
  ['功率误差','kW',null,'error_kw'],
  ['累计净电量','kWh','measured_kwh','sim_kwh'],
  ['车速','km/h','speed_kmh','sim_speed_kmh'],
  ['SOC','%','soc_pct','sim_soc_pct'],
  ['电池温度','℃','pack_c','sim_pack_c']
]
function chart(root,{rows,peak}){
  const get=k=>root.querySelector('[data-v="'+k+'"]')
  const select=get('channel'),seek=get('seek'),chart=get('graph')
  const last=rows.length-1
  let start,end,left,right
  select.innerHTML=channels.map(([name,unit,key],i)=>key&&!(key in rows[0])?'':`<option value="${i}">${name} · ${unit}</option>`).join('')
  function read(){
    const r=rows[+seek.value]
    const [,unit,a,b]=channels[select.value]
    get('read').innerHTML=`${n(r.time_s,3)} s　${a?`<b>实测 ${n(r[a],3)}</b>　`:''}<strong>${a?'仿真':'差值'} ${n(r[b],3)}</strong> ${unit}　${r.limit}`
    get('cursor').style.left=(r.time_s-left)*100/(right-left)+'%'
    fill(seek)
  }
  function draw(index){
    const [,,a,b]=channels[select.value],position=rows[index].time_s
    const zoom=get('zoom').checked
    start=zoom?rows.findIndex(r=>r.time_s>=position-10):0
    end=zoom?rows.findLastIndex(r=>r.time_s<=position+10):last
    const minIndex=b.endsWith('_kw')?1:0
    if(end<=Math.max(minIndex,start))end=Math.min(last,Math.max(minIndex,start)+1)
    if(start===end)start--
    left=rows[start].time_s
    right=rows[end].time_s
    seek.min=Math.max(start,minIndex)
    seek.max=end
    seek.value=Math.max(index,minIndex)
    let lo=Infinity,hi=-Infinity
    for(let i=+seek.min;i<=end;i++){
      const r=rows[i]
      lo=Math.min(lo,r[b],a?r[a]:Infinity)
      hi=Math.max(hi,r[b],a?r[a]:-Infinity)
    }
    const x=t=>(t-left)/(right-left)*1000
    const y=v=>lo===hi?80:155-(v-lo)/(hi-lo)*150
    function path(key){
      let d=''
      for(let i=+seek.min;i<=end;i++){
        const r=rows[i]
        if(key.endsWith('_kw'))d+=(d?'L':'M')+x(rows[i-1].time_s).toFixed(2)+' '+y(r[key]).toFixed(2)+'H'+x(r.time_s).toFixed(2)
        else d+=(d?'L':'M')+x(r.time_s).toFixed(2)+' '+y(r[key]).toFixed(2)
      }
      return d
    }
    get('lines').innerHTML=`${lo<0&&hi>0?`<path d="M0 ${y(0)}H1000" stroke="#678499" stroke-dasharray="4,4"/>`:''}
      <path d="${path(b)}" stroke="#53e0df"/>${a?`<path d="${path(a)}" stroke="#ffbd79" opacity=".78"/>`:''}`
    get('ys').innerHTML=`<span>${n(hi,2)}</span><span>${n(mean(lo,hi),2)}</span><span>${n(lo,2)}</span>`
    get('xs').innerHTML=`<span>${n(left,1)} s</span><span>${n(mean(left,right),1)} s</span><span>${n(right,1)} s</span>`
    read()
  }
  get('plot').onclick=()=>{
    const [title,unit,a,b]=channels[select.value]
    const series=(key,label)=>{
      const pts=[]
      for(let i=+seek.min;i<=end;i++){
        if(key.endsWith('_kw')&&rows[i-1].time_s>=left)pts.push([rows[i-1].time_s,rows[i][key]])
        pts.push([rows[i].time_s,rows[i][key]])
      }
      return {label,pts}
    }
    const data=[series(b,a?'仿真':'差值')]
    if(a)data.push(series(a,'实测'))
    download('行程对照_'+b+'.svg',curves(data,title,unit),'image/svg+xml')
  }
  seek.oninput=read
  select.onchange=get('zoom').onchange=()=>draw(+seek.value)
  get('peak').onclick=()=>{select.value=1;get('zoom').checked=true;draw(peak)}
  chart.onclick=event=>{
    const box=chart.getBoundingClientRect(),t=left+(event.clientX-box.left)/box.width*(right-left)
    const index=rows.findIndex(r=>r.time_s>=t)
    seek.value=index<0?end:index
    read()
  }
  draw(peak)
}


// 时刻 k 的极化状态仅由此前输入驱动。电流按端点左保持，初始极化为零。
function basis(rows,tau){
  const x=[new Float64Array(rows.length).fill(1),Float64Array.from(rows,r=>r.soc_pct),Float64Array.from(rows,r=>-r.pack_a)]
  if(tau){
    const z=new Float64Array(rows.length)
    for(let i=1;i<rows.length;i++){
      const weight=-Math.expm1(-(rows[i].time_s-rows[i-1].time_s)/tau)
      z[i]=z[i-1]+weight*(x[2][i-1]-z[i-1])
    }
    x.push(z)
  }
  return x
}
function predict(rows,coeff,tau){
  const x=basis(rows,tau),values=new Float64Array(rows.length)
  let sum=0,sq=0,abs=0
  for(let i=0;i<rows.length;i++){
    for(let j=0;j<x.length;j++)values[i]+=x[j][i]*coeff[j]
    const e=values[i]-rows[i].pack_v
    sq+=e*e
    abs+=Math.abs(e)
    sum+=e
  }
  if(!Number.isFinite(sq))throw RangeError('电压预测超出数值范围，请检查输入单位。')
  return {values,stats:{rmse_v:Math.sqrt(sq/rows.length),mae_v:abs/rows.length,bias_v:sum/rows.length}}
}
const taus=[.5,1,2,5,10,20,50,100,200]
function ranges(rows){
  const out={}
  for(const k of ['soc_pct','pack_a','pack_c']){
    if(!(k in rows[0]))continue
    let min=Infinity,max=-Infinity
    for(const r of rows){min=Math.min(min,r[k]);max=Math.max(max,r[k])}
    out[k]=[min,max]
  }
  return out
}
export function batteryStudy(train,test){
  for(const rows of [train,test]){
    if(!('pack_a' in rows[0]&&'pack_v' in rows[0]&&'soc_pct' in rows[0]))throw RangeError('两趟行程均须包含 pack_v、pack_a 和 soc_pct。')
  }
  if(train.length<=5)throw RangeError('标定行程需多于 5 个样本，且应覆盖充分的电流变化。')
  if(train.length===test.length&&train.every((r,i)=>r.pack_a===test[i].pack_a&&r.pack_v===test[i].pack_v))
    throw RangeError('电压和电流序列相同，请另选独立的完整留出行程。')
  const volt=Float64Array.from(train,r=>r.pack_v)
  function fit(tau){
    const coeff=solveQR(basis(train,tau),volt)
    return {tau,coeff,training:predict(train,coeff,tau).stats}
  }
  const base=fit(null)
  const grid=taus.map(fit)
  const rc=grid.reduce((best,x)=>x.training.rmse_v<best.training.rmse_v?x:best)
  for(const model of [base,rc]){
    if(model.coeff.some(c=>!Number.isFinite(c)||c<=0))throw RangeError('线性开路电压项或电阻为非正值，辨识不满足本模型的物理假设。')
  }
  const range=ranges(train),keys=Object.keys(range).filter(k=>k in test[0])
  const holdout=test.map(r=>({time_s:r.time_s,pack_v:r.pack_v,pack_a:r.pack_a,soc_pct:r.soc_pct,pack_c:r.pack_c,
    outside:keys.some(k=>r[k]<range[k][0]||r[k]>range[k][1])}))
  const models=[base,rc].map(({tau,coeff,training})=>{
    const {values,stats}=predict(test,coeff,tau),label=tau?'rc':'rint'
    for(const [i,r] of holdout.entries()){
      r[label+'_v']=values[i]
      r[label+'_error_v']=values[i]-r.pack_v
    }
    const [a,b,r0,r1]=coeff
    return {label,offset_v:a,slope_v_per_pct:b,r0_ohm:r0,r1_ohm:r1,tau_s:tau,c1_f:tau?tau/r1:null,training,holdout:stats}
  })
  return {holdout,summary:{models,grid:grid.map(x=>[x.tau,x.training.rmse_v]),train_range:range,test_range:ranges(test),
    train_n:train.length,test_n:test.length,outside_n:holdout.filter(r=>r.outside).length}}
}

function mountBattery(root,rows,sample,file){
  if(!('pack_a' in rows[0]&&'soc_pct' in rows[0])){
    root.innerHTML='<p>独立电池辨识需要两趟含 pack_v、pack_a 和 soc_pct 的实测行程。当前文件缺少相应列。</p>'
    return
  }
  root.innerHTML=`<h3>电池辨识　·　独立行程检验</h3>
    <p>用上方行程拟合端电压，再用同一电池的另一趟行程检验。只检验给定实测电流与 SOC 后的电压重构，不推算 SOC，不写入 EV 01。</p>
    <div class="ev-val-bar">${sample?'<button data-v="b02">用 TripB02 检验</button>':''}
      <button data-v="test">导入同车留出 CSV</button><input type="file" data-v="testFile" accept=".csv,text/csv" hidden></div>
    <div data-v="batteryOut" aria-live="polite"></div>
    <details><summary>辨识方法与适用范围</summary><p>Rint 取 U = a + b × SOC − R₀ I。一阶 RC 再减极化电压 R₁ z，时间常数 τ = R₁ C₁。每趟初始 z = 0，后续按前一采样电流作零阶保持。候选 τ 为 ${taus.join('、')} 秒。各候选采用 QR 最小二乘，以标定集最低电压 RMSE 选择。每个测点等权，建议等周期记录。</p>
    <p>仅适用于同一电池的独立行程，需自行确认没有截取或重复片段。这里的开路电压为局部线性近似，未辨识温度依赖与初始极化。超范围点按原值保留并计入误差。只提供总功率时无法区分电压和电流。</p></details>`
  const get=k=>root.querySelector('[data-v="'+k+'"]')
  const output=get('batteryOut'),testFile=get('testFile')
  function run(text,name){
    try{
      const {holdout,summary}=batteryStudy(rows,parseTrip(text))
      const [base,rc]=summary.models
      const fmt=(r,k)=>k in r?r[k].map(x=>n(x,1)).join(' 至 '):'缺测'
      const span=r=>`SOC ${fmt(r,'soc_pct')}%，电流 ${fmt(r,'pack_a')} A，包温 ${fmt(r,'pack_c')} ℃`
      const diff=rc.holdout.rmse_v-base.holdout.rmse_v
      output.innerHTML=`<p data-v="testName"></p>
        ${text===i3Holdout?'<p>TripB02 车速在 39.2–39.3 s 从 16.04 降至 5.15 km/h，采集可能不连续。此处按原始时间戳、电流与 SOC 重构端电压，不使用车速。若有缺帧，极化状态会受影响。</p>':''}
        <div class="ev-val-table"><table><thead><tr><th>电压模型</th><th>标定 RMSE</th><th>留出 RMSE</th><th>留出 MAE</th><th>留出均差</th></tr></thead><tbody>
        ${summary.models.map(m=>`<tr><td>${m.tau_s?'一阶 RC':'Rint'}</td><td>${n(m.training.rmse_v,3)} V</td><td>${n(m.holdout.rmse_v,3)} V</td><td>${n(m.holdout.mae_v,3)} V</td><td>${sign(m.holdout.bias_v,3)} V</td></tr>`).join('')}
        </tbody></table></div>
        <p class="ev-val-note">一阶 RC 相对 Rint 的留出 RMSE 变化为 ${sign(diff,3)} V。${diff>0?'在该留出行程中，一阶 RC 电压误差更大。':'两趟行程的结果不代表其他使用条件。'}</p>
        <p>一阶 RC　R₀ ${n(rc.r0_ohm*1000,2)} mΩ　R₁ ${n(rc.r1_ohm*1000,2)} mΩ　C₁ ${n(rc.c1_f,1)} F　τ ${rc.tau_s} s</p>
        <p>标定　${span(summary.train_range)}<br>留出　${span(summary.test_range)}<br>按共有字段检查，${summary.outside_n} / ${summary.test_n} 个留出点超出标定范围。</p>
        <div class="ev-val-bar"><button data-v="voltage">导出留出电压 CSV</button><button data-v="model">导出电池参数 JSON</button></div>`
      get('testName').textContent='标定 '+file+'　→　留出 '+name
      get('voltage').onclick=()=>saveCSV(holdout,'EV01_留出电压')
      get('model').onclick=()=>download('EV01_电池辨识.json',JSON.stringify({train:file,test:name,source:sample?source:'用户导入',...summary},null,2),'application/json')
    }catch(e){
      output.textContent='电池辨识未完成。'+e.message
    }
  }
  if(sample)get('b02').onclick=()=>run(i3Holdout,'TripB02.csv')
  get('test').onclick=()=>testFile.click()
  testFile.onchange=async()=>{
    const csv=testFile.files[0]
    if(!csv)return
    testFile.value=''
    try{run(await csv.text(),csv.name)}
    catch(e){output.textContent='留出文件读取失败。'+e.message}
  }
}

const chartHTML=`    <div class="ev-val-chart">
      <div class="ev-val-bar"><select data-v="channel" aria-label="测量对照曲线"></select>
        <label><input type="checkbox" data-v="zoom"> 局部 ±10 s</label>
        <button data-v="peak">定位最大功率偏差</button><button data-v="plot">曲线 SVG</button>
        <output data-v="read"></output></div>
      <div class="ev-val-plot">
        <div data-v="ys"></div>
        <div data-v="graph"><svg data-v="lines" viewBox="0 0 1000 160" preserveAspectRatio="none" role="img" aria-label="行程时间序列"></svg><i data-v="cursor"></i></div>
        <div data-v="xs"></div>
      </div>
      <input data-v="seek" type="range" aria-label="实测行程时间点" step="1">
    </div>
`

function independent(root,train,test,names,sample){
  const {model,result}=independentTrips(train,test)
  const {rows,metrics:m}=result
  const card=(k,v,u)=>`<div><span>${k}</span><b>${v} <small>${u}</small></b></div>`
  const line=(key,u,d)=>`<tr><td>${u}</td><td>${n(m['measured_'+key],d)}</td><td>${n(m['sim_'+key],d)}</td><td>${sign(m['sim_'+key]-m['measured_'+key],d)}</td></tr>`
  const optional=(k,t,u)=>`<tr><td>${t}</td>${k in rows.at(-1)?`<td>${n(rows.at(-1)[k])}</td><td>${n(rows.at(-1)['sim_'+k])}</td><td>${sign(rows.at(-1)['sim_'+k]-rows.at(-1)[k])} ${u}</td>`:'<td colspan="3">行程未提供所需通道</td>'}</tr>`
  const methodText='按时间加权最小二乘标定电池端功率。输入为车速、车速三次项、单位质量动能的正负变化率和常数项。原始采样逐段积分，按累计满 1 s 划窗，保留末窗。功率每窗保持，回充按负功率计算。标定净电量与 SOC 变化估算有效容量。热模型用功率平方与环境温差拟合，按留出行程的预测功率及环境温度积分。留出行程只提供速度、环境和初始状态。未区分坡度、采暖或冷却控制，不能外推至其他车辆。'
  root.innerHTML=`<div class="ev-val-bar"><strong data-v="title"></strong>
    <button data-v="csv">误差 CSV</button><button data-v="json">冻结参数 JSON</button></div>
    <p class="ev-val-note">同车独立行程 · 速度驱动的经验模型　/　${n(m.km,3)} km　·　${test.length.toLocaleString()} 点　·　${m.windows} 个时间窗</p>
    <div class="ev-val-metrics">${card('功率 RMSE',n(m.rmse_kw),'kW')+card('功率 MAE',n(m.mae_kw),'kW')+card('净能耗相对偏差',m.relative_pct==null?'未定义':sign(m.relative_pct),'%')+card('回充偏差',sign(m.recovery_error_kwh,4),'kWh')}</div>
    ${chartHTML}
    <div class="ev-val-table"><table><thead><tr><th>留出指标</th><th>实测</th><th>预测</th><th>预测 − 实测</th></tr></thead><tbody>
    ${line('kwh','电池净电量 · kWh',4)+line('kwh100km','百公里能耗 · kWh',3)+line('recovered_kwh','回充 · kWh',4)+optional('soc_pct','终点 SOC · %','百分点')+optional('pack_c','终点温度 · ℃','℃')}</tbody></table></div>
    <details><summary>标定方法、输入边界与数据质量</summary><p>${methodText}</p><p>时间间隔超过 1 s 或速度跳变超过 1 g 时拒绝整车验证。仅使用同车独立完整行程。数据没有前后轴独立转矩和转速，无法验证 EV 01 双电机分配。没有 SOC 或温度通道时，相应指标不具备验证条件。</p></details>
    ${sample?`<p class="ev-val-origin">BMW i3 60 Ah　·　TripB01 和 TripB03 提取七列，电流反号。<a href="${source.url}" target="_blank" rel="noopener">${source.title}</a> · ${source.authors} · ${source.publisher} · <a href="${source.license}" target="_blank" rel="noopener">CC BY 4.0</a></p>`:''}`
  chart(root,result)
  root.querySelector('[data-v="title"]').textContent=names[0]+' 标定　→　'+names[1]+' 独立验证'
  root.querySelector('[data-v="csv"]').onclick=()=>saveCSV(rows,'同车留出误差')
  root.querySelector('[data-v="json"]').onclick=()=>download('同车独立验证.json',JSON.stringify({names,source:sample?{...source,changes:'TripB01 和 TripB03 选取 7 列，放电为正'}:'用户导入',methodText,
    features:['constant','v_mps','v_mps^3','positive_delta_ke_per_kg_s','negative_delta_ke_per_kg_s'],thermal:['kW^-2 K/s','1/s'],model,metrics:m},null,2),'application/json')
}

function show(root,result,sample,file){
  const {input,pack0,metrics:m,rows}=result
  const card=(name,value,unit)=>`<div><span>${name}</span><b>${value} <small>${unit}</small></b></div>`
  const limits=m.limits.length?` · ${m.limited_intervals} 段有限制记录 · ${m.limits.join('，')}`:''
  const title=sample?'BMW i3 · TripB01':'本地行程'
  const relative=m.relative_pct===null?'实测净电量为零，比例未定义':sign(m.relative_pct)+'%'
  const row=(name,key,d=3)=>{
    const x=m['measured_'+key],y=m['sim_'+key]
    return `<tr><td>${name}</td><td>${n(x,d)}</td><td>${n(y,d)}</td><td>${x===null||y===null?'—':sign(y-x,d)}</td></tr>`
  }
  const end=(name,key,d=2)=>{
    const r=rows.at(-1)
    return key in r?`<tr><td>${name}</td><td>${n(r[key],d)}</td><td>${n(r['sim_'+key],d)}</td><td>${sign(r['sim_'+key]-r[key],d)}</td></tr>`:''
  }
  root.innerHTML=`
    <div class="ev-val-bar"><strong data-v="title"></strong><span>${m.samples.toLocaleString('en-US')} 点　${n(m.duration_s,2)} s</span>
      <button data-v="csv">导出对照 CSV</button><button data-v="json">实验记录 JSON</button></div>
    <p class="ev-val-note">${sample?'跨车型对照 · BMW i3 的实测车速驱动 EV 01。两车的质量、电池容量、热管理与附件负载不同，差值不能用于证明 EV 01 的预测精度。':'当前 EV 01 按导入速度回放。请核对采集车型、坡度、载荷和附件负载，使用未参与调参的独立行程检验模型。'}</p>
    <div class="ev-val-metrics">
      ${card('功率 RMSE',n(m.rmse_kw),'kW')+card('功率 MAE',n(m.mae_kw),'kW')+card('净电量偏差',sign(m.delta_kwh,3),'kWh')+card('最大跟速误差',n(m.tracking_error_kmh,3),'km/h')}
    </div>
    ${chartHTML}
    <p class="${m.feasible?'':'ev-val-note'}">${m.feasible?'采样点跟速误差低于 0.01 km/h':'有采样点无法跟速，结果按实际轨迹统计，不宜直接比较能耗'}${limits}。净电量相对偏差 ${relative}。</p>
    <div class="ev-val-table"><table><thead><tr><th>全程指标</th><th>实测</th><th>EV 01</th><th>差值</th></tr></thead><tbody>
      ${row('里程 · km','km')+row('电池净电量 · kWh','kwh')+row('净能耗 · kWh/100 km','kwh100km')+row('回充 · kWh','recovered_kwh')+end('终点 SOC · %（差值为百分点）','soc_pct')+end('终点包温 · ℃','pack_c')}
    </tbody></table></div>
    <p>${input.driveModel==='map'?'电驱损耗图':'固定效率'} · ${input.strategy==='optimal'?'动态分配':'前轴 '+input.split+'%'} · 速比 ${input.ratio} · 坡度 ${input.grade}% · 载荷 ${input.load} kg · 初始 SOC ${n(input.soc,1)}% · 初始包温 ${n(pack0,1)} ℃ · 恒定环境 ${n(input.ambient,2)} ℃</p>
    <details><summary>对齐与误差计算方法</summary><p>${method} 区间读数标在末时刻，回充量按负功率段积分，跨零区间按线性过零分段。相对偏差以实测净电量的绝对值作分母。未移动峰值，未做滤波或时间平移。短间隔车速量化误差会放大加速度及瞬时功率偏差，需结合累计电量判断。</p></details>
    ${!sample?'<div class="ev-val-bar"><button data-v="withTrain">以此行程标定，导入同车整车留出 CSV</button><input data-v="withFile" type="file" accept=".csv,text/csv" hidden></div><p data-v="driveErr" role="alert"></p>':''}
    <div class="ev-val-battery"></div>
    ${sample?`<p class="ev-val-origin">${source.changes} <a href="${source.url}" target="_blank" rel="noopener noreferrer">${source.title}</a> · ${source.authors} · ${source.publisher} · <a href="${source.license}" target="_blank" rel="noopener noreferrer">CC BY 4.0</a></p>`:''}
  `
  root.querySelector('[data-v="title"]').textContent=sample?title:title+' · '+file
  root.querySelector('[data-v="csv"]').onclick=()=>saveCSV(rows,'EV01_行程对照')
  root.querySelector('[data-v="json"]').onclick=()=>{
    const model=input.driveModel==='map'?{mapSource,mapURL}:'固定效率'
    const record={file,source:sample?source:'用户导入',method,model,input,initial_pack_c:pack0,metrics:m}
    download('EV01_实验记录.json',JSON.stringify(record,null,2),'application/json')
  }
  chart(root,result)
  if(!sample){
    const second=root.querySelector('[data-v="withFile"]')
    root.querySelector('[data-v="withTrain"]').onclick=()=>second.click()
    second.onchange=async()=>{
      const hold=second.files[0]
      if(!hold)return
      second.value=''
      try{independent(root,rows,parseTrip(await hold.text()),[file,hold.name],false)}
      catch(e){root.querySelector('[data-v="driveErr"]').textContent=e.message}
    }
  }
  mountBattery(root.querySelector(".ev-val-battery"),rows,sample,file)
}
export function mountValidation(container,p,ready){
  const input={...p}
  container.innerHTML=`<div class="ev-val">
    <div class="ev-val-bar">
      <button data-v="drive" class="on">同车验证 · B01 → B03</button><button data-v="import">导入实测 CSV</button><input type="file" data-v="file" accept=".csv,text/csv" hidden>
      <button data-v="sample">跨车型对照与电压辨识</button><button data-v="template">下载模板</button>
    </div>
    <details data-v="help"><summary>CSV 字段、单位与初始条件</summary>
      <p>首行为英文表头，逗号分隔。必填 time_s（从 0 开始严格递增的秒数）、speed_kmh（0–200 km/h）、pack_kw（电池端 kW，放电为正）。也可用 pack_v（V）与 pack_a（A，放电为正）替代 pack_kw。</p>
      <p>可选 soc_pct（%）、pack_c（包温 ℃）和 ambient_c（环境 ℃）。有实测时用首个 SOC、首个包温和全程时间加权环境均温。缺列时采用当前方案的 SOC、环境温度，缺包温时初始包温与环境同温。其余参数保持当前方案。每次导入一趟完整行程，最长 24 小时，不要拼接多趟行程。</p>
    </details>
    <p data-v="error" role="alert"></p>
    <div data-v="result"></div>
  </div>`
  const root=container.querySelector('.ev-val')
  const get=k=>root.querySelector('[data-v="'+k+'"]')
  const output=get('result'),error=get('error'),file=get('file')
  const controls=[get('import'),get('sample'),get('drive')]
  async function load(csv,drive=false){
    ready(false)
    for(const b of controls)b.classList.toggle('on',b===get(drive?'drive':csv?'import':'sample'))
    controls.forEach(b=>b.disabled=true)
    error.textContent=''
    output.textContent='正在按原始时间戳回放整段行程…'
    try{
      await new Promise(done=>setTimeout(done,25))
      const text=csv?await csv.text():i3
      if(!root.isConnected)return
      if(drive)independent(output,parseTrip(i3),parseTrip(i3Drive),['TripB01','TripB03'],true)
      else show(output,validateTrip(text,input),!csv,csv?csv.name:'TripB01.csv')
      ready(true)
    }catch(e){
      output.replaceChildren()
      error.textContent='对照未完成。'+e.message
      get('help').open=true
    }finally{
      controls.forEach(b=>b.disabled=false)
    }
  }
  get('template').onclick=()=>download('EV01_实测模板.csv','\ufeff'+template+'\r\n','text/csv;charset=utf-8')
  get('import').onclick=()=>file.click()
  file.onchange=()=>{if(file.files.length)load(file.files[0]);file.value=''}
  get('sample').onclick=()=>load()
  get('drive').onclick=()=>load(null,true)
  load(null,true)
}
