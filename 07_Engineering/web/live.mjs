import {$,toast,modal} from '../../03_Web/Source/ui.mjs'
import {applyChanges} from './mesh.mjs'
import {streams} from './streams.mjs'
const esc=s=>String(s).replace(/[<>"'&]/g,c=>({'<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;','&':'&amp;'}[c]))
const commands={sendNow:'push',fetchNow:'pull',saveLive:'save',variant:'variant',renderStill:'still',renderMovie:'movie'}
const key=p=>JSON.stringify(p,Object.keys(p).sort())
export function connect(v,read,receive,redraw){
 let ws,rev=0,ready=false,last='',local='',sent='',pending='',delay,queued='',failed=false
 let autoStart=location.hash==='#connect',exiting=false
 let lastMessage='',measured={},port,job=null,results=[],records=[]
 const status=(name,label)=>{$('linkText').textContent=label;$('bridge').dataset.state=name}
 function note(text){
    lastMessage=text;$('lastChange').textContent=text;$('lastChange').title=text
    records.unshift(new Date().toLocaleTimeString('zh-CN')+'　'+text)
    if(records.length>30)records.pop()
 }
 const link=streams(v,(channel,data)=>ws.send(JSON.stringify({op:'stream',channel,data})),
    ()=>ready&&rev&&!pending&&key(read())===last,note)
 function controls(){
   for(const [id,op] of Object.entries(commands))$(id).disabled=!ready||!!pending||(job?.status==='running'&&['still','movie'].includes(op))
 }
 function request(op){
    if(!ready||pending)return
    clearTimeout(delay)
    const p=read()
    if(!['push','pull'].includes(op)&&key(p)!==last){
       if(!$('autoPush').checked){toast('参数尚未写入 Blender，请先手动同步或从 Blender 更新');return}
       queued=op;op='push'
    }
    pending=op;failed=false;controls()
    const data={op,rev}
    if(op==='push'){sent=key(p);data.values=p}
    status('busy',op==='pull'?'读取中':op==='push'?'写入中':'处理中')
    ws.send(JSON.stringify(data))
 }
 function watch(){
   if(!ready||!rev)return
   const current=key(read())
   if(local===current)return
   local=current;failed=false;clearTimeout(delay)
   if(local===last){if(!pending)status('ready','已同步 · '+rev);return}
   status('busy','待推送')
   if($('autoPush').checked)delay=setTimeout(()=>request('push'),170)
 }
 function patch(msg){
    const data=msg.patch
    applyChanges(v,data);redraw()
    if(data.parts.length||data.removed.length){
       const first=data.parts[0]
       note(`Blender → 网页　更新 ${data.parts.length} 件，移除 ${data.removed.length} 件　${first?.name||''}`)
    }
 }
 function model(msg){
    const fromSelf=msg.source==='Web'&&sent===key(msg.p)
    if(msg.rev!==rev)link.reset()
    rev=msg.rev;measured=msg.measured
    link.ready(true)
    $('bridge').dataset.rev=rev
    last=key(msg.p)
    if(!fromSelf&&key(read())!==last)receive(msg.p)
    local=key(read())
    const mm=x=>Math.round(x*1000)
    $('syncMeasure').textContent=`Blender 回读　轴距 ${mm(measured.wheelbase)} mm　·　${measured.modules} 模组　·　${measured.teeth.join(' / ')} 齿　·　i = ${measured.ratio}`
    note((msg.source==='Web'?'网页 → Blender':'Blender → 网页')+`　${mm(measured.wheelbase)} mm　·　${measured.cells} 芯　·　${measured.front+measured.rear} kW`)
    if(msg.patch)patch(msg)
    status('ready','已同步 · '+rev)
 }
 function failure(message){
    pending=sent=queued='';failed=true
    status('error','同步异常');note(message);toast(message.slice(-150));controls()
 }
 function artifacts(){
    const items=results.map(a=>a.href?`<article><h3>${a.op==='movie'?'4K 环绕动画':'Cycles 4K 静帧'}</h3>${a.op==='movie'?`<video src="${a.href}" controls muted></video>`:`<img src="${a.href}">`}<a href="${a.href}" target="_blank" rel="noopener">查看原尺寸　↗</a><p>renders\\${esc(a.file)}</p></article>`:`<article><h3>${a.op==='save'?'工作工程':'新设计方案'}</h3><p>${esc(a.file)}</p></article>`)
    modal('工程成果',`<div id="artifacts"><p>本次生成的工程保存在 07_Engineering/projects，渲染保存在 07_Engineering/renders</p>${job?.status==='running'?'<p>后台渲染中　'+job.done+' / '+job.total+'</p>':''}${items.join('')||'<p>保存或渲染后，可在这里查看成果。</p>'}</div>`)
 }
 function updateJob(data){
   job=data
   const run=job.status==='running'
   $('results').className=run?'busy':'ready'
   $('results').textContent=run?`渲染 ${job.done}/${job.total}`:job.status==='done'?'查看成果':'渲染异常'
   if(!run){
      if(job.status==='done'){
        if(!results.some(r=>r.href===job.href))results.unshift(job)
        note('渲染完成　'+job.file);toast('渲染完成，点击「查看成果」预览')
      }else{note(job.message);toast(job.message)}
      if($('artifacts')&&$('modal').open)artifacts()
   }
   controls()
 }
 function open(){
    ws=new WebSocket('ws://'+location.host+'/live?k='+document.querySelector('meta[name=ev-session]').content)
    ws.onclose=()=>{
      ready=false;link.ready(false);controls()
      $('startBlender').hidden=$('stopServer').hidden=true
      status('error',exiting?'服务已退出':'连接已断开')
      note('双击启动科研版或启动工程版，重新打开网页。')
      window.dispatchEvent(new Event('ev-disconnected'))
    }
    ws.onmessage=e=>{
      const msg=JSON.parse(e.data)
      try{
       switch(msg.type){
        case 'stream':link.receive(msg);break
        case 'link':
          ready=msg.status==='ready';port=msg.port
          const idle=['idle','closed','error'].includes(msg.status)
          if(!ready&&$('bridge').classList.contains('expanded'))$('bridgeMore').click()
          $('startBlender').hidden=$('stopServer').hidden=!idle
          $('startBlender').disabled=false
          $('autoPush').disabled=!ready
          status(msg.status,ready?'已连接':idle?(msg.status==='error'?'连接失败':'未连接'):'启动中');note(msg.message)
          if(ready){request('pull');if(msg.job)updateJob(msg.job)}
          else{
            clearTimeout(delay);link.ready(false)
            rev=0;pending=sent=queued=last=local=''
            delete $('bridge').dataset.rev
            if(idle&&autoStart)$('startBlender').click()
          }
          autoStart=false;controls()
          break
        case 'snapshot':case 'state':model(msg);break
        case 'patch':patch(msg);break
        case 'error':exiting=false;failure(msg.message);break
        case 'job':updateJob(msg);break
        case 'saved':results.unshift(msg);note('已保存　'+msg.file);toast('已保存　'+msg.file);break
        case 'ack':
          pending=sent='';controls()
          if(!failed&&key(read())===last)status('ready','已同步 · '+rev)
          else if(!failed){local='';watch()}
          if(queued){const op=queued;queued='';request(op)}
          break
       }
      }catch(err){failure(err.message);throw err}
    }
 }
 $('startBlender').onclick=()=>{
    $('startBlender').disabled=true
    ws.send(JSON.stringify({op:'connect'}))
 }
 $('stopServer').onclick=()=>{
    exiting=true
    ws.send(JSON.stringify({op:'shutdown'}))
 }
 $('bridgeMore').onclick=()=>{
    const on=$('bridge').classList.toggle('expanded')
    $('bridgeMore').setAttribute('aria-expanded',on)
    $('bridgeMore').textContent=on?'收起操作':'工程操作'
 }
 $('linkInfo').onclick=()=>modal('Blender 双向连接',`<div id="liveLog"><h3>EV_Live.blend　·　MCP ${port||'—'}</h3><p>只连接本机工程窗口。Blender 按 N，打开「EV Live」面板可反向调整参数。修改网格后请退出编辑模式。</p><p>${esc($('syncMeasure').textContent)}</p><p>${link.details().map(esc).join('<br>')}</p><p>相机联动开启时采用当前网页视角。开启逐帧驱动后点击下方播放，Blender 会按每仿真秒 24 帧跟随。关闭后恢复原始时间轴。</p><p>手动同步会写入当前网页参数。新方案保留独立 .blend 和 JSON。渲染使用当前场景快照。</p><ol>${records.map(m=>'<li>'+esc(m)+'</li>').join('')}</ol></div>`)
 $('results').onclick=artifacts
 $('autoPush').onchange=()=>{clearTimeout(delay);local='';watch()}
 for(const [id,op] of Object.entries(commands))$(id).onclick=()=>request(op)
 controls();open();setInterval(watch,80)
 return link
}
