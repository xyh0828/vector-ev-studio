import {driveLoss,envelope,maxSpeed} from './motor-map.mjs'
const ink='#9cb1c7',green='#5fe5dc',orange='#ffb05d'
const fmt=(n,d=1)=>n.toFixed(d)
const ns='http://www.w3.org/2000/svg'
const palette=[[0,39,44,71],[.5,42,74,119],[.75,33,114,149],[.85,22,155,154],[.90,71,206,152],[.95,227,228,126],[1,255,187,98]]
function color(e){
 let j=1
 while(palette[j][0]<e)j++
 const a=palette[j-1],b=palette[j],u=(e-a[0])/(b[0]-a[0])
 return 'rgb('+a.slice(1).map((v,i)=>Math.round(v+(b[i+1]-v)*u)).join(',')+')'
}
function efficiency(kw,loss){
 return kw>0?kw/(kw+loss):kw<0&&-kw>loss?1+loss/kw:0
}

export function mapChart(box,p,history,front){
 const peak=front?p.front:p.rear,cap=front?300:420
 const width=400,height=226,L=48,W=327,H=163,mid=H/2+18
 box.innerHTML='<canvas width="800" height="452" aria-label="转速和转矩效率图，白点表示当前样本"></canvas>'
 const c=box.firstChild.getContext('2d')
 c.scale(2,2)
 c.font=(box.clientWidth<300?'16':'14')+'px Segoe UI, Microsoft YaHei';c.fillStyle=ink
 const X=r=>L+W*r/maxSpeed,Y=t=>mid-H/2*t/cap
 for(let i=0;i<W;i++){
   const rpm=(i+.5)/W*maxSpeed,T=envelope(rpm,cap,peak)
   for(let j=0;j<H;j++){
     const t=cap*(1-(j+.5)*2/H)
     if(Math.abs(t)>T)continue
     const loss=driveLoss(rpm,t,cap,peak),kw=rpm*Math.PI/30*t/1000
     c.fillStyle=color(efficiency(kw,loss))
     c.fillRect(L+i,18+j,1,1)
   }
 }
 c.strokeStyle='#e0fdff28';c.fillStyle=ink;c.lineWidth=1;c.textAlign='center'
 for(let n=0;n<=18;n+=3){
    const x=X(n*1000)
    c.beginPath();c.moveTo(x,18);c.lineTo(x,18+H);c.stroke()
    c.fillText(n?n+'k':'0',x,198)
 }
 c.textAlign='right'
 for(const t of [-cap,-cap/2,0,cap/2,cap]){
    c.beginPath();c.moveTo(L,Y(t));c.lineTo(L+W,Y(t));c.stroke()
    c.fillText(t,L-6,Y(t)+4)
 }
 c.fillText('r/min',L+W,218);c.textAlign='left';c.fillText('N·m',L,14)
 c.fillStyle='#b8ccd9';c.fillText('驱动',L+W-37,36);c.fillText('发电',L+W-37,174)
 for(let x=0;x<140;x++){c.fillStyle=color(.5+x/140*.45);c.fillRect(104+x,210,1,6)}
 c.fillStyle=ink;c.fillText('50%',58,218);c.fillText('95%',251,218)
 const get=s=>front?s.frontTorque:s.rearTorque
 c.fillStyle='rgba(245,255,255,.21)'
 for(const s of history){
   if(get(s)!==0)c.fillRect(X(s.mapRPM)-1,Y(get(s))-1,2,2)
 }
 const thumb=c.getImageData(0,0,width*2,height*2)
 return s=>{
   c.putImageData(thumb,0,0)
   const t=get(s)
   if(s.mapRPM===null)return '—'
   c.beginPath();c.arc(X(s.mapRPM),Y(t),5,0,2*Math.PI);c.fillStyle='#f6ffff';c.fill()
   c.strokeStyle='#102b32';c.lineWidth=2.5;c.stroke()
   const shaft=front?s.frontPower:s.rearPower,loss=front?s.frontLossKW:s.rearLossKW
   return shaft===0?'—':fmt(100*efficiency(shaft,loss))+'%'
 }
}
export function nearestSample(rows,t){
 let a=0,b=rows.length-1
 while(a<b){
   const mid=(a+b)>>1
   if(rows[mid].t<t)a=mid+1
   else b=mid
 }
 return a>0&&t-rows[a-1].t<rows[a].t-t?a-1:a
}

export function timeChart(el,fixed,opt,field,seek){
 const a=fixed.history,b=opt.history
 const values=[...a,...b].map(s=>s[field]).filter(Number.isFinite)
 const lo=values.reduce((v,x)=>Math.min(v,x),0),hi=values.reduce((v,x)=>Math.max(v,x),0)
 const style=getComputedStyle(el),width=el.clientWidth,height=el.clientHeight-parseFloat(style.paddingTop)-parseFloat(style.paddingBottom)
 const mobile=width<600,L=mobile?36:50,R=width-24,W=R-L,bottom=height-23
 const X=t=>L+W*t/fixed.duration,Y=y=>hi===lo?(10+bottom)/2:10+(bottom-10)*(hi-y)/(hi-lo)
 const line=(arr,stroke,dash='')=>`<path fill="none" stroke="${stroke}" stroke-dasharray="${dash}" stroke-width="1.65" vector-effect="non-scaling-stroke" d="${arr.map((s,i)=>s[field]===null?'':(i&&arr[i-1][field]!==null?'L':'M')+fmt(X(s.t))+' '+fmt(Y(s[field]))).join('')}"/>`
 const n=mobile?4:6,ticks=Array.from({length:n+1},(_,i)=>i*fixed.duration/n)
 el.innerHTML=`<svg viewBox="0 0 ${width} ${height}" aria-label="双策略时间曲线，点击定位">
 ${ticks.map(t=>`<path d="M${X(t)} 10V${bottom}" stroke="#253647"/><text x="${X(t)}" y="${height-4}" text-anchor="middle">${+t.toFixed(2)}</text>`).join('')}
 ${[...new Set([hi,lo,0])].map(y=>`<path d="M${L} ${Y(y)}H${R}" stroke="#405064"/><text x="${L-6}" y="${Y(y)+4}" text-anchor="end">${fmt(y,field==='driveLossKW'?1:0)}</text>`).join('')}
 ${line(a,orange,'5 3')}${line(b,green)}<path id="timeCursor" stroke="#fff" stroke-width="1.4"/></svg>`
 const svg=el.firstChild
 function locate(e){
   const rect=svg.getBoundingClientRect(),x=(e.clientX-rect.left)/rect.width*width
   seek(nearestSample(a,(x-L)/W*fixed.duration))
 }
 svg.onpointerdown=e=>{svg.setPointerCapture(e.pointerId);locate(e)}
 svg.onpointermove=e=>{if(svg.hasPointerCapture(e.pointerId))locate(e)}
 const cursor=el.querySelector('#timeCursor')
 return i=>cursor.setAttribute('d','M'+X(a[i].t)+' 2V'+(bottom+3))
}
export function frontier(el,rows,select){
 const ok=rows.filter(a=>a.feasible&&a.accelSeconds!==null&&a.netKWh100km!==null)
 if(!ok.length){el.textContent='没有同时完成工况与加速测试的方案。';return}
 const range=k=>[Math.min(...ok.map(x=>x[k])),Math.max(...ok.map(x=>x[k]))]
 const [a,b]=range('accelSeconds'),[c,d]=range('netKWh100km')
 const X=r=>a===b?250:66+397*(r.accelSeconds-a)/(b-a)
 const Y=r=>c===d?146:236-192*(r.netKWh100km-c)/(d-c)
 const best=ok.filter(r=>r.pareto).sort((x,y)=>x.accelSeconds-y.accelSeconds)
 el.innerHTML=`<svg viewBox="0 0 510 290"><text x="12" y="17">电池端净能耗　kWh/100 km</text>
 ${Array.from({length:5},(_,i)=>`<path d="M60 ${44+i*48}H476" stroke="#344459"/><text x="54" y="${48+i*48}" text-anchor="end">${fmt(d-(d-c)*i/4,3)}</text><text x="${66+i*397/4}" y="257" text-anchor="middle">${fmt(a+(b-a)*i/4,2)}</text>`).join('')}
 <text x="470" y="280" text-anchor="end">0–100 km/h　s</text>
 <path fill="none" stroke="${green}" stroke-dasharray="4 5" d="${best.map((r,i)=>(i?'L':'M')+X(r)+' '+Y(r)).join('')}"/></svg>`
 for(const r of ok){
   const marker=document.createElementNS(ns,'circle')
   marker.setAttribute('cx',X(r));marker.setAttribute('cy',Y(r));marker.setAttribute('r',r.pareto?6:5)
   marker.setAttribute('fill',r.pareto?green:'#7f97b6');marker.setAttribute('stroke','#12202d')
   const title=document.createElementNS(ns,'title');title.textContent=`i=${r.ratio} · ${r.strategy==='optimal'?'动态':r.frontPct+'%'} · ${fmt(r.accelSeconds,2)} s · ${fmt(r.netKWh100km,3)} kWh/100km`
   marker.appendChild(title);marker.onclick=()=>select(rows.indexOf(r));el.firstChild.appendChild(marker)
 }
}
