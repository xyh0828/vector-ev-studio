import {browser,page} from './harness.mjs'
import {readFileSync} from 'node:fs'
const img=(id,b=false)=>`<div class="photo ${b?'bl':'web'}"><img src="data:image/png;base64,${readFileSync('evidence/'+id+'.png').toString('base64')}"></div>`
await page.setViewportSize({width:1700,height:1220})
await page.setContent(`<!doctype html><style>
*{box-sizing:border-box}body{margin:0;background:#101923;color:#e6edf5;font:24px 'Segoe UI','Microsoft YaHei';padding:30px 50px}
header,section{display:flex;align-items:center;justify-content:space-between}header{height:68px}header strong{font-size:36px;letter-spacing:1px}header b{color:#64decf;font-weight:600}
section{margin:19px 0 13px}section small{font-size:21px;color:#afc3d8}section b{font-size:25px}main{display:grid;grid-template-columns:1fr 1fr;gap:16px}
.photo{height:454px;position:relative;overflow:hidden;border:1px solid #415064;border-radius:8px}
img{position:absolute;max-width:none}.web img{width:1220px;top:-72px;left:-191px}.bl img{width:1760px;top:-197px;left:-330px}
footer{font-size:17px;color:#a2b4c5;margin-top:19px;letter-spacing:1px}
</style><header><strong><b>EV 01</b>　双向同步实测</strong><span>Blender 5.2.6　/　WebGL 2</span></header>
<section><b>01　网页　→　Blender</b><small>轴距 3,010 mm　 ·　8 个模组　 ·　速比 10.5　 ·　门开度 55%</small></section>
<main>${img('03-WebToBlender')}${img('shot_web_to_blender',true)}</main>
<section><b>02　Blender　→　网页</b><small>铜橙色车漆　 ·　新增车顶传感器　 ·　双列电芯　 ·　速比 7.8</small></section>
<main>${img('shot_blender_to_web',true)}${img('06-Copper')}</main>
<footer>同一工程会话的实际视口截取　 /　 Blender 使用实体视图，浏览器使用实时环境照明。</footer>`)
await page.screenshot({path:'evidence/EV_Live_Comparison.png'})
await browser.close()
