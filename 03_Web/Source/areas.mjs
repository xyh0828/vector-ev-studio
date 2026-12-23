import {installShowroom} from './showroom.mjs'
import {installResearch} from './research.mjs'
import {$,options} from './ui.mjs'

const labels={fixed:'恒效率 · 旧版基线',map:'代理图 · 固定分配',optimal:'代理图 · 动态分配'}
const key=p=>p.strategy==='optimal'?'optimal':p.driveModel
export const modelTitle=p=>labels[key(p)]
export const driveChoices=p=>`<label id="driveMode">电驱模型<select id="powerModel">${options(labels,key(p))}</select></label>`
export function useModel(p,value){
 p.strategy=value==='optimal'?'optimal':'fixed'
 p.driveModel=value==='fixed'?'fixed':'map'
}
export function installAreas(v,get,reset,apply,seek,inspect){
 const room=installShowroom(v,get)
 const lab=installResearch(v,get,q=>{show('engine');apply(q)},seek)
 let active='engine'
 function show(area){
   if(active===area)return
   const part=active==='showroom'?v.room.part:v.chosen
   if(active==='showroom')room(false)
   if(active==='research')lab.close()
   active=area
   for(const el of $('areas').children)el.setAttribute('aria-pressed',el.dataset.area===area)
   reset(area)
   if(area==='showroom')room(true)
   if(area==='research')lab.open(part)
 }
 for(const el of $('areas').children)el.onclick=()=>show(el.dataset.area)
 $('sr-go').onclick=()=>{
   const id=v.room.part
   show('engine')
   inspect(id)
 }
 return {get active(){return active},show,lab}
}
