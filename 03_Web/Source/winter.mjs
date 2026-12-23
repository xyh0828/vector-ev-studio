import {cycles,runCycle} from './cycles.mjs'
import {$,modal,saveCSV} from './ui.mjs'
import {num} from './charts.mjs'

export function winterStudy(p,key,{ambient,cabinKW,cop,packKW}){
 return [['无供热',0,1,0],['座舱 PTC',cabinKW,1,0],['座舱热泵',cabinKW,cop,0],['热泵 + 电池加热',cabinKW,cop,packKW]].map(([name,d,c,h])=>{
    const heating={cabinKW:d,cop:c,packKW:h}
    const r=runCycle({...p,ambient,heating},cycles[key])
    return {name,heating,r}
 })
}
export function winterDialog(p,key){
 modal('冬季热管理　<small>'+key+' · '+(p.strategy==='fixed'?'固定前轴 '+p.split+'%':'动态分配')+' · 初始 SOC '+p.soc+'%</small>',`<div class="lx-method" id="winter">
 <form id="winterForm" class="actions">
 ${[['ambient','初始 / 环境 ℃',-10,-20,10],['cabinKW','座舱需热 kW',3,0,8],['cop','热泵 COP',2.5,1,5],['packKW','电池加热 kW',4,0,8]].map(([id,title,value,min,max])=>`<label>${title}<input name="${id}" type="number" required step="any" value="${value}" min="${min}" max="${max}"></label>`).join('')}
 <button class="primary">重算四组</button></form><div id="winterResult"></div>
 <p>单独的低温试验，默认 −10 ℃，不修改主页面。PTC 按 1 kW 电功率提供 1 kW 热量，热泵用电按相同需热量除以设定的恒定 COP 估算。电池电加热计入附件用电及包体热平衡，达到 10 ℃ 后停加热，低于阈值时恢复。冷却参数继承当前车辆。</p>
 <p>无供热组仅作能量基线，未满足相同座舱舒适度。回充量为电池端净回充，供热会消耗部分再生能量。未模拟车厢传热、除霜与热泵变工况，不能据此推算具体车型冬季续航。</p></div>`)
 const form=$('winterForm'),box=$('winterResult')
 form.oninput=()=>box.replaceChildren()
 form.onsubmit=e=>{
   e.preventDefault()
   const params=Object.fromEntries([...new FormData(form)].map(([k,v])=>[k,+v]))
   const rows=winterStudy(p,key,params)
   const colors=['#99b3ce','#ffb771','#62e5de','#ca9afa']
   const temps=rows.flatMap(a=>a.r.history.map(s=>s.temp)),lo=Math.floor(Math.min(...temps)),hi=Math.ceil(Math.max(...temps))
   const Y=t=>hi===lo?78:20+120*(hi-t)/(hi-lo)
   box.innerHTML=`<div class="lx-table"><table><thead><tr><th>供热方案</th><th>kWh/100 km</th><th>座舱用电 kWh</th><th>电池加热 kWh</th><th>回充 kWh</th><th>终温 ℃</th><th>跟速 / 供热</th></tr></thead>
   <tbody>${rows.map(({name,r},i)=>`<tr><td style="color:${colors[i]}">${name}</td><td>${num(r.consumption,3)}</td><td>${num(r.last.cabinKWh,3)}</td><td>${num(r.last.packHeaterKWh,3)}</td><td>${num(r.recovered,3)}</td><td>${num(r.last.temp,2)}</td><td>${r.feasible?'可达':'超限'} / ${!i?'基线':r.last.unmetHeatKWh>0?'缺热':'满足'}</td></tr>`).join('')}</tbody></table></div>
   <h3>电池包平均温度 · ℃ <button id="winterData">导出四组逐秒 CSV</button></h3>
   <svg viewBox="0 0 900 170"><path d="M55 20H865 M55 80H865 M55 140H865" stroke="#3b526c"/>
   ${[hi,(lo+hi)/2,lo].map(t=>`<text x="44" y="${Y(t)+4}" text-anchor="end">${num(t,1)}</text>`).join('')}
   ${[0,600,1200,1800].map(t=>`<text x="${55+.45*t}" y="162" text-anchor="middle">${t} s</text>`).join('')}
   ${rows.map(({r},i)=>`<path stroke="${colors[i]}" fill="none" stroke-width="2" stroke-dasharray="${i===0?'6 4':i===2?'4 4':''}" d="${r.history.map((s,j)=>(j?'L':'M')+num(55+.45*j,2)+' '+num(Y(s.temp),3)).join('')}"/>`).join('')}</svg>`
   $('winterData').onclick=()=>saveCSV(rows.flatMap(({name,heating,r})=>r.history.map(s=>({cycle:key,case:name,ambient:params.ambient,strategy:p.strategy,ratio:p.ratio,...heating,...s}))),'EV01_winter_'+key)
 }
 form.requestSubmit()
}
