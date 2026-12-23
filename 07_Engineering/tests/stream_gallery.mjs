import {browser,page} from './harness.mjs'
import {readFileSync as read,writeFileSync,mkdirSync} from 'node:fs'
import assert from 'node:assert/strict'
assert.match(process.cwd(),/07_StreamCheck$/)
const images=paths=>paths.map(path=>'data:image/png;base64,'+read(path).toString('base64'))
const web='#36e1d0',bl='#ffaf60'
const {log}=JSON.parse(read('tests/sequence.json'))
assert.equal(log.length,96)
mkdirSync('work/frames',{recursive:true})
await page.setViewportSize({width:1920,height:906})
await page.setContent(`<!doctype html><meta charset="utf-8"><style>
*{box-sizing:border-box}body{background:#0b151e;margin:0;padding:39px 48px;color:#eef5fc;font:22px "Segoe UI","Microsoft YaHei UI";font-variant-numeric:tabular-nums}
header,.bar,.panel,.data,footer{display:flex;align-items:center;justify-content:space-between}
header{height:56px}header strong{font-size:38px;font-weight:600}header b{font-size:33px;color:${web};margin-right:27px;font-weight:700}header span{letter-spacing:2px;color:#b0c8d6;font-weight:500;font-size:20px}
.bar{margin:30px 0 14px}.panel{width:900px;gap:14px;font-size:23px}.panel b{font-weight:600}.panel i{display:block;width:6px;height:23px;background:${web};border-radius:2px}.panel+div i{background:${bl}}
em{font-style:normal;color:#98b1c3;margin-left:auto;font-size:19px}
main{display:flex;gap:24px}figure{width:900px;height:506px;overflow:hidden;margin:0;position:relative;border-radius:12px}
img{width:100%;height:100%;position:absolute}#a{height:auto;width:956px;left:-28px;top:-15px}#b{height:auto;width:1227px;left:-54px;top:-49px}
.data{padding:23px 0 20px}.data div{display:flex;align-items:baseline;gap:16px;font-size:19px;color:#9cb5ca}.data b{font-size:34px;color:#e9f4fa;font-weight:600}.data span{font-size:21px;color:#bbd1e1}
#num{color:${web};min-width:90px}.track{background:#273a49;height:5px;border-radius:3px;overflow:hidden}
#progress{height:100%;background:${web}}footer{margin-top:17px;color:#a2bbce;font-size:19px}
</style>
<header><strong><b>EV 01</b>同步相机与逐帧驱动</strong><span>24 FPS　 /　 96 FRAMES</span></header>
<div class="bar"><div class="panel"><i></i><b>网页仿真</b><em>Three.js　·　实时视口</em></div><div class="panel"><i></i><b>Blender</b><em>5.2.6 LTS　·　材质预览</em></div></div>
<main><figure><img id="a"></figure><figure><img id="b"></figure></main>
<div class="data"><div>Blender 帧号<b id="num"></b></div><div>仿真时间<b id="clock"></b><span>s</span></div><div>车速<b id="speed"></b><span>km/h</span></div><div>左前轮转角<b id="angle"></b><span>°</span></div><div>减速比<b>9.0</b></div></div>
<div class="track"><div id="progress"></div></div><footer><span>同一仿真帧的两个实际视口　 /　 车轮与电驱转动慢放至 0.8%</span><span>轮位取自 Blender 回读　·　累计角度</span></footer>`)
const pad=n=>String(n).padStart(3,'0')
try{
 for(const [i,d] of log.entries()){
  assert.equal(d.frame,i+2)
  const [w,x,y,z]=d.actual.Wheel_FL
  // Undo quaternion sign changes using the accumulated axle angle.
  const theta=2*Math.atan2(y,w)
  const unwrapped=theta+2*Math.PI*Math.round((d.rot[0]-theta)/(2*Math.PI))
  assert.ok(Math.abs(unwrapped-d.rot[0])<1e-5)
  const [a,b]=images(['work/pairs/web'+pad(i+1)+'.png','work/pairs/b'+pad(d.frame)+'.png'])
  await page.evaluate(async ({a,b,d,unwrapped})=>{
    const $=id=>document.getElementById(id)
    $('a').src=a;$('b').src=b
    await Promise.all([$('a').decode(),$('b').decode()])
    $('num').textContent='F '+String(d.frame).padStart(3,'0')
    $('clock').textContent=d.t.toFixed(3)
    $('speed').textContent=d.speed.toFixed(1)
    $('angle').textContent=(unwrapped*180/Math.PI).toFixed(1)
    $('progress').style.width=d.t*25+'%'
  },{a,b,d,unwrapped})
  const png=await page.screenshot({path:'work/frames/f'+pad(i+1)+'.png'})
  if(i===16)writeFileSync('evidence/EV_Sync_Pair.png',png)
 }
}finally{await browser.close()}
