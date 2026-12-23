import {$,toast,icon} from '../../03_Web/Source/ui.mjs'
import {createOptics} from './optics.mjs'
import {createMotion} from './motion.mjs'

export function streams(v,send,synced,note){
 const camera=$('cameraLink'),drive=$('motionLink'),surface=$('surfaceStatus')
 const active=el=>el.getAttribute('aria-pressed')==='true'
 let surfaceInfo='复杂材质会自动烘焙为网页贴图。',cameraInfo='关闭',motionInfo='关闭'
 let inFlight=false,waiting
 const optics=createOptics(v,data=>{
    if(inFlight)waiting=data
    else{inFlight=true;send('camera',data)}
 })
 const motion=createMotion(v,data=>send('motion',data))
 const label={camera:'双向相机',motion:'逐帧驱动'}
 function change(channel,on,report=true){
    const isCamera=channel==='camera'
    const el=isCamera?camera:drive
    el.setAttribute('aria-pressed',String(on))
    if(isCamera){
       inFlight=false;waiting=null
       cameraInfo=on?'已开启，网页视角优先':'关闭'
       if(!on)camera.title='将当前网页视角发送至 Blender，并开启双向镜头同步'
       optics.enable(on)
    }else{
       $('frameInfo').hidden=!on
       $('frameId').textContent='等待回读'
       $('frameClock').textContent=''
       motionInfo=on?'已开启，等待 Blender 帧号':'关闭'
       motion.enable(on)
    }
    if(report){
       if(!on)send(channel,null)
       note(label[channel]+(on?'已开启':'已关闭'))
    }
 }
 camera.onclick=()=>change('camera',!active(camera))
 drive.onclick=()=>change('motion',!active(drive))
 surface.onclick=()=>$('linkInfo').click()
 window.addEventListener('ev-surfaces',e=>{
    const {status,message}=e.detail
    surfaceInfo=message
    surface.dataset.phase=status
    surface.innerHTML=icon('layers')+({baking:'烘焙中',ready:'贴图已同步',error:'材质异常',clear:'材质自动'})[status]
    surface.title=message
    note(message)
    if(status==='error')toast(message)
 })
 return {
    ready(on){
       camera.disabled=drive.disabled=!on
       if(!on){
          if(active(camera))change('camera',false,false)
          if(active(drive))change('motion',false,false)
       }
    },
    receive({channel,data,error,applied}){
       const btn=channel==='camera'?camera:drive
       if(!active(btn))return
       if(error){
          change(channel,false,false)
          note(error);toast(error)
          return
       }
       if(channel==='camera'){
          if(applied){
             cameraInfo='网页 → Blender'
             if(waiting){send('camera',waiting);waiting=null}
             else inFlight=false
          }else{
             waiting=null
             optics.receive(data)
             cameraInfo='Blender → 网页'
          }
          camera.title=cameraInfo+'　·　点击停止相机联动'
       }else{
          motion.receive(data)
          motionInfo='第 '+data.frame+' 帧 · '+data.t.toFixed(3)+' s · '+data.speed.toFixed(1)+' km/h'
          $('frameId').textContent='F '+String(data.frame).padStart(4,'0')
          $('frameClock').textContent=data.t.toFixed(3)+' s　'+data.speed.toFixed(1)+' km/h'
       }
    },
    advance(delta,playing,state){
       if(!active(drive))return delta
       if(!synced()){
          $('frameClock').textContent='等待参数同步'
          return 0
       }
       return motion.advance(delta,playing,state)
    },
    seek(at){motion.seek(at)},
    update(state,playing,sample){
       if(active(camera))optics.update()
       if(active(drive)&&synced())motion.update(state,playing,sample)
    },
    reset(){if(active(drive))motion.reset()},
    details(){return [surfaceInfo,'相机　'+cameraInfo,'逐帧驱动　'+motionInfo]}
 }
}
