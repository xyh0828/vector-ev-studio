import {motor} from './sim.mjs'
export const metrics={
 speed:['实际车速','km/h'],acc:['纵向加速度','m/s²'],rpm:['电机转速','rpm'],torque:['电机转矩','N·m'],
 curveT:['转矩特性','N·m'],curveP:['功率特性','kW'],power:['电池功率','kW'],soc:['电池 SOC','%'],
 current:['电池电流','A'],temp:['电池温度','°C'],used:['放电 / 回收','kWh'],frontPower:['前轴 / 后轴功率','kW'],
 flow:['能量流向','kW'],motorTemp:['电机温度','°C'],inverterTemp:['逆变器温度','°C'],voltage:['端电压','V'],distance:['行驶距离','m'],target:['目标 / 实际速度','km/h']
}
export const num=(v,d=1)=>v==null?'—':v.toFixed(d)
const extra={used:'recovered',frontPower:'rearPower',target:'speed'}
export function plot(records,p,key,color,w,h,id){
 const last=records.at(-1),selector=key==='curveT'?'torque':key==='curveP'?'power':'',second=extra[key]
 const rows=selector?Array.from({length:181},(_,i)=>({t:i*100,...motor(p,i*100)})):records
 const field=selector||key
 if(key==='flow'){
  const names=last.mode==='charge'?['直流桩','配电单元','动力电池']:last.power<0?['车轮','电驱','电池']:['电池','电驱','车轮']
  return names.map((n,i)=>`<text x="${w*(1+i*2)/6}" y="${h/2}" text-anchor="middle" style="font-size:14px;fill:${color}">${n}</text>${i<2?`<text x="${(i+1)*w/3}" y="${h/2}" text-anchor="middle" style="font-size:18px">⟶</text>`:''}`).join('')+`<text x="${w/2}" y="${h-6}" text-anchor="middle">${last.status} · 端功率 ${num(last.power)} kW</text>`
 }
 const x0=rows[0].t,x1=rows.at(-1).t
 let lo=Infinity,hi=-Infinity
 for(const r of rows){
   const a=r[field],b=second?r[second]:a
   lo=Math.min(lo,a,b);hi=Math.max(hi,a,b)
 }
 if(!['soc','temp','motorTemp','inverterTemp','voltage'].includes(key)){hi=Math.max(0,hi);lo=Math.min(0,lo)}
 const border=hi===lo?1:(hi-lo)*.09
 if(hi===lo){lo-=border;hi+=border}
 const digits=hi-lo<.2?3:hi-lo<1?2:hi-lo<10?1:0
 const x=t=>49+(t-x0)/(x1===x0?1:x1-x0)*(w-58),y=v=>12+(hi-v)/(hi-lo)*(h-35)
 const samples=rows.length>w*2?rows.filter((_,i)=>i%Math.ceil(rows.length/w)===0||i===rows.length-1):rows
 const poly=k=>samples.map((r,i)=>(i?'L':'M')+x(r.t).toFixed(2)+' '+y(r[k]).toFixed(2)).join('')
 const path=poly(field),axis=selector?'rpm':'s'
 const grid=[0,.5,1].map(f=>{const v=lo+f*(hi-lo)
  return `<path d="M47 ${y(v)}H${w-8}" stroke="#324354" stroke-dasharray="2 4"/><text x="41" y="${y(v)+4}" text-anchor="end">${num(v,digits)}</text>`}).join('')
 const ticks=[0,.25,.5,.75,1].map(f=>{
   const t=x0+f*(x1-x0)
   return `<text x="${49+f*(w-58)}" y="${h-4}" text-anchor="${f===0?'start':f===1?'end':'middle'}">${x0===x1&&f>0?'':num(t,x1-x0<5?1:0)+(f===1?' '+axis:'')}</text>`
 }).join('')
 const initial=x0===x1?`<text x="${(w+40)/2}" y="${h*.5}" text-anchor="middle" fill="#93aaa7">暂停 · 当前采样值</text>`:''
 return `<defs><linearGradient id="area${id}" x2="0%" y2="100%"><stop stop-color="${color}" stop-opacity=".22"/><stop offset="1" stop-color="${color}" stop-opacity=".01"/></linearGradient></defs>${grid}${ticks}${initial}<path fill="url(#area${id})" d="${path}L${x(x1)} ${h-23}H49Z"/><path class="line" stroke="${color}" d="${path}"/>${second?`<path class="line" stroke="#ffb771" stroke-dasharray="5 3" d="${poly(second)}"/>`:''}<circle cx="${x(x1)}" cy="${y(rows.at(-1)[field])}" r="3.3" fill="${color}"/>`
}
export function charts(container){
 const keys=['speed','power','soc'],colors=['#6ed8c1','#eab06f','#95b7e7']
 const opts=Object.entries(metrics).map(([key,[n]])=>`<option value="${key}">${n}</option>`).join('')
 container.innerHTML=keys.map((k,i)=>`<div class="chart"><div class="row"><select title="切换曲线">${opts}</select><output style="color:${colors[i]}"></output><button class="chartNext" aria-label="下一张曲线">${i+1} / 3　›</button></div><svg xmlns="http://www.w3.org/2000/svg"></svg></div>`).join('')
 const items=[...container.children].map((el,i)=>{
   const sel=el.querySelector('select'),svg=el.querySelector('svg'),out=el.querySelector('output')
   el.querySelector('.chartNext').onclick=()=>{container.scrollLeft=container.clientWidth*((i+1)%3)}
   sel.value=keys[i];sel.onchange=()=>keys[i]=sel.value
   return {svg,out,sel}
 })
 return {render(records,p){
    if(!container.clientHeight)return
    items.forEach(({svg,out},i)=>{
      const key=keys[i],w=svg.clientWidth,h=svg.clientHeight,s=records.at(-1)
      const field=key==='curveT'?'torque':key==='curveP'||key==='flow'?'power':key
      const value=key.startsWith('curve')?motor(p,s.rpm)[field]:s[field]
      out.innerHTML=num(value,key==='soc'?2:1)+(extra[key]?` <span style="color:#ffb771">/ ${num(s[extra[key]])}</span>`:'')+' '+metrics[key][1]
      svg.setAttribute('viewBox',`0 0 ${w} ${h}`)
      svg.innerHTML=plot(records,p,key,colors[i],w,h,i)
      svg.onmousemove=e=>{
        const f=Math.max(0,Math.min(1,(e.clientX-svg.getBoundingClientRect().left-49)/(w-58)))
        const at=records[Math.round((records.length-1)*f)]
        const title=key.startsWith('curve')?`${Math.round(18000*f)} rpm · ${num(motor(p,18000*f)[field])}`:`${num(at.t)} s · ${num(at[field],3)}${extra[key]?' / '+num(at[extra[key]],3):''}`
        svg.parentNode.title=title+' '+metrics[key][1]
      }
    })
 },svg(){
   const w=items[0].svg.clientWidth,h=items[0].svg.clientHeight+44
   return `<svg xmlns="http://www.w3.org/2000/svg" width="${w+40}" height="${h*3}" viewBox="0 0 ${w+40} ${h*3}"><style>text{font:12px sans-serif;fill:#c7d4e3}.line{stroke-width:2;fill:none}</style><rect width="100%" height="100%" fill="#121b27"/>${items.map(({svg,out},i)=>`<g transform="translate(20,${i*h+30})"><text x="0" y="-10">${metrics[keys[i]][0]} · ${out.textContent}</text>${svg.innerHTML}</g>`).join('')}</svg>`
 }}
}
