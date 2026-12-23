import {defaults,create,step,spec,steer} from '../../03_Web/Source/sim.mjs'
import {viewer,modes,cameras,systems} from './viewer.mjs'
import {num,charts} from '../../03_Web/Source/charts.mjs'
import {$,icon,button,options,row,fill,sliders,setupSliders,setupChoices,designChange,designControls,toast,popup,modal,download,saveCSV} from '../../03_Web/Source/ui.mjs'
import {getInfo} from '../../03_Web/Source/parts.mjs'
const one=(el,f)=>$(el).onclick=f
const on=(id,v)=>$(id).classList.toggle('on',v)
const style=(cl,v)=>document.body.classList.toggle(cl,v)
const all=(sel,f)=>document.querySelectorAll(sel).forEach(f)
import {installAreas,driveChoices,useModel,modelTitle} from '../../03_Web/Source/areas.mjs'
let areas
const dict={...defaults,layout:'single',driveModel:'map',strategy:'fixed'}
const inputs=new WeakMap()
function sample(){const data={...s};inputs.set(data,{...p});return data}
let p={...dict},s=create(p),v,playing=false,history=[],lastSaved=0,graph,tab='run',view=0,selected='',plan='',duration=0,simRate=1,span=30,explode=0,frameTimestamp=0,lastPanel=0,stamp=0,count=0,tourIndex=-1,tourTime=0,tourPlay=false
const folders=new Set(),systemIcons=['car','component','battery','cog','cog','disc','move','move','steer','disc','wind','zap','seat']
const quick=[0,1,2,3,4,5,10,13],short=['外观','透视','骨架','底盘','电池','电驱','爆炸','剖切']
const measures={distance:'两点距离',angle:'三点夹角',box:'零件包围盒',size:'轴距与轮距',coords:'空间坐标',clear:'退出测量'}
const presets=['自由调节','静止起步','0–100 km/h 加速','60 km/h 匀速','高速巡航','爬坡负载','下坡回收','制动停车','左转演示','右转演示','单轮越障','高温散热','直流快充','整车拆解','电池逐层拆解','电驱工作原理','滑行减速','整车技术讲解']
const descs=['绕车观察低风阻车身与双电机布局。','透过外壳观察底盘平铺电池与前后电驱。','纵梁、门槛与横梁传递载荷，箭头仅示意路径。','副车架与悬架连接车轮和承载结构。','上盖移开，露出并排布置的串联模组。','观察单模组内的 18 颗方形电芯。','观察铜绕组、定子和旋转的永磁转子。','两级外啮合减速，输入与输出同向。','青色为电能，橙色为机械能，绿色为回收。','液冷回路带走电池、电机和电控热量。','回到整车。可在车辆设计中调整尺寸与电驱参数。']
const tourNames=['整车环绕','车身透明','白车身结构','底盘展示','电池包拆解','电芯结构','电机内部','齿轮传动','能量流动','热管理系统','整车复原']
const tourModes=[0,1,2,3,4,4,5,5,11,7,0]
function tree(){
 const activeButton=$('tree').contains(document.activeElement)?document.activeElement:null
 const activeId=activeButton?.closest('[data-node]')?.dataset.node
 const q=$('query').value.trim().toLowerCase()
 function branch(d,level,found=false){
   if(d.deleted)return ''
   const hit=found||!q||d.zh.toLowerCase().includes(q)||d.id.toLowerCase().includes(q)
   const open=folders.has(d.id)||!!q
   const sub=open?d.children.map(c=>branch(c,level+1,hit)).join(''):''
   if(!hit&&!sub)return ''
   const active=v.visible(d.id)
   const i=systems.indexOf(d.id)
   const n=d.o.userData.teeth?d.zh.replace(/\d+ 齿/,d.o.userData.teeth+' 齿'):d.zh
   return `<div class="branch l${level} ${active?'':'muted'} ${selected===d.id?'chosen':''}" data-node="${d.id}" style="padding-left:${level*12+1}px"><button class="toggle ${open?'rot':''}" ${d.children.length?'aria-expanded="'+open+'" title="展开或收起 '+n+'"':'aria-hidden="true" disabled'}>${d.children.length?icon('right'):''}</button><button class="bname" title="${n} · ${d.id}">${icon(i>=0?systemIcons[i]:d.children.length?'box':'component')}<span>${n}</span></button>${i>=0?`<span class="count">${d.children.length}</span>`:''}<button class="eye" aria-pressed="${active}" title="显示或隐藏 ${n}">${icon(active?'eye':'hide')}</button></div>${sub}`
 }
 $('tree').innerHTML=systems.map(id=>branch(v.db.get(id),0)).join('')||'<p class="note">没有匹配的部件</p>'
 if(activeId)$('tree').querySelector('[data-node="'+CSS.escape(activeId)+'"] .'+activeButton.classList[0])?.focus({preventScroll:true})
}
function updateOpacity(){
 $('opacity').value=100*(v.levels[$('sys').value]??1)
 $('opacityLabel').textContent=$('opacity').value+'%';fill($('opacity'))
}
function pick(id,fromTree=false){
 selected=id
 if(id){
   const d=v.db.get(id)
   if(d.o.userData.omit||d.par?.o.userData.omit){toast('该部件不在当前配置内');selected='';return}
   if(v.solo&&!d.o.visible)v.isolate('')
   if(!v.visible(d.sys)) {v.enable(d.sys)}
   let t=d
   while(t){v.hidden.delete(t.id);if(t.par)folders.add(t.par.id);t=t.par}
   $('sys').value=d.sys;updateOpacity()
 }
 v.select(id);tree()
 if(id){
   panel('info')
   if(!fromTree)document.querySelector('.chosen')?.scrollIntoView({block:'nearest'})
 }else if(tab==='info')panel('run')
}
function part(){
 const d=v.db.get(selected)
 if(!d)return '<p class="copy">从结构树或三维视口选择零件，查看功能、材料和装配关系。</p>'
 const info=d.livePart?{english:'Live mesh',desc:'当前 Blender 工程中的新增网格。顶点及表面数据来自场景，可在 Blender 中继续编辑。',params:'请用视口测量工具读取尺寸',material:'Blender 当前主材质',related:d.par.zh}:getInfo(d,p)
 return `<div id="part"><h2>${d.zh}</h2><small>${info.english} · ${d.id}</small><div class="actions">${button('target','聚焦','target')+button('solo',v.solo?'退出独显':'独立观察','box')+button('backAll','返回整车','car')}</div><h3>工作原理</h3><p>${info.desc}</p><h3>设计参数</h3><p>${info.params}</p><h3>材料与工艺</h3><p>${info.material}</p><h3>关联部件</h3><p>${info.related}</p><small>EV 01 工程版 · 关联 Blender 场景</small><div class="actions">${button('showWorking','查看所属系统','move')}</div></div>`
}
const readings=(r)=>`<div class="readings">${r.map(([k,v])=>row(k,v)).join('')}</div>`
function panel(name){
 tab=name
 all('[data-panel]',e=>e.classList.toggle('on',e.dataset.panel===name))
 const el=$('panel')
 if(name==='info'){
    el.innerHTML=part()
    if(selected){
       one('target',()=>v.focus(selected))
       one('solo',()=>{v.isolate(v.solo?'':selected);v.select(selected);tree();panel('info')})
       one('backAll',()=>switchView(0))
       one('showWorking',()=>switchView([0,2,4,5,5,6,6,6,6,6,7,8,9][systems.indexOf(v.db.get(selected).sys)]))
    }
 }else if(name==='spec'){
    el.innerHTML=`<div id="specs"></div><h3>几何与总成</h3>${designControls(p)}<p class="note">移动轮轴时外壳按轴距联动缩放。电池模组数改变串数，容量调整对应单体 Ah。改动设计后重新初始化仿真。</p>`
    const edit=(k,val)=>{
       designChange(p,k,val);v.design(p);explode=0;begin(true);tools();tree();specs()
       if(view===4||view===5||view===10)v.home()
       if(k==='modules')panel('spec')
    }
    setupChoices(el,edit);setupSliders(el,edit);specs()
 }else{
    const active=p.mode==='speed'?'target steering grade load':p.mode==='charge'?'charge soc ambient':'throttle brake steering grade load'
    el.innerHTML=`<div id="metrics"></div><div class="tabs">${['恒速','动力学','充电'].map((t,i)=>`<button data-drive="${['speed','drive','charge'][i]}" class="${p.mode===['speed','drive','charge'][i]?'on':''}">${t}</button>`).join('')}</div>${driveChoices(p)}<div class="warn" id="notice"></div>${sliders(p,active)}<h3>实时数据 <small>SI / 计算值</small></h3><div id="summary"></div><details><summary>能量与动力分配</summary>${sliders(p,p.mode==='charge'?'split regen':'soc split regen')}<div id="energy"></div></details><details><summary>冷却与环境</summary>${sliders(p,p.mode==='charge'?'flow fan':'ambient flow fan')}<label><input type="checkbox" id="pump" ${p.pump?'checked':''}> 开启电动水泵</label><div id="thermal"></div></details><details><summary>阻力、转向与制动</summary><div id="forces"></div></details><details><summary>电气参数</summary><div id="battery"></div></details>`
    $('powerModel').onchange=e=>{useModel(p,e.target.value);begin();panel('run')}
    if(p.strategy==='optimal')el.querySelector('[data-param=split]').closest('label').querySelector('span').textContent='前轴参考占比'
    all('[data-drive]',btn=>btn.onclick=()=>{p.mode=btn.dataset.drive;begin();panel('run')})
    setupSliders(el,(k,val)=>{
       p[k]=val
       if(k==='steering'&&$('turn')){$('turn').value=val;fill($('turn'));$('turnDeg').textContent=val+'°'}
       if(history.at(-1).t>s.t){history=history.filter(a=>a.t<=s.t);lastSaved=s.t}
       if(k==='soc')s.soc=p.soc
       step(s,p,0);history[history.length-1]=sample();update()
    })
    $('pump').onchange=e=>{p.pump=e.target.checked;step(s,p,0);history=history.filter(a=>a.t<=s.t);history[history.length-1]=sample();lastSaved=s.t;update()}
    numbers()
 }
 el.scrollTop=0
}
function specs(){
 const q=spec(p)
 $('specs').innerHTML='<h3>当前方案</h3>'+readings([['整备质量',num(q.mass,0)+' kg'],['静态轮顶间隙',num(1000*(.765+p.clearance-.14-2*p.radius),0)+' mm'],['组合峰值',q.power+' kW'],['标称电压',num(q.voltage)+' V'],['电芯配置',q.cells+'S1P · '+num(q.ah)+' Ah'],['标称 / 可用',num(q.nominal)+' / '+num(p.capacity)+' kWh']])
}
function numbers(){
 if(tab!=='run')return
 const t=steer(p)
 const n=(a,u,d=1)=>num(a,d)+' '+u
 $('metrics').innerHTML=`<div class="metric"><div><small>实际车速</small><strong>${num(s.speed)}</strong><i>km/h</i></div><div class="soc"><small>电池 SOC</small><strong>${num(s.soc)}<i>%</i></strong><div class="meter">${Array.from({length:10},(_,i)=>`<span style="background:${s.soc>=10*(i+1)?'#62dfbf':'#354456'}"></span>`).join('')}</div></div></div>`
 $('notice').textContent=s.limit||(p.mode==='drive'&&p.brake>0&&p.throttle>0?'制动优先，松开制动踏板后才会驱动':'')
 $('summary').innerHTML=readings([['加速度',n(s.acc,'m/s²',2)],['电机转速',n(s.rpm,'rpm',0)],['演示转速',n(s.rpm*(v.options.slow?.008:1),'rpm')],['车轮转速',n(s.wheelRPM,'rpm')],['电池端功率',n(s.power,'kW')],['电池温度',n(s.temp,'°C',2)],['行驶里程',n(s.distance/1000,'km',3)]])
 $('energy').innerHTML=readings([['前 / 后轴功率',num(s.frontPower)+' / '+n(s.rearPower,'kW')],['前轴实际占比',s.torque===0?'—':n(s.actualSplit,'%')],['电驱损耗',n(s.driveLossKW,'kW',2)],['总电机转矩',n(s.torque,'N·m')],['前 / 后转矩',num(s.frontTorque)+' / '+n(s.rearTorque,'N·m')],['放电量',n(s.used,'kWh',3)],['回收量',n(s.recovered,'kWh',3)],['充电量',n(s.charged,'kWh',3)],['能耗',n(s.consumption,'kWh/100km')],['估算续航',n(s.range,'km')]])
 $('thermal').innerHTML=readings([['电机',n(s.motorTemp,'°C',2)],['逆变器',n(s.inverterTemp,'°C',2)],['发热 / 净散热',num(s.generated,2)+' / '+n(s.removed,'kW',2)]])
 $('forces').innerHTML=readings([['驱动力',n(s.driveForce,'N')],['制动力',n(s.brakeForce,'N')],['再生 / 摩擦',num(s.regenForce)+' / '+n(s.frictionForce,'N')],['风阻',n(s.air,'N')],['滚阻',n(s.rolling,'N')],['坡度阻力',n(s.slope,'N')],['转弯半径',Number.isFinite(t.radius)?n(t.radius,'m',2):'直行'],['转弯中心 X / Y',Number.isFinite(t.radius)?num(-p.wheelbase/2,3)+' / '+n(Math.sign(p.steering)*t.radius,'m',2):'无穷远'],['左 / 右前轮',num(t.left*180/Math.PI)+'° / '+n(t.right*180/Math.PI,'°')]])
 $('battery').innerHTML=readings([['开路 / 端电压',num(s.ocv)+' / '+n(s.voltage,'V')],['电流',n(s.current,'A')],['内阻',n(s.resistance*1000,'mΩ')],['焦耳热',n(s.heat,'kW',3)],['剩余能量',n(s.energy,'kWh')]])
}
function tools(){
 const el=$('tools')
 el.innerHTML=''
 if([0,9].includes(view)){
    el.innerHTML=button('doors',v.options.open?'关闭舱门':'展开舱门','open')+'<input id="door" aria-label="舱门开度" type="range" min="0" max="100" value="'+100*v.options.open+'">'
    const opening=()=>{v.options.open=+$('door').value/100;fill($('door'));$('doors').innerHTML=icon('open')+(v.options.open?'关闭舱门':'展开舱门')}
    $('door').oninput=opening;one('doors',()=>{$('door').value=v.options.open?0:100;opening()});fill($('door'))
 }
 if([10,4,5].includes(view)){
    el.innerHTML=`<span>拆解</span><input id="separate" aria-label="拆解比例" type="range" min="0" max="100" value="${explode*100}"><output id="percent">${num(explode*100,0)}%</output>${button('implode','复原','reset')}`
    if(view===4)el.innerHTML+=button('module','模组')+button('cell','电芯')
    if(view===5)el.innerHTML+=button('motor','前电驱')+button('gears','齿轮')
    $('separate').oninput=()=>split(+$('separate').value/100)
    $('separate').onchange=()=>v.home()
    one('implode',()=>{split(0);v.home()});fill($('separate'))
    if(view===4){
       one('module',()=>{v.isolate('Battery_Module_01');pick('Battery_Module_01')})
       one('cell',()=>{v.isolate('Battery_Cell_01_01');pick('Battery_Cell_01_01')})
    }
    if(view===5){
       one('motor',()=>{split(0);v.isolate('Front_Drive_Unit');pick('Front_Drive_Unit')})
       one('gears',()=>{split(0);v.transmission();pick('F_Gear_2')})
    }
 }
 if(view===6){
    el.innerHTML=`<select id="bump">${options({'':'平路','single':'左前轮跳动','both':'对称跳动','roll':'侧倾示意'},v.options.bump)}</select><span>转向</span><input id="turn" type="range" min="-540" max="540" value="${p.steering}"><output id="turnDeg">${p.steering}°</output>`
    $('bump').onchange=e=>{v.options.bump=e.target.value;if(e.target.value)play(true)}
    $('turn').oninput=e=>{p.steering=+e.target.value;$('turnDeg').textContent=p.steering+'°';fill(e.target);panel('run')};fill($('turn'))
 }
 if(view===13){
   el.innerHTML=`<select id="axis"><option value="0">X 轴 · 纵向</option><option value="1">Y 轴 · 横向</option><option value="2" selected>Z 轴 · 垂向</option></select><input id="cut" aria-label="截面位置" type="range" min="0" max="100" value="50"><output id="pos"></output>${button('flip','反向')+button('uncut','关闭')}`
   let inv=true;on('flip',true)
   const clip=()=>{const axis=+$('axis').value,x=$('cut').value/100,value=[(x-.5)*5,(x-.5)*2.3,x*1.6][axis];v.clip(axis,value,inv);fill($('cut'));$('pos').textContent=num(value,2)+' m'}
   $('axis').onchange=$('cut').oninput=clip;one('flip',()=>{inv=!inv;clip();on('flip',inv)});one('uncut',()=>switchView(0));clip()
 }
 if(view===7)el.innerHTML='冷却液 <span style="color:#69eaff">━━</span>　制冷剂 <span style="color:#ffa646">━━</span> 　<span style="background:linear-gradient(to right,#233dff,#16abab,#149631,#ae7f12,#b4221e);padding:3px">−20　 40　100°C</span><span id="tempKey"></span>'
 if([8,11,12].includes(view))el.innerHTML='<span style="color:#43e8ff">● 电能</span>　<span style="color:#ffaf52">● 机械能</span>　<span style="color:#5deda4">● 回收 / 充电</span><span id="flowState"></span>'
 if(view===2)el.innerHTML='前后纵梁 → 门槛与底板横梁 · 载荷路径示意'
}
function split(value){
   explode=value;v.explosion(value)
   if($('separate')){$('separate').value=value*100;fill($('separate'));$('percent').textContent=num(value*100,0)+'%'}
}
function switchView(i){
 all('[data-tab]',b=>b.classList.toggle('on',b.dataset.tab===(i===12?'drive':'structure')));on('ruler',false)
 view=i;selected='';v.options.open=0;v.options.bump=''
 v.modeChange(i);explode=i===10?.76:0
 $('modeName').innerHTML=icon('down')+modes[i]
 $('instruction').textContent='';$('query').value=''
 $('sys').value=({2:'Body_Structure',4:'Battery_System',5:'Front_Drive_Unit',6:'Front_Suspension',7:'Thermal_System',8:'Electrical_System',9:'Interior'})[i]||'Exterior'
 updateOpacity()
 all('[data-view]',b=>b.classList.toggle('on',+b.dataset.view===i))
 on('more',!quick.includes(i))
 tree();tools()
 if(tab==='info')panel('run')
 if(i===12)play(true)
}
function update(){
 const seq=history.filter(r=>r.t>=s.t-span&&r.t<s.t)
 seq.push(s)
 graph.render(seq,p);numbers()
 $('clock').textContent=num(s.t)+' s'
 $('time').max=String(history.length-1);$('time').value=history.findLastIndex(a=>a.t<=s.t);fill($('time'))
 $('runstatus').textContent=(playing?'运行':'暂停')+' · '+s.status
 if($('tempKey'))$('tempKey').textContent=`总成均温 · 电池 ${num(s.temp)} °C / 电机 ${num(s.motorTemp)} °C`
 if($('flowState'))$('flowState').textContent=' · '+s.status+' '+num(s.power)+' kW'
}
function play(b){if(!b&&playing&&graph)update();if(b&&history.at(-1)?.t>s.t){history=history.filter(a=>a.t<=s.t);lastSaved=s.t}playing=b;$('runstatus').textContent=(b?'运行':'暂停')+' · '+s.status;$('play').innerHTML=icon(b?'pause':'play');$('play').title=b?'暂停':'播放'}
function begin(keep=false){
   play(false);plan='';duration=0
   $('preset').value=0
   if(!keep)v.options.bump=''
   v.reset();s=create(p);history=[sample()];lastSaved=0;update()
}
function preset(i){
 stopTour()
 if(!i){begin();return}
 if(i===17){startTour(0);return}
 const changes=[{}, {mode:'drive',throttle:38},{mode:'drive',throttle:100},{target:60},{target:120},{mode:'drive',throttle:85,load:450,grade:12},{target:60,grade:-10,regen:100},{mode:'drive',throttle:0,brake:65,regen:92},{steering:320,target:15},{steering:-320,target:15},{target:15},{ambient:45,flow:28,fan:100,target:135},{mode:'charge',charge:180,soc:30},{target:0},{target:0},{target:20},{mode:'drive',throttle:0}]
 Object.assign(p,{mode:'speed',target:60,grade:0,load:0,steering:0,ambient:25,throttle:50,brake:0,regen:70,pump:true,flow:12,fan:70},changes[i])
 switchView([0,12,12,0,0,11,11,11,6,6,6,7,11,10,4,5,0][i])
 begin()
 if(i===7||i===16){s.speed=80;step(s,p,0);history=[sample()]}
 if(i===10)v.options.bump='single'
 if(i===15){v.transmission();tree()}
 if(i===13||i===14){split(0);v.home()}
 panel('run');tools();plan=i;duration=[0,12,60,60,60,60,60,45,20,20,15,120,1800,12,12,40,180][i]
 $('preset').value=i;play(true)
}
function stepPlan(dt){
 step(s,p,dt)
 if(s.t-lastSaved>=.099||s.t===0){history.push(sample());lastSaved=s.t}
 if(plan){
    if(plan===13||plan===14){split((1-Math.cos(2*Math.PI*s.t/duration))/2);v.home(true)}
    if(plan===2&&s.speed>=100){toast('达到 100 km/h · '+num(s.t,2)+' 秒');play(false);plan=''}
    if(([7,16].includes(plan)&&s.speed===0)||(plan===12&&s.soc===100)||s.t>=duration){
       if(plan===2)toast('在 60 秒内未达到目标车速')
       if([13,14].includes(plan))split(0)
       play(false);plan=''
    }
 }
}
function initHistory(){
 p={...dict,target:0}
 s=create(p);history=[sample()]
 for(let i=0;i<300;i++){
   const t=(i+1)/10
   const speed=t<10?t*7.2:t<14?72:t<19?72-(t-14)*8:t<24?32+(t-19)*5.6:60
   p.mode='speed';p.target=speed
   step(s,p,.1,speed);history.push(sample())
 }
 p.throttle=50;lastSaved=s.t
}
function stopTour(){
 if(tourIndex===-1)return
 tourIndex=-1;tourPlay=false;$('preset').value=0;$('guide').innerHTML='';v.showTag('');v.select('');v.rotate=false;on('orbit',false);on('tour',false);play(false)
}
function startTour(i){
 if(i>10){stopTour();switchView(0);return}
 if(tourIndex===-1){p.mode='speed';p.target=45;begin();panel('run');$('preset').value=17}
 tourIndex=i;tourTime=0;tourPlay=true
 $('guide').innerHTML=`<div class="row"><select id="chap">${options(tourNames.map((t,j)=>String(j+1).padStart(2,'0')+'  '+t),i)}</select>${button('prev','','prev','title="上一章"')+button('hold','','pause','title="暂停讲解"')+button('next','','next','title="下一章"')+button('stop','','x','title="结束讲解"')}</div>${descs[i]}`
 switchView(tourModes[i]);v.rotate=i===0;if(i===0)v.tourOrbit();on('orbit',v.rotate);on('tour',true)
 if(i===5){v.isolate('Battery_Module_01');tree()}
 if(i===6){split(.86);v.focus('Front_Drive_Unit')}
 if(i===7){v.transmission();tree()}
 const tag=['Exterior','Battery_System','Body_Structure','Front_Suspension','Battery_Lid','Battery_Cell_01_01','F_Rotor','F_Gear_2','Front_Drive_Unit','Cool_Front','Exterior'][i]
 const info=[p.wheelbase+' m 轴距',num(p.capacity)+' kWh','前后纵梁','独立悬架',p.modules+' 个串联模组',num(spec(p).ah)+' Ah 单体',p.front+' kW 峰值','总速比 '+p.ratio,p.strategy==='optimal'?'动态分配':'前轴设定 '+p.split+'%',p.flow+' L/min',spec(p).power+' kW'][i]
 v.showTag(tag,info);if(i>0&&i<10)v.select(tag)
 play(i>=6&&i<10)
 $('chap').onchange=e=>startTour(+e.target.value)
 one('prev',()=>startTour(Math.max(0,i-1)));one('next',()=>startTour(i+1));one('stop',stopTour)
 one('hold',()=>{tourPlay=!tourPlay;v.rotate=tourPlay&&i===0;if(i===0)v.tourOrbit();play(tourPlay&&i>=6&&i<10);$('hold').innerHTML=icon(tourPlay?'pause':'play')})
}
import {cycleDialog,compareDialog} from '../../03_Web/Source/analysis.mjs'
function applyDesign(q){
 stopTour();p={...q};v.design(p);begin();switchView(0);panel('spec')
}
function preview(q,mode=0,cam=0){
 v.design(q);v.modeChange(mode)
 if(mode===4||mode===5)v.explosion(.48)
 v.draw(q,create(q),0,0)
 const out=v.previewShot(cam)
 v.design(p);v.modeChange(view);v.draw(p,s,0,0);v.home(true)
 return out
}
function report(){
 const q=spec(p)
 const rows=[['电驱模型',modelTitle(p),'电驱损耗',num(s.driveLossKW,3)+' kW'],['运行方式',s.status,'时间',num(s.t,2)+' s'],['轴距',p.wheelbase+' m','质量（含载荷）',num(q.mass+p.load)+' kg'],['电池',q.cells+'S1P · '+num(q.voltage)+' V','可用能量',num(p.capacity)+' kWh'],['双电机峰值',q.power+' kW','速比',p.ratio],['车速',num(s.speed)+' km/h','转速',num(s.rpm)+' rpm'],['端电压',num(s.voltage)+' V','电流',num(s.current)+' A'],['电池功率',num(s.power)+' kW','SOC',num(s.soc,2)+'%'],['净用电（不含充电）',num(s.used-s.recovered,3)+' kWh','回收量',num(s.recovered,3)+' kWh'],['电池温度',num(s.temp)+' °C','环境',p.ambient+' °C']]
 $('report').innerHTML=`<h2>EV 01　|　${modes[view]}　技术分析</h2><p>参数化概念样车 · ${new Date().toLocaleString('zh-CN')}</p><img style="max-height:78mm" src="${v.shot(false,1500)}"><table>${rows.map(r=>'<tr>'+r.map(t=>'<td>'+t+'</td>').join('')+'</tr>').join('')}</table><p>${s.limit}　纵向单质点、等效内阻电池、集中热模型。仅作教学估算，无实车标定及认证。</p><div style="break-before:page"><h2>采样曲线 · 最近 ${span} 秒内</h2><img style="width:100%" src="data:image/svg+xml;charset=utf-8,${encodeURIComponent(graph.svg())}"></div>`
 return Promise.all([...$('report').querySelectorAll('img')].map(i=>i.decode())).then(()=>window.print())
}
async function output(key){
 if(tourPlay)$('hold').click()
 play(false);update()
 if(key==='csv'){
   const rows=history.filter(a=>a.t<s.t)
   saveCSV([...rows,s])
 }
 if(key==='json')download('EV01_parameters.json',JSON.stringify({parameters:p,state:s,design:spec(p),view:modes[view],selected},null,2),'application/json')
 if(key==='png')download('EV01_view.png',v.shot())
 if(key==='alpha'){
   if(!selected){toast('请先在结构树或视口中选择零件');return}
   download(selected+'.png',v.partShot(selected))
 }
 if(['svg','print'].includes(key)){
   const old=document.body.classList.contains('noCharts'),clean=document.body.classList.contains('clean')
   style('noCharts',false);style('clean',false);update()
   if(key==='svg')download('EV01_charts.svg',graph.svg(),'image/svg+xml')
   else await report()
   style('noCharts',old);style('clean',clean)
 }
}
function bind(){
 all('[data-i]',d=>d.insertAdjacentHTML('afterbegin',icon(d.dataset.i)))
 all('[data-panel]',b=>b.onclick=()=>panel(b.dataset.panel))
 all('[data-tab]',b=>b.onclick=()=>{
   stopTour();const k=b.dataset.tab
   if(k==='compare'||k==='cycle'){
      play(false)
      if(k==='cycle')cycleDialog({...p})
      else {switchView(0);v.rotate=false;on('orbit',false);compareDialog({...p},preview,applyDesign)}
      return
   }
   switchView(k==='structure'?0:12);panel('run')
 })
 $('sys').innerHTML=options(Object.fromEntries(systems.map(id=>[id,v.db.get(id).zh])),systems[0])
 $('sys').onchange=updateOpacity
 $('opacity').oninput=e=>{v.levels[$('sys').value]=e.target.value/100;v.refresh();tree();updateOpacity()}
 $('tree').onclick=e=>{
   const row=e.target.closest('[data-node]')
   if(!row)return
   const id=row.dataset.node
   if(e.target.closest('.toggle')){
      if(folders.has(id))folders.delete(id);else folders.add(id)
   }else if(e.target.closest('.eye')){
      if(v.visible(id))v.hidden.add(id)
      else {v.hidden.delete(id);v.enable(v.db.get(id).sys)}
      v.refresh()
   }else{pick(id,true);return}
   tree()
 }
 $('query').oninput=tree
 one('clearQuery',()=>{$('query').value='';tree()})
 one('collapseTree',()=>{folders.clear();$('query').value='';tree()})
 one('seeAll',()=>switchView(0))
 const narrow=matchMedia('(max-width:960px)')
 function sidebar(){
   for(const side of ['left','right'])document.body.classList.toggle(side+'Off',narrow.matches)
 }
 sidebar();narrow.onchange=sidebar
 for(const side of ['left','right'])one(side+'Toggle',()=>{
   if(narrow.matches)document.body.classList.add(side==='left'?'rightOff':'leftOff')
   document.body.classList.toggle(side+'Off')
 })
 one('headMore',()=>{
   const b=$('headMore'),open=b.getAttribute('aria-expanded')==='true'
   b.setAttribute('aria-expanded',String(!open))
 })
 document.addEventListener('click',e=>{
   if(!e.target.closest('#headMore'))$('headMore').setAttribute('aria-expanded','false')
 })
 one('focus',()=>on('focus',document.body.classList.toggle('clean')))
 one('full',async()=>{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen()})
 document.onfullscreenchange=()=>on('full',!!document.fullscreenElement)
 one('tour',()=>{if(tourIndex<0)startTour(0);else stopTour()})
 one('settings',()=>{
    modal('视图设置',`<p><label><input type="checkbox" id="grid" ${grid?'checked':''}> 参考网格 · 0.5 m</label></p><p><label><input type="checkbox" id="dim" ${dim?'checked':''}> 选中零件时淡化其他系统</label></p><p class="note">坐标系　X 向前，Y 向左，Z 向上。转动慢放倍率为 0.008。空格播放，Esc 退出测量。恒速演示可直接指定速度，动力学模式按踏板与阻力积分。</p>`)
    $('grid').onchange=e=>v.grid(grid=e.target.checked);$('dim').onchange=e=>v.dim(dim=e.target.checked)
 })
 const select=i=>{stopTour();switchView(+i)}
 $('dock').innerHTML=quick.map((i,j)=>button('v'+i,short[j],['car','layers','component','layout','battery','cog','expand','slice'][j],`data-view="${i}"`)).join('')+button('more','更多','cube')
 all('[data-view]',b=>b.onclick=()=>select(b.dataset.view))
 one('more',()=>popup($('more'),Object.fromEntries(Object.entries(modes).filter(([i])=>!quick.includes(+i))),select))
 one('modeName',()=>popup($('modeName'),modes,select))
 one('home',()=>{v.rotate=false;on('orbit',false);v.home()})
 one('orbit',()=>{v.rotate=!v.rotate;on('orbit',v.rotate)})
 one('ortho',v.projection)
 one('cammenu',()=>popup($('cammenu'),cameras,i=>v.standard(+i)))
 one('ruler',()=>popup($('ruler'),measures,measure))
 one('export',()=>popup($('export'),{csv:'仿真记录 CSV',json:'参数与快照 JSON',png:'高清视口 PNG',alpha:'透明零件 PNG',svg:'数据曲线 SVG',print:'打印技术报告'},output))
 one('shot',()=>output('png'))
 $('preset').innerHTML=options(presets,0)
 $('preset').onchange=e=>preset(+e.target.value)
 $('rate').onchange=e=>simRate=parseFloat(e.target.value)
 $('span').onchange=e=>{span=+e.target.value;update()}
 one('rewind',()=>{stopTour();begin();panel('run')})
 one('play',()=>{if(tourIndex>=0)$('hold').click();else play(!playing)})
 one('slow',()=>{v.options.slow=!v.options.slow;on('slow',v.options.slow);numbers()})
 on('slow',v.options.slow)
 one('chartsToggle',()=>{document.body.classList.toggle('noCharts');update()})
 $('time').oninput=e=>{
   const at=history[+e.target.value]
   play(false);s={...at};p={...inputs.get(at)};v.reset()
   v.draw(p,s,s.t,0);link.seek(at)
   if(plan===13||plan===14)split((1-Math.cos(2*Math.PI*s.t/duration))/2)
   if(tab==='run')panel('run')
   tools();update()
 }
 one('resetP',()=>applyDesign(dict))
 one('reset',()=>{
   stopTour();v.rotate=false
   if(v.zoomed)v.projection()
   for(const k of ['leftOff','rightOff','clean','noCharts'])style(k,false)
   for(const k of ['orbit','focus','ruler'])on(k,false)
   folders.clear();simRate=1;span=30;$('span').value=30;$('rate').selectedIndex=2
   v.grid(grid=true);v.dim(dim=true);v.options.slow=true;on('slow',true)
   applyDesign(dict);panel('run');update()
 })
 document.addEventListener('pointerdown',e=>{if(!e.target.closest('#menu'))$('menu').hidden=true})
 document.addEventListener('keydown',e=>{
    if($('modal').open)return
    if(e.key==='Escape'&&$('headMore').getAttribute('aria-expanded')==='true'){
      $('headMore').setAttribute('aria-expanded','false')
      $('headMore').focus()
      return
    }
    if(areas.active!=='engine'){if(e.key==='Escape')areas.show('engine');return}
    if(e.key==='Escape'){$('menu').hidden=true;measure('clear');stopTour();v.select('');selected='';tree();if(tab==='info')panel('run')}
    if(e.code==='Space'&&!/INPUT|SELECT|BUTTON/.test(e.target.tagName)){e.preventDefault();$('play').click()}
 })
}
function measure(k){
 if(k!=='clear')play(false)
 v.measuring(k==='clear'?'':k)
 on('ruler',k!=='clear')
 $('instruction').textContent=k==='clear'?'':measures[k]+'　·　'+(k==='size'?'轮心投影':'点击模型取点')+'　Esc 清除'
}
let grid=true,dim=true,link
function frame(t){
 if(areas.lab.desk){frameTimestamp=t;requestAnimationFrame(frame);return}
 const wall=frameTimestamp?(t-frameTimestamp)/1000:0;frameTimestamp=t
 if(tourPlay){
   tourTime+=wall
   if(tourIndex===4&&tourTime<=5.1){split(Math.min(1,tourTime/5));v.home(true);v.showTag('Battery_Lid',p.modules+' 个串联模组')}
   if(tourTime>=7)startTour(tourIndex+1)
 }
 const delta=link.advance(playing?wall*simRate:0,playing,s),wasPlaying=playing
 if(delta>0)stepPlan(delta)
 const lab=areas.lab.current
 if(lab)v.draw(lab.p,lab.s,0,wall)
 else v.draw(p,s,delta,wall)
 if(lab)link.update(lab.s,false,lab.s)
 else link.update(s,playing,history.at(-1))
 if((wasPlaying||playing)&&t-lastPanel>160){update();lastPanel=t}
 count++
 if(t-stamp>1000){
   $('fps').textContent=Math.round(count*1000/(t-stamp))+' FPS'
   $('stats').textContent=`${v.objects.length} 个节点　·　${v.triangles.toLocaleString()} 三角面　·　${v.calls} 次绘制`
   stamp=t;count=0
 }
 requestAnimationFrame(frame)
}
import {connect} from './live.mjs'
async function boot(){
 v=await viewer({pick,camera:i=>$('cammenu').innerHTML=icon('cube')+cameras[i]})
 graph=charts($('charts'));$('charts').onchange=update;history=[sample()];bind()
 v.design(p);switchView(0);v.home(true);panel('spec');play(false);update()
 v.draw(p,s,0,0)
 areas=installAreas(v,()=>p,area=>{
   stopTour();play(false);v.rotate=false;on('orbit',false);$('menu').hidden=true
   if(innerWidth<=960)document.body.classList.add('leftOff','rightOff')
   v.design(p);v.reset();switchView(area==='research'?11:0)
   v.draw(p,s,s.t,0)
 },applyDesign,(q,at)=>{
   v.reset();v.draw(q,at,at.t,0);link.seek(at)
 },id=>{
   switchView(id==='Battery_Tray'?4:5)
   pick(id)
   v.focus(id)
 })
 $('loading').remove()
 link=connect(v,()=>{
    const {driveModel,strategy,...values}=p
    return {...values,open:v.options.open}
 },values=>{
    stopTour()
    const {open,...model}=values
    p={...model,driveModel:p.driveModel,strategy:p.strategy};v.design(p);v.options.open=open;explode=0
    begin(true);tools();panel(tab);tree();v.draw(p,s,0,0)
    if(areas.active==='research')areas.lab.sync()
 },()=>{
    if(selected&&(!v.db.has(selected)||v.db.get(selected).deleted)){selected='';v.select('')}
    tree();if(tab==='info')panel('info')
 })
 if(location.hash==='#showroom')areas.show('showroom')
 if(location.hash==='#research')areas.show('research')
 document.onvisibilitychange=()=>{frameTimestamp=0;if(document.hidden)areas.lab.stop()}
 new ResizeObserver(update).observe($('charts'))
 window.addEventListener('error',e=>{play(false);toast(e.message)})
 requestAnimationFrame(frame)
}
boot().catch(error=>{$('loading').textContent='加载失败　'+error.message;throw error})
