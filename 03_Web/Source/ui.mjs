import {Box,Activity,Columns2,Route,MonitorPlay,Camera,Scan,Maximize,RotateCcw,Settings2,Layers,ChevronsDownUp,Search,X,CarFront,Eye,EyeOff,ChevronDown,Boxes,House,Orbit,Ruler,ChevronLeft,ChevronRight,Download,StepBack,Play,Pause,BatteryCharging,Cog,Disc,Wind,Zap,Armchair,Component,CircleDot as Steering,ScanLine,SlidersHorizontal,PanelsTopLeft,Gauge,Slice,Expand,Network,Move3d,Focus,PackageOpen,ArrowRight,ArrowLeft,MousePointer2,Info,ChartLine,FileDown} from 'lucide'
const icons={box:Box,activity:Activity,columns:Columns2,route:Route,monitor:MonitorPlay,camera:Camera,scan:Scan,max:Maximize,reset:RotateCcw,settings:Settings2,layers:Layers,fold:ChevronsDownUp,search:Search,x:X,car:CarFront,eye:Eye,hide:EyeOff,down:ChevronDown,cube:Boxes,home:House,orbit:Orbit,ruler:Ruler,left:ChevronLeft,right:ChevronRight,download:Download,back:StepBack,play:Play,pause:Pause,battery:BatteryCharging,cog:Cog,disc:Disc,wind:Wind,zap:Zap,seat:Armchair,component:Component,steer:Steering,scanline:ScanLine,sliders:SlidersHorizontal,layout:PanelsTopLeft,gauge:Gauge,slice:Slice,expand:Expand,network:Network,move:Move3d,target:Focus,open:PackageOpen,next:ArrowRight,prev:ArrowLeft,pick:MousePointer2,info:Info,chart:ChartLine,file:FileDown}
export const $=id=>document.getElementById(id)
export const icon=name=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name].map(([tag,a])=>`<${tag} ${Object.entries(a).map(([k,v])=>k+'="'+v+'"').join(' ')}/>`).join('')}</svg>`
export const button=(id,title,i,extra='')=>`<button id="${id}" ${extra}>${i?icon(i):''}${title}</button>`
export const options=(a,x)=>Array.isArray(a)?a.map((t,i)=>`<option value="${i}" ${i===x?'selected':''}>${t}</option>`).join(''):Object.entries(a).map(([i,t])=>`<option value="${i}" ${String(i)===String(x)?'selected':''}>${t}</option>`).join('')
export const row=(k,v)=>`<div class="row"><span>${k}</span><strong>${v}</strong></div>`
export const fill=el=>el.style.setProperty('--fill',(el.max===el.min?0:(el.value-el.min)/(el.max-el.min)*100)+'%')
export const range=(key,name,min,max,val,unit,step=1)=>`<label class="control"><div class="row"><span>${name}</span><output>${+Number(val).toFixed(3)} <small>${unit}</small></output></div><input aria-label="${name}" type="range" data-param="${key}" min="${min}" max="${max}" value="${val}" step="${step}"></label>`
export const params={
 target:['目标车速',0,200,'km/h'],throttle:['加速踏板',0,100,'%'],brake:['制动踏板',0,100,'%'],steering:['方向盘转角',-540,540,'°'],load:['载荷质量',0,500,'kg',5],grade:['道路坡度',-20,20,'%',.5],soc:['电量设定',0,100,'%'],split:['前轴转矩占比',0,100,'%'],regen:['能量回收强度',0,100,'%'],ambient:['环境温度',-20,50,'°C'],flow:['冷却液流量',0,30,'L/min'],fan:['散热器强度',0,100,'%'],charge:['充电请求',0,250,'kW',5],front:['前电机峰值',105,185,'kW',5],rear:['后电机峰值',165,260,'kW',5],capacity:['电池可用容量',70,110,'kWh',.1],wheelbase:['轴距',2.89,3.01,'m',.005],radius:['车轮半径',.33,.36,'m',.005],trackF:['前轮距',1.59,1.65,'m',.005],trackR:['后轮距',1.60,1.66,'m',.005],clearance:['离地间隙',.12,.17,'m',.005]
}
export const sliders=(p,keys)=>keys.split(' ').map(k=>{
 const [title,a,b,u,step]=params[k],scale=k==='capacity'?p.modules/12:1
 return range(k,title,+((a*scale).toFixed(3)),+((b*scale).toFixed(3)),p[k],u,step)
}).join('')
export const setupSliders=(el,change)=>el.querySelectorAll('input[type=range][data-param]').forEach(e=>{
 fill(e)
 e.oninput=()=>{fill(e);e.closest('label').querySelector('output').firstChild.textContent=e.value+' ';change(e.dataset.param,+e.value)}
})
export const choose=(k,n,a,x)=>`<label class="control">${n}<select data-choice="${k}">${options(a,x)}</select></label>`
export const designControls=p=>sliders(p,'wheelbase trackF trackR radius clearance front rear')+choose('ratio','减速比 · 一级 × 二级',{'7.8':'7.8  ·  20/52 × 18/54','9':'9.0  ·  18/54 × 18/54','10.5':'10.5  ·  16/56 × 18/54'},p.ratio)+choose('modules','串联模组',{8:'8 组 · 144 串',10:'10 组 · 180 串',12:'12 组 · 216 串'},p.modules)+sliders(p,'capacity')+choose('layout','模组电芯布局',{single:'单列 · 18 芯',dual:'双列 · 2 × 9 芯'},p.layout)
export function designChange(p,k,v){
 const candidate={...p,[k]:v}
 if(k==='modules')candidate.capacity=p.capacity*v/p.modules
 if(![8,10,12].includes(candidate.modules)||!['single','dual'].includes(candidate.layout))throw RangeError('电池架构不受支持')
 if(![7.8,9,10.5].includes(candidate.ratio))throw RangeError('无对应啮合齿数')
 if(.765+candidate.clearance-.14<=2*candidate.radius)throw RangeError('轮胎超过轮罩内缘')
 if(candidate.wheelbase-2*candidate.radius<=2.078)throw RangeError('两轴间无法布置电池')
 Object.assign(p,candidate)
}
export function setupChoices(el,change){el.querySelectorAll('[data-choice]').forEach(e=>e.onchange=()=>change(e.dataset.choice,e.dataset.choice==='layout'?e.value:+e.value))}
let toastID
export function toast(t){$('toast').textContent=t;$('toast').hidden=false;clearTimeout(toastID);toastID=setTimeout(()=>$('toast').hidden=true,4200)}
export function popup(btn,keys,fn){
 const b=btn.getBoundingClientRect(),m=$('menu')
 m.innerHTML=Object.entries(keys).map(([k,v])=>`<button data-do="${k}">${v}</button>`).join('')
 m.hidden=false
 m.style.left=Math.max(6,Math.min(b.left,innerWidth-m.offsetWidth-8))+'px'
 m.style.top=(b.bottom+m.offsetHeight+6>innerHeight?Math.max(6,b.top-m.offsetHeight-6):b.bottom+6)+'px'
 m.onclick=e=>{const a=e.target.closest('button');if(a){m.hidden=true;fn(a.dataset.do)}}
}
export function modal(title,html){
 $('modalTitle').innerHTML=title+button('closeModal','','x','title="关闭"')
 $('modalBody').innerHTML=html
 $('closeModal').onclick=()=>$('modal').close()
 if(!$('modal').open)$('modal').showModal()
}
export function download(filename,data,type){
 const a=document.createElement('a')
 a.href=type?URL.createObjectURL(new Blob([data],{type})):data
 a.download=filename;a.click()
 if(type)setTimeout(()=>URL.revokeObjectURL(a.href),5000)
}
export function saveCSV(rows,name='EV01_data'){
 const cols=Object.keys(rows[0])
 const csv=[cols.join(','),...rows.map(v=>cols.map(k=>typeof v[k]==='string'?'"'+v[k].replaceAll('"','""')+'"':v[k]).join(','))].join('\r\n')
 download(name+'.csv','\ufeff'+csv,'text/csv;charset=utf-8')
}
