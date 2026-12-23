// Native SVG with explicit labels, so exported figures are independent of the page stylesheet.
export const fmt=(x,d=2)=>Number.isFinite(x)?x.toFixed(d):'—'
const colors=['#67dbc4','#f2b467','#94baf6','#d9aac6','#b3c48a']
const text=(x,y,v,anchor='start',fill='#b8c6c6')=>`<text x="${x}" y="${y}" fill="${fill}" text-anchor="${anchor}">${v}</text>`
function svg(w,h,title,body){
 return `<svg role="img" aria-label="${title}" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" font-family="Segoe UI,Microsoft YaHei,sans-serif" font-size="13"><title>${title}</title><rect width="100%" height="100%" fill="#171e20"/>${body}</svg>`
}
function extent(values){
 let min=Infinity,max=-Infinity
 for(const x of values)if(Number.isFinite(x)){min=Math.min(min,x);max=Math.max(max,x)}
 if(min===Infinity)throw Error('没有可绘制的有效采样点')
 return [min,max]
}
const ticks=(n,fn)=>Array.from({length:n+1},(_,j)=>fn(j/n)).join('')
export function curves(data,title,unit,axis='时间 / s'){
 const compact=innerWidth<690,w=compact?390:820,h=compact?278:248,L=compact?58:68,R=w-30,bottom=h-35,top=compact?(data.length>3?98:74):54
 const [a,b]=extent(data.flatMap(d=>d.pts.map(r=>r[0])))
 const [lo,hi]=extent(data.flatMap(d=>d.pts.map(r=>r[1])))
 const X=t=>a===b?(L+R)/2:L+(R-L)*(t-a)/(b-a)
 const Y=x=>lo===hi?(top+bottom)/2:bottom-(bottom-top)*(x-lo)/(hi-lo)
 const prec=hi-lo>=20?1:hi-lo>=1?2:4
 let body=text(18,25,title+' / '+unit,'start','#edf4f1')
 const divisions=compact?3:5
 const tick=u=>text(X(u),bottom+22,+fmt(u,2),'middle')
 if(axis==='代数'){
   const stride=Math.ceil((b-a)/divisions)
   for(let i=a;i<b;i+=stride)body+=tick(i)
   body+=tick(b)
 }else body+=ticks(divisions,u=>tick(a+(b-a)*u))
 body+=text(w-12,compact?25:45,axis,'end')
 body+=ticks(4,u=>{
   const value=lo+(hi-lo)*u,y=bottom-(bottom-top)*u
   return `<path stroke="#344043" d="M${L} ${y} H${R}"/>`+(lo===hi&&u!==.5?'':text(L-9,y+5,fmt(value,prec),'end'))
 })
 data.forEach(({pts,label},i)=>{
   const x=compact?16+122*(i%3):w-125*(data.length-i),y=compact?46+21*Math.floor(i/3):21,col=colors[i],dash=['','7 4','2 3','10 3 2 3','12 6'][i]
   body+=`<path stroke="${col}" stroke-width="2" stroke-dasharray="${dash}" d="M${x} ${y}h21"/>`+text(x+26,y+4,label)
   let d='',pen=false
   for(const [x,y] of pts){
     if(!Number.isFinite(y)){pen=false;continue}
     d+=(pen?'L':'M')+fmt(X(x),2)+' '+fmt(Y(y),2)
     pen=true
   }
   body+=`<path fill="none" stroke="${col}" stroke-width="${i?1.6:1.8}" stroke-dasharray="${dash}" stroke-linejoin="round" vector-effect="non-scaling-stroke" d="${d}"/>`
   if(pts.length<40)for(const [x,y] of pts)if(Number.isFinite(y))body+=`<circle cx="${X(x)}" cy="${Y(y)}" fill="${col}" r="3.5"><title>${label} · ${x} / ${fmt(y,4)}</title></circle>`
 })
 return svg(w,h,title,body)
}

export function difference(rows){
 const base=rows[0]
 if(!base.feasible)return ''
 const delta=r=>r.kWh100-base.kWh100
 let max=0
 for(const r of rows)if(r.feasible)max=Math.max(max,Math.abs(delta(r)))
 const compact=innerWidth<690,w=compact?390:820,h=216,mid=compact?192:425
 let body=text(18,26,'相对固定策略的净能耗变化 / kWh·100 km⁻¹','start','#edf4f1')+text(w-18,26,compact?'← 节省':'← 节省　｜　增加 →','end')
 body+=`<path d="M${mid} 41V202" stroke="#859797"/>`
 rows.forEach((r,i)=>{
   const y=60+i*32
   body+=text(18,y+5,r.label)
   if(!r.feasible){body+=text(w-18,y+5,'跟速未达标','end','#f8af78');return}
   const d=delta(r),len=max===0?0:(compact?98:235)*Math.abs(d)/max
   body+=`<rect x="${d<0?mid-len:mid}" y="${y-7}" width="${len}" height="14" fill="${d<0?colors[0]:colors[1]}"/>`
   body+=text(w-18,y+5,(d>0?'+':'')+fmt(d,5),'end',i===0?'#dfe7e5':d<0?colors[0]:colors[1])
 })
 return svg(w,h,'转矩策略的能耗差',body)
}

export function scatter(rows,selected){
 const valid=rows.filter(x=>x.admissible)
 if(!valid.length)return ''
 const [a,b]=extent(valid.map(x=>x.accel)),[lo,hi]=extent(valid.map(x=>x.kWh100))
 const compact=innerWidth<690,w=compact?390:820,L=compact?60:72,W=w-L-38
 const X=x=>a===b?L+W/2:L+W*(x-a)/(b-a),Y=y=>lo===hi?144:225-156*(y-lo)/(hi-lo)
 let body=text(14,24,'净能耗 / kWh·100 km⁻¹','start','#edf4f1')+text(w-15,24,compact?'◆ 非支配解':'圆点为可行解　◆ 非支配解　·　第三目标为续航','end')
 body+=text(w-15,48,'0–100 km/h / s','end')
 body+=ticks(4,u=>{
   const x=L+W*u,y=225-156*u
   return `<path d="M${L} ${y}H${L+W}" stroke="#344043"/>`+(lo===hi&&u!==.5?'':text(L-8,y+5,fmt(lo+(hi-lo)*u,3),'end'))+
     (a===b&&u!==.5?'':text(x,248,fmt(a+(b-a)*u),'middle'))
 })
 for(const r of [...valid].sort((x,y)=>Number(x.pareto)-Number(y.pareto))){
    const x=X(r.accel),y=Y(r.kWh100)
    body+=`<g data-id="${r.id}" transform="translate(${x} ${y})"><title>${r.id} · ${fmt(r.accel)} s · ${fmt(r.kWh100,3)} kWh/100 km · ${fmt(r.rangeKm,1)} km</title>${r.pareto?'<path d="M0 -6L6 0L0 6L-6 0Z" fill="#6fdcc2" stroke="#17453d"/>':'<circle r="4" fill="#819999" stroke="#182022"/>'}</g>`
 }
 if(selected.admissible)body+=`<circle cx="${X(selected.accel)}" cy="${Y(selected.kWh100)}" r="10" fill="none" stroke="#ffba69" stroke-width="2" pointer-events="none"/>`
 return svg(w,264,'加速、净能耗和续航的 Pareto 投影',body)
}
